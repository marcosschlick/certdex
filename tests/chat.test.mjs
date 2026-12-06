import assert from "node:assert/strict";
import test from "node:test";
import { createComponent } from "./componentHarness.mjs";

const nasa = {
  id: 42,
  title: "Galactic Problem Solver",
  document_type: "certificate",
  organization: "NASA",
  issue_date: "2025-05-10",
  file_path: "/home/user/Certificates/nasa.pdf",
};

function collectText(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  return collectText(node.props?.children);
}

function send(chat, message) {
  chat.find((node) => node.type === "input").props.onChange({ target: { value: message } });
  return chat.find((node) => node.type === "form").props.onSubmit({ preventDefault() {} });
}

const latestReply = (chat) => chat.find((node) => node.props?.className === "chat-reply");

test("chat renders a textual answer with document actions and sends recent context", async () => {
  const calls = [];
  const chat = createComponent("Chat", async (command, args) => {
    calls.push([command, args]);
    if (command !== "reply_to_chat") return null;
    assert.equal(typeof args.onChunk?.onmessage, "function");
    return {
      query: args.query,
      answer: args.history.length ? "Foi emitido em 10 de maio de 2025." : "Sim, você tem um certificado da NASA.",
      results: [nasa],
    };
  }, false, {}, { navigator: { languages: ["pt-BR"] } });

  await send(chat, "Tenho certificado da NASA?");
  assert.equal(collectText(latestReply(chat)), "Sim, você tem um certificado da NASA.");
  assert.equal(collectText(chat.find((node) => node.props?.className === "chat-result-path")), nasa.file_path);
  assert.equal(collectText(chat.find((node) => node.props?.className === "chat-result-type")), "Certificado");
  await chat.find((node) => node.props?.className === "chat-action-open").props.onClick();
  await chat.find((node) => node.props?.className === "chat-action-reveal").props.onClick();
  await send(chat, "Qual foi a data?");

  const serializedCalls = calls.map(([command, args]) => {
    if (command !== "reply_to_chat") return [command, JSON.parse(JSON.stringify(args))];
    const { query, locale, history } = args;
    return [command, JSON.parse(JSON.stringify({ query, locale, history }))];
  });
  assert.deepEqual(serializedCalls, [
    ["reply_to_chat", { query: "Tenho certificado da NASA?", locale: "pt-BR", history: [] }],
    ["open_document", { id: 42 }],
    ["reveal_document", { id: 42 }],
    ["reply_to_chat", { query: "Qual foi a data?", locale: "pt-BR", history: [
      { question: "Tenho certificado da NASA?", answer: "Sim, você tem um certificado da NASA.", document_ids: [42] },
    ] }],
  ]);
  assert.ok(collectText(chat.find((node) => node.props?.className === "chat-messages")).includes("Foi emitido em 10 de maio de 2025."));
});

test("chat streams incremental reply chunks before finalizing the message", async () => {
  let finish;
  let channel;
  const chat = createComponent("Chat", (_command, args) => {
    channel = args.onChunk;
    return new Promise((resolve) => {
      finish = () => resolve({ query: args.query, answer: "Sim, você tem.", results: [nasa] });
    });
  }, false, {}, { navigator: { languages: ["pt-BR"] } });

  const sending = send(chat, "Tenho certificado da NASA?");
  assert.equal(collectText(chat.find((node) => node.props?.role === "status")), "Preparando uma resposta…");
  channel.onmessage("Sim, ");
  assert.equal(collectText(latestReply(chat)), "Sim, ");
  assert.equal(chat.find((node) => node.props?.role === "status"), undefined);
  channel.onmessage("você tem.");
  assert.equal(collectText(latestReply(chat)), "Sim, você tem.");
  finish();
  await sending;
  assert.equal(collectText(latestReply(chat)), "Sim, você tem.");
  assert.ok(chat.find((node) => node.props?.className === "chat-result-card"));
});

