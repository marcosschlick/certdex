import assert from "node:assert/strict";
import test from "node:test";
import { createComponent } from "./componentHarness.mjs";

test("OllamaStatusBar stays hidden when ready or checking, renders download and pull progress, and retries on error", async () => {
  const listeners = new Map();
  let unlistenCalled = false;
  const invoked = [];

  const statusBar = createComponent(
    "components/OllamaStatusBar.tsx",
    (command) => {
      invoked.push(command);
      if (command === "get_ollama_runtime_status") {
        return Promise.resolve({
          phase: "checking",
          progress: null,
          model: "qwen3.5:2b",
          error: null,
        });
      }
      if (command === "retry_ollama_setup") {
        return Promise.resolve();
      }
      throw new Error(command);
    },
    true,
    {},
    {
      listen(event, handler) {
        listeners.set(event, handler);
        return Promise.resolve(() => {
          unlistenCalled = true;
        });
      },
    },
  );

  assert.equal(statusBar.find(() => true), undefined);
  await new Promise(setImmediate);
  assert.equal(statusBar.find(() => true), undefined);

  const emit = (payload) => listeners.get("ollama-runtime-status")({ payload });

  emit({ phase: "downloading_ollama", progress: 42, model: "qwen3.5:2b", error: null });
  const downloading = statusBar.find((node) => node.props?.role === "status");
  assert.ok(downloading);
  assert.equal(
    statusBar.find((node) => node.props?.className === "ollama-runtime-message").props.children,
    "Downloading Ollama… 42%",
  );
  assert.equal(
    statusBar.find((node) => node.props?.className === "ollama-runtime-fill").props.style.width,
    "42%",
  );

  emit({ phase: "extracting_ollama", progress: null, model: "qwen3.5:2b", error: null });
  assert.equal(
    statusBar.find((node) => node.props?.className === "ollama-runtime-message").props.children,
    "Extracting Ollama…",
  );
  assert.ok(
    statusBar.find((node) => node.props?.className === "ollama-runtime-fill ollama-runtime-fill-indeterminate"),
  );

  emit({ phase: "starting_ollama", progress: null, model: "qwen3.5:2b", error: null });
  assert.equal(
    statusBar.find((node) => node.props?.className === "ollama-runtime-message").props.children,
    "Starting Ollama…",
  );

  emit({ phase: "pulling_model", progress: 75, model: "qwen3.5:2b", error: null });
  assert.equal(
    statusBar.find((node) => node.props?.className === "ollama-runtime-message").props.children,
    "Downloading AI model (qwen3.5:2b)… 75%",
  );

  emit({ phase: "pulling_model", progress: null, model: "qwen3.5:2b", error: null });
  assert.equal(
    statusBar.find((node) => node.props?.className === "ollama-runtime-message").props.children,
    "Downloading AI model (qwen3.5:2b)…",
  );

  emit({ phase: "downloading_ollama", progress: null, model: "qwen3.5:2b", error: null });
  assert.equal(
    statusBar.find((node) => node.props?.className === "ollama-runtime-message").props.children,
    "Downloading Ollama…",
  );

  emit({ phase: "error", progress: null, model: "qwen3.5:2b", error: "ollama_runtime.download_failed" });
  const alert = statusBar.find((node) => node.props?.role === "alert");
  assert.ok(alert);
  assert.equal(
    statusBar.find((node) => node.props?.className === "ollama-runtime-message").props.children,
    "Could not download Ollama. Check your internet connection and try again.",
  );
  const retryButton = statusBar.find((node) => node.type === "button" && node.props.children === "Try again");
  assert.ok(retryButton);
  retryButton.props.onClick();
  assert.deepEqual(invoked, ["get_ollama_runtime_status", "retry_ollama_setup"]);

  emit({ phase: "ready", progress: 100, model: "qwen3.5:2b", error: null });
  assert.equal(statusBar.find(() => true), undefined);

  statusBar.unmount();
  assert.equal(unlistenCalled, true);
});

test("OllamaStatusBar renders localized error and progress messages in pt-BR and es-UY", async () => {
  for (const [locale, expectedPull, expectedError] of [
    [
      "pt-BR",
      "Baixando modelo de IA (qwen3.5:2b)… 50%",
      "Não foi possível baixar o modelo de IA. Verifique sua conexão com a internet e tente novamente.",
    ],
    [
      "es-UY",
      "Descargando modelo de IA (qwen3.5:2b)… 50%",
      "No se pudo descargar el modelo de IA. Revisá tu conexión a internet e intentá de nuevo.",
    ],
  ]) {
    let handler;
    const statusBar = createComponent(
      "components/OllamaStatusBar.tsx",
      () => Promise.resolve({ phase: "pulling_model", progress: 50, model: "qwen3.5:2b", error: null }),
      true,
      {},
      {
        navigator: { languages: [locale], language: locale },
        listen(_event, fn) {
          handler = fn;
          return Promise.resolve(() => {});
        },
      },
    );

    statusBar.find(() => false);
    await new Promise(setImmediate);
    assert.equal(
      statusBar.find((node) => node.props?.className === "ollama-runtime-message").props.children,
      expectedPull,
    );

    handler({
      payload: {
        phase: "error",
        progress: null,
        model: "qwen3.5:2b",
        error: "ollama_runtime.pull_failed",
      },
    });
    assert.equal(
      statusBar.find((node) => node.props?.className === "ollama-runtime-message").props.children,
      expectedError,
    );
  }
});
