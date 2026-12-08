import test from "node:test";
import assert from "node:assert/strict";
import worker, { dispatchPtaxUpdate } from "./ptax-updater.mjs";

test("dispatches the PTAX workflow on main using the configured token", async () => {
  let call;
  await dispatchPtaxUpdate({ GITHUB_DISPATCH_TOKEN: "test-token" }, async (url, options) => {
    call = { url, options };
    return { status: 204 };
  });

  assert.equal(call.url, "https://api.github.com/repos/fkcomexconsultoria-pixel/kanayama.github.io/actions/workflows/update-ptax.yml/dispatches");
  assert.equal(call.options.method, "POST");
  assert.equal(call.options.headers.Authorization, "Bearer test-token");
  assert.equal(call.options.headers["X-GitHub-Api-Version"], "2022-11-28");
  assert.deepEqual(JSON.parse(call.options.body), { ref: "main" });
});

test("rejects a missing token without making a request", async () => {
  let called = false;
  await assert.rejects(
    dispatchPtaxUpdate({}, async () => { called = true; }),
    /GITHUB_DISPATCH_TOKEN secret is required/,
  );
  assert.equal(called, false);
});

test("reports GitHub rejection without including the token", async () => {
  await assert.rejects(
    dispatchPtaxUpdate({ GITHUB_DISPATCH_TOKEN: "test-token" }, async () => ({ status: 403 })),
    (error) => error.message === "GitHub PTAX workflow dispatch failed with HTTP 403.",
  );
});

test("scheduled events fail explicitly when configuration is missing", async () => {
  await assert.rejects(worker.scheduled({}, {}), /GITHUB_DISPATCH_TOKEN secret is required/);
});