test("general questions receive only text and sending keeps a stable label", async () => {
  let finish;
  let calls = 0;
  const chat = createComponent("Chat", (_command, { query }) => {
    calls += 1;
    return new Promise((resolve) => { finish = () => resolve({ query, answer: "Meu nome é Certdex.", results: [] }); });
  }, false, {}, { navigator: { languages: ["pt-BR"] } });
  chat.find((node) => node.type === "input").props.onChange({ target: { value: "Qual o teu nome?" } });
  const submit = chat.find((node) => node.type === "form").props.onSubmit;
  const sending = submit({ preventDefault() {} });
  await submit({ preventDefault() {} });
  assert.equal(calls, 1);
  const button = chat.find((node) => node.props?.type === "submit");
  assert.equal(button.props.disabled, true);
  assert.equal(collectText(button), "Enviar");
  assert.equal(collectText(chat.find((node) => node.props?.role === "status")), "Preparando uma resposta…");
  finish();
  await sending;
  assert.equal(collectText(latestReply(chat)), "Meu nome é Certdex.");
  assert.equal(chat.find((node) => node.props?.className === "chat-result-card"), undefined);
});

test("chat keeps translated search results and action errors when the assistant is unavailable", async () => {
  let fail = false;
  const chat = createComponent("Chat", async (command, args) => {
    if (command === "open_document") throw "document.file_not_found";
    if (fail) throw "database.error";
    return { query: args.query, answer: null, results: [nasa] };
  }, false, {}, { navigator: { languages: ["es-UY"] } });
  await send(chat, "NASA");
  assert.equal(collectText(latestReply(chat)), 'Se encontró 1 documento para "NASA":');
  assert.match(collectText(chat.find((node) => node.props?.className === "chat-unavailable")), /palabras clave/);
  await chat.find((node) => node.props?.className === "chat-action-open").props.onClick();
  assert.match(collectText(chat.find((node) => node.props?.role === "alert")), /archivo/i);

  fail = true;
  await send(chat, "retry");
  assert.equal(collectText(chat.find((node) => node.props?.role === "alert")), "Ocurrió un error en la base de datos. Intentá de nuevo.");
});

test("chat renders exact counts and count limitations with localized text", async () => {
  for (const [locale, count, certificatesOnly, year, expected] of [
    ["en", 1250, false, null, "You have 1,250 documents in your catalog."],
    ["pt-BR", 1, true, "2025", "Você tem 1 certificado de 2025."],
    ["es-UY", 0, true, null, "Tenés 0 certificados en tu catálogo."],
  ]) {
    const chat = createComponent("Chat", async (_command, { query }) => ({
      query,
      answer: null,
      results: [],
      catalog_count: { kind: "exact", count, certificates_only: certificatesOnly, year },
    }), false, {}, { navigator: { languages: [locale] } });
    await send(chat, "Count");
    assert.equal(collectText(latestReply(chat)), expected);
    assert.equal(chat.find((node) => node.props?.className === "chat-unavailable"), undefined);
  }

  const chat = createComponent("Chat", async (_command, { query }) => ({
    query, answer: null, results: [], catalog_count: { kind: "unsupported" },
  }), false, {}, { navigator: { languages: ["pt-BR"] } });
  await send(chat, "Quantos certificados da NASA eu tenho?");
  assert.match(collectText(latestReply(chat)), /no total ou por ano/);
  assert.equal(chat.find((node) => node.props?.className === "chat-unavailable"), undefined);
});

test("forwards formatted catalog count into follow-up history and hides file actions when path is empty", async () => {
  const calls = [];
  const chat = createComponent("Chat", async (_command, args) => {
    calls.push(args);
    if (calls.length === 1) {
      return {
        query: args.query,
        answer: null,
        results: [],
        catalog_count: { kind: "exact", count: 1, certificates_only: true, year: null },
      };
    }
    return {
      query: args.query,
      answer: "Você tem 1 certificado no catálogo:\n- Galactic Problem Solver (NASA)",
      results: [{ ...nasa, file_path: "" }],
    };
  }, false, {}, { navigator: { languages: ["pt-BR"] } });

  await send(chat, "Quantos certificados eu tenho?");
  await send(chat, "quais são?");

  assert.deepEqual(JSON.parse(JSON.stringify(calls[1].history)), [
    {
      question: "Quantos certificados eu tenho?",
      answer: "Você tem 1 certificado no seu catálogo.",
      document_ids: [],
    },
  ]);
  const card = chat.find((node) => node.props?.className === "chat-result-card");
  assert.ok(card);
  assert.match(collectText(card), /Galactic Problem Solver/);
  assert.equal(chat.find((node) => node.props?.className === "chat-result-path"), undefined);
  assert.equal(chat.find((node) => node.props?.className === "chat-action-open"), undefined);
  assert.equal(chat.find((node) => node.props?.className === "chat-action-reveal"), undefined);
});
