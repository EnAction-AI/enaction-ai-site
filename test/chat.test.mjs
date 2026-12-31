import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";

process.env.OPENAI_API_KEY = "test-key";
process.env.ENACTION_API_URL = "https://portal.example.test";
process.env.ENACTION_INGEST_KEY = "test-key";
process.env.ENACTION_BOT_ID = "ena";
const deliveries = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => { deliveries.push(JSON.parse(body)); res.writeHead(200); res.end("ok"); });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
process.env.LEAD_WEBHOOK_URL = `http://127.0.0.1:${server.address().port}/webhook`;
test.after(() => server.close());

let calls = [];
let sessions = {};
let modelReply = "A reply";
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = String(input instanceof Request ? input.url : input);
  const body = JSON.parse(init.body || "{}");
  calls.push({ url, body });
  if (url === process.env.LEAD_WEBHOOK_URL) return realFetch(input, init);
  if (url.endsWith("/session")) return Response.json(sessions[body.bot_id] || { allowed: false });
  if (url.endsWith("/ingest")) return Response.json({ pipedream: { send: true, lead_id: "lead" } });
  if (url.endsWith("/pipedream-complete") || url.startsWith("https://webhook.")) return Response.json({ ok: true });
  if (url.includes("api.openai.com")) {
    const extraction = body.input[0].content.includes("Extract the visitor") || body.input[0].content.includes("You extract lead information");
    if (body.stream) return new Response('data: {"type":"response.output_text.delta","delta":"Streamed reply"}\n\ndata: [DONE]\n\n', { headers: { "Content-Type": "text/event-stream" } });
    const content = extraction ? JSON.stringify({ name: "Pat", email: "pat@example.test", phone: "", company: "Example", sms_consent: "no" }) : modelReply;
    return Response.json({ id: "resp_test", object: "response", status: "completed", output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: content, annotations: [] }] }] });
  }
  throw new Error(`Unexpected URL: ${url}`);
};
const { default: handler } = await import("../pages/api/chat.js");

function response() {
  return { statusCode: 200, text: "", status(code) { this.statusCode = code; return this; }, json(data) { this.data = data; return this; }, writeHead(code) { this.statusCode = code; }, write(value) { this.text += value; }, end() { this.writableEnded = true; } };
}
async function chat(bot, preview = false) {
  const res = response();
  await handler({ method: "POST", body: { bot_id: bot, conversation_id: "conversation", preview, messages: [{ role: "user", content: "Pat pat@example.test Example" }] } }, res);
  return res;
}

test("client sessions use their own prompt and never the shared webhook", async () => {
  for (const [id, instructions] of [["plumber", "PLUMBER PRIVATE FACT"], ["bakery", "BAKERY PRIVATE FACT"]]) {
    calls = [];
    sessions[id] = { allowed: true, agent_name: id, instructions, config: { lead_capture_enabled: true, required_lead_fields: ["name"] } };
    const result = await chat(id);
    assert.equal(result.data.reply, "A reply");
    const reply = calls.find((c) => c.url.includes("api.openai.com") && c.body.input[0].content === instructions);
    assert.ok(reply);
    assert.equal(calls.some((c) => c.url === process.env.LEAD_WEBHOOK_URL), false);
    assert.equal(calls.find((c) => c.url.endsWith("/ingest")).body.bot_id, id);
  }
});

test('pricing referral blocks model calls for price questions, including streamed replies', async () => {
  calls=[]; sessions.referral={allowed:true,agent_name:'Ava',instructions:'test',config:{pricing_policy:'refer'}};
  for (const stream of [false,true]) {
    const res=response();
    await handler({method:'POST',body:{bot_id:'referral',conversation_id:'preview-referral',preview:true,stream,messages:[{role:'user',content:'How much does it cost?'}]}},res);
    assert.match(stream?res.text:res.data.reply,/contact the business directly/i);
  }
  assert.equal(calls.some(c=>c.url.includes('api.openai.com')),false);
});

test('pricing referral screens model output before streaming it to a visitor', async () => {
  calls=[]; modelReply='Our service costs $500';
  try {
    const res=response();
    await handler({method:'POST',body:{bot_id:'referral',conversation_id:'preview-referral',preview:true,stream:true,messages:[{role:'user',content:'Tell me about your service'}]}},res);
    assert.match(res.text,/contact the business directly/i); assert.doesNotMatch(res.text,/500/);
    assert.equal(calls.some(c=>c.url.includes('api.openai.com')&&c.body.stream===true),false);
  } finally { modelReply='A reply'; }
});

test("Ena keeps sales instructions and existing webhook path", async () => {
  calls = [];
  sessions.ena = { allowed: true, agent_name: "Ena" };
  const result = await chat("ena");
  assert.equal(result.data.reply, "A reply");
  assert.ok(calls.some((c) => c.url.includes("api.openai.com") && c.body.input[0].content.includes("EnAction platform")));
  assert.ok(calls.some((c) => c.url === process.env.LEAD_WEBHOOK_URL));
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].email, "pat@example.test");
});

test("preview saves nothing and missing client configuration fails closed", async () => {
  calls = [];
  await chat("plumber", true);
  assert.equal(calls.some((c) => c.url.endsWith("/ingest") || c.url === process.env.LEAD_WEBHOOK_URL), false);
  calls = [];
  sessions.missing = { allowed: true };
  const result = await chat("missing");
  assert.match(result.data.reply, /temporarily unavailable/);
  assert.equal(calls.some((c) => c.url.includes("api.openai.com")), false);
});

test("streaming stays incremental and an inactive client never reaches OpenAI", async () => {
  calls = [];
  const res = response();
  await handler({ method: "POST", body: { bot_id: "plumber", conversation_id: "preview-x", preview: true, stream: true, messages: [{ role: "user", content: "Hello" }] } }, res);
  assert.equal(res.text, "Streamed reply");
  assert.equal(res.writableEnded, true);
  calls = [];
  sessions.paused = { allowed: false };
  const blocked = await chat("paused");
  assert.match(blocked.data.reply, /temporarily unavailable/);
  assert.equal(calls.some((c) => c.url.includes("api.openai.com")), false);
});

test("malformed identifiers and missing persistence identity fail before external calls", async () => {
  for (const body of [null, { bot_id: 42 }, { conversation_id: {} }, { conversation_id: "" }, { conversation_id: "preview-forged" }]) {
    calls = [];
    const res = response();
    await handler({ method: "POST", body: body === null ? null : {
      bot_id: "ena", conversation_id: "valid", messages: [{ role: "user", content: "Hello" }], ...body,
    } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(calls.length, 0);
  }
});

test("stream response stays open until conversation persistence completes", async () => {
  calls = [];
  const res = response();
  const previousFetch = globalThis.fetch;
  let persisted = false;
  globalThis.fetch = async (input, init) => {
    if (String(input).endsWith("/ingest")) {
      assert.equal(res.writableEnded, undefined);
      assert.equal(res.text, "Streamed reply");
      persisted = true;
    }
    return previousFetch(input, init);
  };
  try {
    await handler({ method: "POST", body: { bot_id: "plumber", conversation_id: "live-stream", stream: true, messages: [{ role: "user", content: "Hello" }] } }, res);
    assert.equal(persisted, true);
    assert.equal(res.writableEnded, true);
  } finally { globalThis.fetch = previousFetch; }
});
