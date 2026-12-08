const WORKFLOW_URL =
  "https://api.github.com/repos/fkcomexconsultoria-pixel/kanayama.github.io/actions/workflows/update-ptax.yml/dispatches";

export async function dispatchPtaxUpdate(env, request = fetch) {
  if (typeof env.GITHUB_DISPATCH_TOKEN !== "string" || !env.GITHUB_DISPATCH_TOKEN.trim()) {
    throw new Error("The GITHUB_DISPATCH_TOKEN secret is required.");
  }

  const response = await request(WORKFLOW_URL, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`,
      "Content-Type": "application/json",
      "User-Agent": "kanayama-ptax-updater",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({ ref: "main" }),
    signal: AbortSignal.timeout(15000),
  });

  if (response.status !== 204) {
    throw new Error(`GitHub PTAX workflow dispatch failed with HTTP ${response.status}.`);
  }
  console.info("GitHub accepted the PTAX workflow dispatch.");
}

export default {
  async scheduled(_controller, env) {
    await dispatchPtaxUpdate(env);
  },
};
