import {
  fetchPtaxSnapshot,
  isFinalPtaxAvailableByBrazilDate,
  isFinalPtaxForBrazilDate,
  PTAX_CACHE_KEY,
} from "../functions/_shared/ptax.mjs";

export async function refreshPtax(env, now = new Date()) {
  if (!env.PTAX_RATES) {
    throw new Error("The PTAX_RATES KV namespace binding is required.");
  }

  const cachedValue = await env.PTAX_RATES.get(PTAX_CACHE_KEY);
  if (cachedValue) {
    try {
      const cachedSnapshot = JSON.parse(cachedValue);
      if (isFinalPtaxForBrazilDate(cachedSnapshot, now)) {
        console.info("Today's closing PTAX is already stored.");
        return;
      }
      if (!isFinalPtaxAvailableByBrazilDate(cachedSnapshot, now)) {
        console.warn("The saved PTAX snapshot is invalid; checking the Banco Central.");
      }
    } catch (error) {
      console.warn("The saved PTAX snapshot could not be read; checking the Banco Central.", error);
    }
  }

  const snapshot = await fetchPtaxSnapshot(now);
  if (!isFinalPtaxAvailableByBrazilDate(snapshot, now)) {
    const dates = snapshot.quotes.map((quote) => `${quote.code}: ${quote.timestamp}`);
    console.warn(
      `Today's closing PTAX is not available. Keeping the last saved snapshot. Latest closing bulletins: ${dates.join(", ")}`,
    );
    return;
  }

  await env.PTAX_RATES.put(PTAX_CACHE_KEY, JSON.stringify(snapshot));
  console.info("Stored today's closing PTAX for all five currencies.");
}

export default {
  async scheduled(_controller, env) {
    await refreshPtax(env);
  },
};
