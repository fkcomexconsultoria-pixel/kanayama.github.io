import {
  fetchPtaxSnapshot,
  isFinalPtaxAvailableByBrazilDate,
  isFinalPtaxForBrazilDate,
  isValidPtaxSnapshot,
  PTAX_CACHE_KEY,
  shouldReplacePtaxSnapshot,
} from "../_shared/ptax.mjs";

export async function onRequestGet(context) {
  const now = new Date();
  let cachedSnapshot = null;

  if (context.env.PTAX_RATES) {
    try {
      const cachedValue = await context.env.PTAX_RATES.get(PTAX_CACHE_KEY);
      if (cachedValue) {
        cachedSnapshot = JSON.parse(cachedValue);
        if (isFinalPtaxForBrazilDate(cachedSnapshot, now)) {
          return jsonResponse(cachedSnapshot, 200);
        }
        console.info("PTAX cache is stale; checking the Banco Central.", {
          retrieved_at: cachedSnapshot.retrieved_at,
          closing_date: cachedSnapshot.quotes?.[0]?.timestamp?.slice(0, 10),
          request_time: now.toISOString(),
        });
      }
    } catch (error) {
      console.error("Não foi possível ler o cache PTAX do KV:", error);
      cachedSnapshot = null;
    }
  }

  try {
    const snapshot = await fetchPtaxSnapshot(now);
    if (!isValidPtaxSnapshot(snapshot) || !isFinalPtaxAvailableByBrazilDate(snapshot, now)) {
      throw new Error("O Banco Central não retornou uma PTAX de fechamento válida.");
    }

    if (!shouldReplacePtaxSnapshot(cachedSnapshot, snapshot, now)) {
      const cachedClosingDate = cachedSnapshot.quotes[0].timestamp.slice(0, 10);
      const fetchedClosingDate = snapshot.quotes[0].timestamp.slice(0, 10);
      console.info("Keeping the cached PTAX snapshot because the fetched closing date is not newer.", {
        cached_closing_date: cachedClosingDate,
        fetched_closing_date: fetchedClosingDate,
      });
      return jsonResponse(cachedSnapshot, 200);
    }

    console.info("Retrieved the latest official PTAX closing file.", {
      retrieved_at: snapshot.retrieved_at,
      closing_date: snapshot.quotes[0].timestamp.slice(0, 10),
    });

    if (context.env.PTAX_RATES) {
      try {
        await context.env.PTAX_RATES.put(PTAX_CACHE_KEY, JSON.stringify(snapshot));
      } catch (error) {
        console.error("Não foi possível salvar a PTAX atualizada no KV:", error);
      }
    }
    return jsonResponse(snapshot, 200);
  } catch (error) {
    console.error("Não foi possível consultar a PTAX no Banco Central:", error);
    if (isFinalPtaxAvailableByBrazilDate(cachedSnapshot, now)) {
      return jsonResponse(cachedSnapshot, 200);
    }

    return jsonResponse({
      error: "Não foi possível consultar as cotações do Banco Central agora.",
    }, 502);
  }
}

function jsonResponse(data, status) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=60",
    },
  });
}
