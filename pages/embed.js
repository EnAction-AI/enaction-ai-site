import { useEffect, useRef, useState } from "react";

export async function getServerSideProps({ query }) {
  const bot = typeof query.bot === "string" ? query.bot.trim() : "";
  return { props: { bot: bot.length > 0 && bot.length <= 128 ? bot : "" } };
}

/** The public bot id selects a tenant; the chat API independently enforces
 * subscription, approval and account status for every message. */
export default function Embed({ bot }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [conversationId, setConversationId] = useState("");
  const end = useRef(null);
  useEffect(() => {
    if (!bot) return;
    // A reload starts a new conversation so an empty local transcript cannot
    // overwrite a previous visit's saved conversation.
    try { setConversationId(crypto.randomUUID()); } catch { setConversationId(""); }
  }, [bot]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [messages, busy]);
  async function send(event) {
    event.preventDefault();
    const text = input.trim();
    if (!bot || !conversationId || !text || busy || messages.length >= 59) return;
    const next = [...messages, { role: "user", content: text }];
    setMessages(next); setInput(""); setBusy(true);
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bot_id: bot, conversation_id: conversationId, messages: next }) });
      const result = await response.json();
      if (!response.ok || typeof result.reply !== "string") throw new Error("unavailable");
      setMessages([...next, { role: "assistant", content: result.reply }]);
    } catch {
      setMessages([...next, { role: "assistant", content: "Sorry, the chat is unavailable right now. Please try again later." }]);
    } finally { setBusy(false); }
  }
  return <main style={{ fontFamily: "system-ui, sans-serif", display: "flex", flexDirection: "column", height: "100vh", margin: 0, color: "#172033", background: "#fff" }}>
    <header style={{ padding: "14px 16px", borderBottom: "1px solid #ddd", fontWeight: 700 }}>Chat with us</header>
    <div role="log" aria-live="polite" aria-label="Conversation" style={{ flex: 1, overflowY: "auto", padding: 16 }}>
      {messages.length === 0 && <p>How can we help you?</p>}
      {messages.map((message, index) => <p key={index} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", textAlign: message.role === "user" ? "right" : "left" }}>{message.content}</p>)}
      {busy && <p>Replying…</p>}<div ref={end} />
    </div>
    <form onSubmit={send} style={{ display: "flex", gap: 8, padding: 12, borderTop: "1px solid #ddd" }}>
      <label htmlFor="embed-message" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden" }}>Your message</label>
      <input id="embed-message" value={input} onChange={(e) => setInput(e.target.value)} maxLength={4000} placeholder="Type a message" style={{ flex: 1, minWidth: 0, padding: 10 }} />
      <button type="submit" disabled={!bot || !conversationId || !input.trim() || busy || messages.length >= 59} style={{ padding: "10px 14px" }}>Send</button>
    </form>
    {messages.length >= 59 && <button type="button" onClick={() => { try { setConversationId(crypto.randomUUID()); setMessages([]); setInput(""); } catch { setConversationId(""); } }}>Start a new conversation</button>}
    {!bot && <p role="alert" style={{ padding: 12 }}>This chat is not configured.</p>}
  </main>;
}
