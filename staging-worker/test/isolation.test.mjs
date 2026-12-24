import test from 'node:test';
import assert from 'node:assert/strict';
import embed from '../api/embed.js';

function reply() { return { statusCode:0, headers:{}, status(n){this.statusCode=n;return this}, setHeader(k,v){this.headers[k]=v}, json(v){this.body=v;return this}, send(v){this.body=v;return this}, end(){return this} }; }
test('test chat refuses a non-staging portal before processing',async()=>{
  process.env.ENACTION_API_URL='https://enaction.ai'; process.env.ENACTION_INGEST_KEY='synthetic';
  const {default:chat}=await import('../api/chat.js?isolation'); const r=reply();
  await chat({method:'POST',body:{}},r); assert.equal(r.statusCode,503);
});
test('test widget escapes content through text nodes and has no remote destinations',()=>{
  const r=reply(); embed({method:'GET'},r); assert.equal(r.statusCode,200);
  assert.match(r.body,/p\.textContent=text/); assert.match(r.body,/fetch\('\/api\/chat'/);
  assert.match(r.headers['Content-Security-Policy'],/connect-src 'self'/);
  const denied=reply(); embed({method:'POST'},denied); assert.equal(denied.statusCode,405);
});
