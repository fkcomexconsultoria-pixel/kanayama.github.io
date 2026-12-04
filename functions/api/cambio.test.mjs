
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
