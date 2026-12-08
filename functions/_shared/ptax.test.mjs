import assert from "node:assert/strict";
import test from "node:test";

import {
  fetchPtaxSnapshot,
  isFinalPtaxAvailableByBrazilDate,
  isFinalPtaxForBrazilDate,
  PTAX_CURRENCIES,
} from "./ptax.mjs";

const brazilAfternoon = new Date("2026-12-03T16:30:00.000Z");

function makeSnapshot(date, bulletin = "Fechamento") {
  return {
    source: "Banco Central do Brasil — PTAX",
    retrieved_at: "2026-12-03T16:30:00.000Z",
    quotes: Object.entries(PTAX_CURRENCIES).map(([code, name]) => ({
      code,
      name,
      buy: 1,
      sell: 2,
      timestamp: `${date} 13:10:00.000`,
      bulletin,
    })),
  };
}

const seriesValues = new Map([
  [10813, "5.6059"],
  [1, "5.6065"],
  [21620, "6.0678"],
  [21619, "6.0696"],
  [21624, "7.2742"],
  [21623, "7.2767"],
  [21622, "0.03488"],
  [21621, "0.03489"],
  [21626, "6.5897"],
  [21625, "6.592"],
]);

function makeSgsResponse(date, value) {
  const [year, month, day] = date.split("-");
  return new Response(JSON.stringify([{
    data: `${day}/${month}/${year}`,
    valor: value,
  }]), { status: 200 });
}

test("accepts today's official closing bulletin", () => {
  const snapshot = makeSnapshot("2026-12-03");

  assert.equal(isFinalPtaxAvailableByBrazilDate(snapshot, brazilAfternoon), true);
  assert.equal(isFinalPtaxForBrazilDate(snapshot, brazilAfternoon), true);
});

test("keeps the most recent prior closing bulletin when today's is unavailable", () => {
  const snapshot = makeSnapshot("2026-12-02");

  assert.equal(isFinalPtaxAvailableByBrazilDate(snapshot, brazilAfternoon), true);
  assert.equal(isFinalPtaxForBrazilDate(snapshot, brazilAfternoon), false);
});

test("rejects future dates, intraday bulletins, and mixed quote dates", () => {
  assert.equal(
    isFinalPtaxAvailableByBrazilDate(makeSnapshot("2026-12-04"), brazilAfternoon),
    false,
  );
  assert.equal(
    isFinalPtaxAvailableByBrazilDate(
      makeSnapshot("2026-12-03", "Intermediário"),
      brazilAfternoon,
    ),
    false,
  );

  const mixedDates = makeSnapshot("2026-12-03");
  mixedDates.quotes[0].timestamp = "2026-12-02 13:10:00.000";
  assert.equal(isFinalPtaxAvailableByBrazilDate(mixedDates, brazilAfternoon), false);
});

test("parses all displayed currencies from the official BCB SGS series", async () => {
  const requests = [];
  let activeRequests = 0;
  let maxActiveRequests = 0;
  const snapshot = await fetchPtaxSnapshot(brazilAfternoon, async (input, options) => {
    requests.push(input);
    assert.equal(options.headers["User-Agent"], "Kanayama PTAX updater (https://www.kanayama.com.br)");
    const seriesId = Number(/bcdata\.sgs\.(\d+)/.exec(input)[1]);
    activeRequests += 1;
    maxActiveRequests = Math.max(activeRequests, maxActiveRequests);
    await Promise.resolve();
    activeRequests -= 1;
    return makeSgsResponse("2026-12-03", seriesValues.get(seriesId));
  });

  assert.equal(snapshot.quotes.length, 5);
  assert.equal(requests.length, 10);
  assert.equal(maxActiveRequests, 1);
  assert.equal(requests.every((url) =>
    url.startsWith("https://api.bcb.gov.br/dados/serie/bcdata.sgs.")), true);
  assert.equal(snapshot.quotes.every((quote) =>
    quote.timestamp === "2026-12-03 13:00:00.000" &&
    quote.bulletin === "Fechamento"), true);
  assert.deepEqual(snapshot.quotes.map(({ code, buy, sell }) => [code, buy, sell]), [
    ["USD", 5.6059, 5.6065],
    ["EUR", 6.0678, 6.0696],
    ["GBP", 7.2742, 7.2767],
    ["JPY", 0.03488, 0.03489],
    ["CHF", 6.5897, 6.592],
  ]);
});

test("reports an unavailable official BCB series explicitly", async () => {
  await assert.rejects(
    fetchPtaxSnapshot(brazilAfternoon, async () => new Response("", { status: 403 })),
    /HTTP 403 para a série SGS 10813/,
  );
});

test("retries an unexpected 304 with the official date-range endpoint", async () => {
  const requests = [];
  const snapshot = await fetchPtaxSnapshot(brazilAfternoon, async (input) => {
    requests.push(input);
    const seriesId = Number(/bcdata\.sgs\.(\d+)/.exec(input)[1]);
    if (seriesId === 10813 && input.includes("/ultimos/")) {
      return new Response(null, { status: 304 });
    }
    return makeSgsResponse("2026-12-03", seriesValues.get(seriesId));
  });

  const fallback = new URL(requests[1]);
  assert.equal(fallback.pathname.endsWith("/bcdata.sgs.10813/dados"), true);
  assert.equal(fallback.searchParams.get("dataInicial"), "03/11/2026");
  assert.equal(fallback.searchParams.get("dataFinal"), "03/12/2026");
  assert.equal(snapshot.quotes[0].buy, 5.6059);
  assert.equal(requests.length, 11);
});

test("reports the error when the date-range retry also returns 304", async () => {
  await assert.rejects(
    fetchPtaxSnapshot(brazilAfternoon, async () => new Response(null, { status: 304 })),
    /HTTP 304 para a série SGS 10813/,
  );
});

test("uses the latest date shared by every official currency series", async () => {
  const snapshot = await fetchPtaxSnapshot(brazilAfternoon, async (input) => {
    const seriesId = Number(/bcdata\.sgs\.(\d+)/.exec(input)[1]);
    const records = [{
      data: "02/12/2026",
      valor: seriesValues.get(seriesId),
    }];
    if (seriesId === 10813) {
      records.push({ data: "03/12/2026", valor: seriesValues.get(seriesId) });
    }
    return new Response(JSON.stringify(records), { status: 200 });
  });

  assert.equal(snapshot.quotes.every((quote) =>
    quote.timestamp.startsWith("2026-12-02")), true);
});
