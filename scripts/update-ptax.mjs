import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  fetchPtaxSnapshot,
  isFinalPtaxAvailableByBrazilDate,
  isValidPtaxSnapshot,
  PTAX_CACHE_KEY,
} from "../functions/_shared/ptax.mjs";

const CLOUDFLARE_KV_API = "https://api.cloudflare.com/client/v4/accounts";

function requiredEnvironmentValue(env, name) {
  const value = env[name]?.trim();
  if (!value) {
    throw new Error(`A variável de ambiente ${name} é obrigatória.`);
  }
  return value;
}

function closingDate(snapshot) {
  return snapshot.quotes[0].timestamp.slice(0, 10);
}

export function shouldReplacePtaxSnapshot(currentSnapshot, nextSnapshot, now = new Date()) {
  if (!isFinalPtaxAvailableByBrazilDate(nextSnapshot, now)) return false;
  if (!isFinalPtaxAvailableByBrazilDate(currentSnapshot, now)) return true;
  return closingDate(nextSnapshot) > closingDate(currentSnapshot);
}

export async function updatePtaxCache({
  env = process.env,
  fetchImpl = fetch,
  now = new Date(),
} = {}) {
  const accountId = requiredEnvironmentValue(env, "CLOUDFLARE_ACCOUNT_ID");
  const apiToken = requiredEnvironmentValue(env, "CLOUDFLARE_API_TOKEN");
  const namespaceId = requiredEnvironmentValue(env, "PTAX_KV_NAMESPACE_ID");
  const snapshot = await fetchPtaxSnapshot(now, fetchImpl);
  if (!isValidPtaxSnapshot(snapshot) || !isFinalPtaxAvailableByBrazilDate(snapshot, now)) {
    throw new Error("O Banco Central não retornou uma PTAX de fechamento válida.");
  }

  const keyUrl = `${CLOUDFLARE_KV_API}/${encodeURIComponent(accountId)}/storage/kv/namespaces/${encodeURIComponent(namespaceId)}/values/${encodeURIComponent(PTAX_CACHE_KEY)}`;
  const authorization = `Bearer ${apiToken}`;
  const currentResponse = await fetchImpl(keyUrl, {
    headers: { Authorization: authorization },
    signal: AbortSignal.timeout(10_000),
  });

  let currentSnapshot = null;
  if (currentResponse.status === 200) {
    const currentValue = await currentResponse.text();
    try {
      currentSnapshot = JSON.parse(currentValue);
    } catch (error) {
      console.warn("O snapshot salvo no KV é inválido; será substituído.", error);
    }
  } else if (currentResponse.status !== 404) {
    const responseBody = await currentResponse.text();
    throw new Error(
      `Não foi possível ler o KV do Cloudflare (HTTP ${currentResponse.status}): ${responseBody}`,
    );
  }

  if (!shouldReplacePtaxSnapshot(currentSnapshot, snapshot, now)) {
    console.info(`O KV já contém uma PTAX igual ou mais recente (${closingDate(currentSnapshot)}).`);
    return false;
  }

  const putResponse = await fetchImpl(keyUrl, {
    method: "PUT",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/octet-stream",
    },
    body: JSON.stringify(snapshot),
    signal: AbortSignal.timeout(10_000),
  });
  if (!putResponse.ok) {
    const responseBody = await putResponse.text();
    throw new Error(
      `Não foi possível gravar o KV do Cloudflare (HTTP ${putResponse.status}): ${responseBody}`,
    );
  }

  const result = await putResponse.json();
  if (result.success !== true) {
    throw new Error(`O Cloudflare rejeitou a gravação no KV: ${JSON.stringify(result.errors)}.`);
  }

  console.info(`PTAX oficial de ${closingDate(snapshot)} gravada no KV (${snapshot.quotes.length} moedas).`);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  updatePtaxCache().catch((error) => {
    console.error("Falha ao atualizar o cache PTAX:", error);
    process.exitCode = 1;
  });
}
