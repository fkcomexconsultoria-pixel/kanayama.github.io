import assert from "node:assert/strict";
import test from "node:test";

import { onRequestGet } from "./cambio.mjs";
import { PTAX_CURRENCIES, PTAX_CACHE_KEY } from "../_shared/ptax.mjs";

function brazilDate(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function previousDate(date) {
  const [year, month, day] = date.split("-").map(Number);
  const previous = new Date(Date.UTC(year, month - 1, day - 1));
  return [
    previous.getUTCFullYear(),
    String(previous.getUTCMonth() + 1).padStart(2, "0"),
    String(previous.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function makeSnapshot(date) {
  return {
    source: "Banco Central do Brasil — PTAX",
    retrieved_at: "2026-12-02T18:30:00.000Z",
    quotes: Object.entries(PTAX_CURRENCIES).map(([code, name]) => ({
      code,
      name,
      buy: 1,
      sell: 2,
      timestamp: `${date} 13:10:00.000`,
      bulletin: "Fechamento",
    })),
  };
}

function makeSgsResponse(date) {
  const [year, month, day] = date.split("-");
  return new Response(JSON.stringify([{
    data: `${day}/${month}/${year}`,
    valor: "1.25",
  }]), { status: 200 });
}

test("refreshes a prior-day KV snapshot when today's closing PTAX is available", async () => {
  const today = brazilDate(new Date());
  const writes = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => makeSgsResponse(today);

  try {
    const response = await onRequestGet({
      env: {
        PTAX_RATES: {
          get: async (key) => {
            assert.equal(key, PTAX_CACHE_KEY);
            return JSON.stringify(makeSnapshot(previousDate(today)));
          },
          put: async (key, value) => writes.push({ key, value }),
        },
      },
    });

    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.quotes.length, 5);
    assert.equal(data.quotes.every((quote) =>
      quote.timestamp.startsWith(today) && quote.bulletin === "Fechamento"), true);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].key, PTAX_CACHE_KEY);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("keeps a newer KV snapshot when BCB series temporarily lag", async () => {
  const today = brazilDate(new Date());
  const cachedDate = previousDate(today);
  const olderBcbDate = previousDate(cachedDate);
  const writes = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => makeSgsResponse(olderBcbDate);

  try {
    const response = await onRequestGet({
      env: {
        PTAX_RATES: {
          get: async (key) => {
            assert.equal(key, PTAX_CACHE_KEY);
            return JSON.stringify(makeSnapshot(cachedDate));
          },
          put: async (key, value) => writes.push({ key, value }),
        },
      },
    });

    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.quotes.every((quote) =>
      quote.timestamp.startsWith(cachedDate)), true);
    assert.equal(writes.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
