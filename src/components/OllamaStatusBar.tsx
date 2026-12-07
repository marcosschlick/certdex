import { useEffect, useState } from "react";
import { useI18n } from "../i18nContext";

export type OllamaRuntimePhase =
  | "idle"
  | "checking"
  | "downloading_ollama"
  | "extracting_ollama"
  | "starting_ollama"
  | "pulling_model"
  | "ready"
  | "error";

export type OllamaRuntimeStatus = {
  phase: OllamaRuntimePhase;
  progress: number | null;
  model: string;
  error: string | null;
};

function OllamaStatusBar() {
  const { t, tError } = useI18n();
  const [status, setStatus] = useState<OllamaRuntimeStatus | null>(null);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    window.__TAURI__.core
      .invoke<OllamaRuntimeStatus>("get_ollama_runtime_status")
      .then((current) => {
        if (active) setStatus(current);
      })
      .catch(() => {});

    window.__TAURI__.event
      ?.listen<OllamaRuntimeStatus>("ollama-runtime-status", (event) => {
        if (active) setStatus(event.payload);
      })
      .then((stop) => {
        if (active) unlisten = stop;
        else stop();
      })
      .catch(() => {});

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  if (
    !status
    || status.phase === "idle"
    || status.phase === "checking"
    || status.phase === "ready"
  ) {
    return null;
  }

  function handleRetry() {
    window.__TAURI__.core.invoke("retry_ollama_setup").catch(() => {});
  }

  if (status.phase === "error") {
    return (
      <div role="alert" className="ollama-runtime-bar ollama-runtime-bar-error surface-panel">
        <span className="ollama-runtime-message">
          {tError(status.error, "ollamaRuntime.setupError")}
        </span>
        <button type="button" className="open-pdf" onClick={handleRetry}>
          {t("app.tryAgain")}
        </button>
      </div>
    );
  }

  let message: string;
  if (status.phase === "downloading_ollama") {
    message = status.progress !== null
      ? t("ollamaRuntime.downloadingOllamaProgress", { percent: status.progress })
      : t("ollamaRuntime.downloadingOllama");
  } else if (status.phase === "extracting_ollama") {
    message = t("ollamaRuntime.extractingOllama");
  } else if (status.phase === "starting_ollama") {
    message = t("ollamaRuntime.startingOllama");
  } else {
    message = status.progress !== null
      ? t("ollamaRuntime.pullingModelProgress", { model: status.model, percent: status.progress })
      : t("ollamaRuntime.pullingModel", { model: status.model });
  }

  const clampedProgress = status.progress !== null
    ? Math.max(0, Math.min(100, status.progress))
    : null;

  return (
    <div role="status" className="ollama-runtime-bar surface-panel">
      <div className="ollama-runtime-header">
        <span className="ollama-runtime-message">{message}</span>
      </div>
      <div className="ollama-runtime-track" aria-hidden="true">
        <div
          className={
            clampedProgress === null
              ? "ollama-runtime-fill ollama-runtime-fill-indeterminate"
              : "ollama-runtime-fill"
          }
          style={clampedProgress !== null ? { width: `${clampedProgress}%` } : undefined}
        />
      </div>
    </div>
  );
}

export default OllamaStatusBar;
