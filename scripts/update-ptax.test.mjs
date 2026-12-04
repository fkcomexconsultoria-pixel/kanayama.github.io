import assert from "node:assert/strict";
import test from "node:test";

import { shouldReplacePtaxSnapshot, updatePtaxCache } from "./update-ptax.mjs";
import { PTAX_CURRENCIES } from "../functions/_shared/ptax.mjs";

const brazilAfternoon = new Date("2026-12-04T18:00:00.000Z");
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

function makeSnapshot(date) {
  return {
    source: "Banco Central do Brasil — PTAX",
    retrieved_at: "2026-12-03T18:00:00.000Z",
    quotes: Object.entries(PTAX_CURRENCIES).map(([code, name]) => ({
      code,
      name,
      buy: 1,
      sell: 2,
      timestamp: `${date} 13:00:00.000`,
      bulletin: "Fechamento",
    })),
  };
}

test("replaces a missing, invalid, or older KV snapshot with a valid newer one", () => {
  const today = makeSnapshot("2026-12-03");

  assert.equal(shouldReplacePtaxSnapshot(null, today, brazilAfternoon), true);
  assert.equal(shouldReplacePtaxSnapshot({ invalid: true }, today, brazilAfternoon), true);
  assert.equal(
    shouldReplacePtaxSnapshot(makeSnapshot("2026-12-02"), today, brazilAfternoon),
    true,
  );
});

test("does not overwrite a same-day or newer KV snapshot", () => {
  const today = makeSnapshot("2026-12-03");

  assert.equal(shouldReplacePtaxSnapshot(today, today, brazilAfternoon), false);
  assert.equal(
    shouldReplacePtaxSnapshot(makeSnapshot("2026-12-04"), today, brazilAfternoon),
    false,
  );
});

test("writes a validated official snapshot to the configured Cloudflare KV key", async () => {
  const requests = [];
  const updated = await updatePtaxCache({
    env: {
      CLOUDFLARE_ACCOUNT_ID: "account-id",
      CLOUDFLARE_API_TOKEN: "test-token",
      PTAX_KV_NAMESPACE_ID: "namespace-id",
    },
    now: brazilAfternoon,
    fetchImpl: async (input, options = {}) => {
      requests.push({ url: String(input), ...options });
      if (String(input).includes("api.bcb.gov.br")) {
        const seriesId = Number(/bcdata\.sgs\.(\d+)/.exec(String(input))[1]);
        return new Response(JSON.stringify([{
          data: "03/12/2026",
          valor: seriesValues.get(seriesId),
        }]), { status: 200 });
      }
      if (!options.method) return new Response("", { status: 404 });
      return new Response(JSON.stringify({ success: true, errors: [] }), { status: 200 });
    },
  });

  assert.equal(updated, true);
  assert.equal(requests.length, 12);
  const writeRequest = requests[11];
  assert.equal(writeRequest.method, "PUT");
  assert.equal(writeRequest.headers.Authorization, "Bearer test-token");
  assert.equal(writeRequest.headers["Content-Type"], "application/octet-stream");
  assert.equal(writeRequest.url.endsWith("/latest-final"), true);
  const writtenSnapshot = JSON.parse(writeRequest.body);
  assert.equal(writtenSnapshot.quotes.length, 5);
  assert.equal(writtenSnapshot.quotes.every((quote) =>
    quote.timestamp.startsWith("2026-12-03")), true);
});
