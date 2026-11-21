import { useEffect, useRef, useState, type FormEvent } from "react";
import type { TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";

type ChatDocumentResult = {
  id: number;
  title: string | null;
  document_type: string;
  organization: string | null;
  issue_date: string | null;
  file_path: string;
};

type ChatReply = {
  query: string;
  answer: string | null;
  results: ChatDocumentResult[];
};

type ChatMessage =
  | { id: number; role: "user"; text: string }
  | ({ id: number; role: "assistant" } & ChatReply);

type ErrorState = { error: unknown; fallback: TranslationKey } | null;

function Chat() {
  const { locale, t, tDocType, tError, formatDate, formatNumber } = useI18n();
  const [query, setQuery] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<ErrorState>(null);
  const [actionError, setActionError] = useState<ErrorState>(null);
  const inFlight = useRef(false);
  const nextMessageId = useRef(1);
  const messageLog = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);

  useEffect(() => {
    const log = messageLog.current;
    if (log && followLatest.current) log.scrollTop = log.scrollHeight;
  }, [messages.length]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || inFlight.current) return;
    inFlight.current = true;
    followLatest.current = true;
    setError(null);
    setActionError(null);
    const userMessageId = nextMessageId.current++;
    setMessages((previous) => [...previous, { id: userMessageId, role: "user", text: trimmed }]);
    setQuery("");
    setSearching(true);
    try {
      const history = messages.flatMap((message) => message.role === "assistant" && message.answer ? [{
        question: message.query,
        answer: message.answer,
        document_ids: message.results.map(({ id }) => id),
      }] : []).slice(-3);
      const response = await window.__TAURI__.core.invoke<ChatReply>(
        "reply_to_chat",
        { query: trimmed, locale, history },
      );
      const assistantMessageId = nextMessageId.current++;
      setMessages((previous) => [
        ...previous,
        { id: assistantMessageId, role: "assistant", ...response },
      ]);
    } catch (reason) {
      setError({ error: reason, fallback: "chat.searchError" });
    } finally {
      inFlight.current = false;
      setSearching(false);
    }
  }

  async function openDocument(id: number) {
    setActionError(null);
    try {
      await window.__TAURI__.core.invoke("open_document", { id });
    } catch (reason) {
      setActionError({ error: reason, fallback: "chat.openError" });
    }
  }

  async function revealDocument(id: number) {
    setActionError(null);
    try {
      await window.__TAURI__.core.invoke("reveal_document", { id });
    } catch (reason) {
      setActionError({ error: reason, fallback: "chat.revealError" });
    }
  }

  function formatReply(searchQuery: string, count: number): string {
    if (count === 0) return t("chat.replyNone", { query: searchQuery });
    const key = count === 1 ? "chat.replyOne" : "chat.replyMany";
    return t(key, { count: formatNumber(count), query: searchQuery });
  }

  return (
    <section className="chat">
      <h1>{t("chat.title")}</h1>
      <div className="chat-messages" ref={messageLog} role="log" aria-live="polite" onScroll={(event) => {
        const log = event.currentTarget;
        followLatest.current = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
      }}>
        {messages.length === 0 && (
          <p className="chat-empty liquid-glass" data-liquid-glass="">
            {t("chat.empty")}
          </p>
        )}
        {messages.map((message) =>
          message.role === "user" ? (
            <article key={message.id} className="chat-message chat-message-user liquid-glass" data-liquid-glass="">
              <p>{message.text}</p>
            </article>
          ) : (
            <article key={message.id} className="chat-message chat-message-assistant liquid-glass" data-liquid-glass="">
              <p className="chat-reply">{message.answer ?? formatReply(message.query, message.results.length)}</p>
              {message.answer === null && (
                <p className="chat-unavailable">{t("chat.aiUnavailable")}</p>
              )}
              {message.results.length > 0 && (
                <ul className="chat-results">
                  {message.results.map((result) => (
                    <li key={result.id} className="chat-result-card">
                      <div className="chat-result-header">
                        <strong>{result.title || t("chat.untitled")}</strong>
                        <span className="chat-result-type">{tDocType(result.document_type)}</span>
                      </div>
                      {(result.organization || result.issue_date) && (
                        <p className="chat-result-meta">
                          {[result.organization, result.issue_date ? formatDate(result.issue_date, "") : ""].filter(Boolean).join(" · ")}
                        </p>
                      )}
                      <p className="chat-result-path">{result.file_path}</p>
                      <div className="chat-result-actions">
                        <button
                          type="button"
                          className="chat-action-open"
                          onClick={() => openDocument(result.id)}
                        >
                          {t("chat.open")}
                        </button>
                        <button
                          type="button"
                          className="chat-action-reveal"
                          onClick={() => revealDocument(result.id)}
                        >
                          {t("chat.showInFolder")}
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          ),
        )}
      </div>
      {error && (
        <p className="chat-error liquid-glass-menu" role="alert">
          {tError(error.error, error.fallback)}
        </p>
      )}
      {actionError && (
        <p className="chat-error liquid-glass-menu" role="alert">
          {tError(actionError.error, actionError.fallback)}
        </p>
      )}
      {searching && <p className="chat-progress liquid-glass-menu" role="status">{t("chat.searching")}</p>}
      <form className="chat-form" onSubmit={handleSubmit}>
        <label className="chat-input-label liquid-glass" data-liquid-glass="">
          <span>{t("chat.searchLabel")}</span>
          <input
            type="text"
            value={query}
            maxLength={1500}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("chat.searchPlaceholder")}
          />
        </label>
        <button type="submit" className="liquid-glass-chip glass-cta" disabled={searching || !query.trim()}>
          {t("chat.send")}
        </button>
      </form>
    </section>
  );
}

export default Chat;
