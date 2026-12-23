import test from "node:test";
import assert from "node:assert/strict";
import handler, { processJob, rpc } from "../pages/api/builder-worker.js";

function response() {
  return { status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
}

test("worker rejects calls without its secret and fails closed if unconfigured", async () => {
  const names = ["ENACTION_INGEST_KEY", "ENACTION_API_URL", "OPENAI_API_KEY"];
  const previous = Object.fromEntries(names.map((name) => [name, process.env[name]]));
  try {
    delete process.env.ENACTION_INGEST_KEY;
    let res = response();
    await handler({ method: "POST", headers: {} }, res);
    assert.equal(res.code, 503);
    Object.assign(process.env, { ENACTION_INGEST_KEY: "secret", ENACTION_API_URL: "https://example.test", OPENAI_API_KEY: "key" });
    res = response();
    await handler({ method: "POST", headers: { authorization: "Bearer wrong" } }, res);
    assert.equal(res.code, 401);
    res = response();
    await handler({ method: "GET", headers: { authorization: "Bearer secret" } }, res);
    assert.equal(res.code, 405);
  } finally {
    for (const name of names) previous[name] === undefined ? delete process.env[name] : process.env[name] = previous[name];
  }
});

test("worker sends only permitted job commands to the configured HTTPS portal", async () => {
  const previous = { base: process.env.ENACTION_API_URL, key: process.env.ENACTION_INGEST_KEY, fetch: globalThis.fetch };
  let calls = 0;
  try {
    process.env.ENACTION_API_URL = "https://portal.example.test";
    process.env.ENACTION_INGEST_KEY = "synthetic";
    globalThis.fetch = async (url, init) => {
      calls++;
      assert.equal(url, "https://portal.example.test/api/public/agent/builder-job");
      assert.equal(init.headers["x-enaction-key"], "synthetic");
      assert.equal(init.redirect, "error");
      assert.deepEqual(JSON.parse(init.body), { action: "claim" });
      return new Response("[]", { status: 200 });
    };
    assert.deepEqual(await rpc("ena_builder_claim", {}), []);
    await assert.rejects(rpc("unexpected", {}));
    process.env.ENACTION_API_URL = "https://portal.example.test/redirect";
    await assert.rejects(rpc("ena_builder_claim", {}));
    assert.equal(calls, 1);
  } finally {
    previous.base === undefined ? delete process.env.ENACTION_API_URL : process.env.ENACTION_API_URL = previous.base;
    previous.key === undefined ? delete process.env.ENACTION_INGEST_KEY : process.env.ENACTION_INGEST_KEY = previous.key;
    globalThis.fetch = previous.fetch;
  }
});

test("worker completes only the claimed job with extracted items and its lease", async () => {
  const calls = [];
  const result = await processJob({ id: "job-a", lease_token: "lease-a", website: "example.com" }, {
    crawlWebsite: async (url) => { assert.equal(url, "https://example.com"); return [{ url, text: "untrusted page" }]; },
    extract: async (page) => [{ kind: "fact", answer: page.text }],
    rpc: async (name, body) => { calls.push({ name, body }); return true; },
  });
  assert.equal(result, true);
  assert.deepEqual(calls, [{ name: "ena_builder_finish", body: { p_id: "job-a", p_token: "lease-a", p_items: [{ kind: "fact", answer: "untrusted page" }], p_error: null } }]);
  await assert.rejects(processJob({ website: "example.com" }, { crawlWebsite: async () => [], extract: async () => [], rpc: async () => { throw new Error("must not write"); } }));
});
