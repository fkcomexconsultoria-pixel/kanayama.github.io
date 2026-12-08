export const PTAX_CACHE_KEY = "latest-final";

export const PTAX_CURRENCIES = Object.freeze({
  USD: "Dólar americano",
  EUR: "Euro",
  GBP: "Libra esterlina",
  JPY: "Iene japonês",
  CHF: "Franco suíço",
});

const PTAX_SGS_ENDPOINT = "https://api.bcb.gov.br/dados/serie/bcdata.sgs.";
const PTAX_SGS_SERIES = Object.freeze({
  USD: Object.freeze({ buy: 10813, sell: 1 }),
  EUR: Object.freeze({ buy: 21620, sell: 21619 }),
  GBP: Object.freeze({ buy: 21624, sell: 21623 }),
  JPY: Object.freeze({ buy: 21622, sell: 21621 }),
  CHF: Object.freeze({ buy: 21626, sell: 21625 }),
});

function getBrazilDate(date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function normalizeBulletin(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

function parseBcbDate(value) {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (!match) throw new Error(`O Banco Central retornou uma data inválida: ${value}.`);
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export async function fetchPtaxSnapshot(now = new Date(), fetchImpl = fetch) {
  const seriesByCurrency = [];
  for (const [code, series] of Object.entries(PTAX_SGS_SERIES)) {
    const buy = await fetchSgsSeries(series.buy, now, fetchImpl);
    const sell = await fetchSgsSeries(series.sell, now, fetchImpl);
    seriesByCurrency.push([code, { buy, sell }]);
  }
  const seriesByCode = new Map(seriesByCurrency);
  const today = getBrazilDate(now);
  const allSeries = [...seriesByCode.values()].flatMap(({ buy, sell }) => [buy, sell]);
  const closingDate = [...allSeries[0].keys()]
    .filter((date) => date <= today && allSeries.every((series) => series.has(date)))
    .sort()
    .at(-1);

  if (!closingDate) {
    throw new Error("O Banco Central não publicou uma PTAX comum para as cinco moedas.");
  }

  return {
    source: "Banco Central do Brasil — PTAX",
    retrieved_at: now.toISOString(),
    quotes: Object.entries(PTAX_CURRENCIES).map(([code, name]) => {
      const currencySeries = seriesByCode.get(code);
      return {
        code,
        name,
        buy: currencySeries.buy.get(closingDate),
        sell: currencySeries.sell.get(closingDate),
        timestamp: `${closingDate} 13:00:00.000`,
        bulletin: "Fechamento",
      };
    }),
  };
}

async function fetchSgsSeries(seriesId, now, fetchImpl) {
  const url = `${PTAX_SGS_ENDPOINT}${seriesId}/dados/ultimos/20?formato=json`;
  const options = {
    headers: {
      "User-Agent": "Kanayama PTAX updater (https://www.kanayama.com.br)",
    },
  };
  let response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(10_000) });
  if (response.status === 304) {
    console.warn(`Banco Central retornou HTTP 304 para a série SGS ${seriesId}; consultando por período.`);
    const today = getBrazilDate(now);
    const start = new Date(`${today}T00:00:00.000Z`);
    start.setUTCDate(start.getUTCDate() - 30);
    const formatDate = (date) => date.split("-").reverse().join("/");
    const query = new URLSearchParams({
      formato: "json",
      dataInicial: formatDate(start.toISOString().slice(0, 10)),
      dataFinal: formatDate(today),
    });
    const fallbackUrl = `${PTAX_SGS_ENDPOINT}${seriesId}/dados?${query}`;
    response = await fetchImpl(fallbackUrl, { ...options, signal: AbortSignal.timeout(10_000) });
  }
  if (!response.ok) {
    throw new Error(`Banco Central respondeu HTTP ${response.status} para a série SGS ${seriesId}.`);
  }

  const records = await response.json();
  if (!Array.isArray(records)) {
    throw new Error(`O Banco Central retornou dados inválidos para a série SGS ${seriesId}.`);
  }

  const valuesByDate = new Map();
  for (const record of records) {
    const date = parseBcbDate(record?.data);
    const value = Number(record?.valor);
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`O Banco Central retornou uma cotação inválida para a série SGS ${seriesId}.`);
    }
    valuesByDate.set(date, value);
  }
  return valuesByDate;
}

export function isValidPtaxSnapshot(snapshot) {
  if (
    !snapshot ||
    snapshot.source !== "Banco Central do Brasil — PTAX" ||
    typeof snapshot.retrieved_at !== "string" ||
    !Number.isFinite(Date.parse(snapshot.retrieved_at)) ||
    !Array.isArray(snapshot.quotes) ||
    snapshot.quotes.length !== Object.keys(PTAX_CURRENCIES).length
  ) {
    return false;
  }

  const seen = new Set();
  return snapshot.quotes.every((quote) => {
    if (
      !quote ||
      !Object.hasOwn(PTAX_CURRENCIES, quote.code) ||
      seen.has(quote.code) ||
      quote.name !== PTAX_CURRENCIES[quote.code] ||
      !Number.isFinite(quote.buy) ||
      !Number.isFinite(quote.sell) ||
      typeof quote.timestamp !== "string" ||
      typeof quote.bulletin !== "string"
    ) {
      return false;
    }

    seen.add(quote.code);
    return true;
  });
}

export function isFinalPtaxAvailableByBrazilDate(snapshot, date = new Date()) {
  if (!isValidPtaxSnapshot(snapshot)) return false;

  const today = getBrazilDate(date);
  const closingDates = snapshot.quotes.map((quote) =>
    quote.timestamp.slice(0, 10));

  return new Set(closingDates).size === 1 &&
    closingDates[0] <= today &&
    snapshot.quotes.every((quote) =>
      normalizeBulletin(quote.bulletin).includes("fechamento"));
}

export function isFinalPtaxForBrazilDate(snapshot, date = new Date()) {
  if (!isFinalPtaxAvailableByBrazilDate(snapshot, date)) return false;

  const today = getBrazilDate(date);
  return snapshot.quotes.every((quote) =>
    quote.timestamp.slice(0, 10) === today);
}

function closingDate(snapshot) {
  return snapshot.quotes[0].timestamp.slice(0, 10);
}

export function shouldReplacePtaxSnapshot(currentSnapshot, nextSnapshot, now = new Date()) {
  if (!isFinalPtaxAvailableByBrazilDate(nextSnapshot, now)) return false;
  if (!isFinalPtaxAvailableByBrazilDate(currentSnapshot, now)) return true;
  return closingDate(nextSnapshot) > closingDate(currentSnapshot);
}
