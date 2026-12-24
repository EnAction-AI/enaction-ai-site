// Isolated test widget. The bot id stays in the browser and is resolved by the
// staging chat endpoint, which enforces the business and subscription gate.
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Test agent</title><style>body{font-family:system-ui,sans-serif;margin:0;color:#172033}main{display:flex;flex-direction:column;height:100vh}header,form{padding:14px;border-bottom:1px solid #ddd}#log{flex:1;overflow:auto;padding:16px}form{display:flex;gap:8px}input{flex:1;min-width:0;padding:10px}button{padding:10px}</style></head><body><main><header>Chat with us</header><div id="log" role="log" aria-live="polite"><p>How can we help you?</p></div><form><label for="message">Message</label><input id="message" maxlength="4000" required><button>Send</button></form></main><script>
const bot=new URLSearchParams(location.search).get('bot')||''; let conversation=''; try{conversation=crypto.randomUUID()}catch{}; const messages=[]; let busy=false; const form=document.querySelector('form'),input=document.querySelector('#message'),log=document.querySelector('#log');
function show(text){const p=document.createElement('p');p.textContent=text;log.appendChild(p)}
form.addEventListener('submit',async e=>{e.preventDefault();const text=input.value.trim();if(!bot||bot.length>128||!conversation||!text||busy||messages.length>=59)return;messages.push({role:'user',content:text});show(text);input.value='';busy=true;try{const r=await fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({bot_id:bot,conversation_id:conversation,messages})});const data=await r.json();if(!r.ok||typeof data.reply!=='string')throw Error('unavailable');messages.push({role:'assistant',content:data.reply});show(data.reply)}catch{show('Sorry, the chat is unavailable right now. Please try again later.')}finally{busy=false}});
</script></body></html>`;

export default function handler(req,res) {
  if (req.method !== 'GET') return res.status(405).end();
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'");
  return res.status(200).send(html);
}
