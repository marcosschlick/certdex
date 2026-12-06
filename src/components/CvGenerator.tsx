import { useState } from "react";
import type { Locale, TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";

type CvTemplate = "academic" | "professional";

const templates: { value: CvTemplate; labelKey: TranslationKey }[] = [
  { value: "academic", labelKey: "cv.templateAcademic" },
  { value: "professional", labelKey: "cv.templateProfessional" },
];

const cvLocales: { value: Locale; labelKey: TranslationKey }[] = [
  { value: "en", labelKey: "cv.localeEn" },
  { value: "pt-BR", labelKey: "cv.localePtBr" },
  { value: "es-UY", labelKey: "cv.localeEsUy" },
];

export default function CvGenerator({
  disabled = false,
  hasUnsavedChanges = false,
  fallbackLocales = [],
}: {
  disabled?: boolean;
  hasUnsavedChanges?: boolean;
  fallbackLocales?: readonly Locale[];
} = {}) {
  const { locale, t, tError } = useI18n();
  const [template, setTemplate] = useState<CvTemplate>("academic");
  const [cvLocale, setCvLocale] = useState<Locale>(locale);
  const [generating, setGenerating] = useState(false);
  const [status, setStatus] = useState<{ key: TranslationKey; params?: Record<string, string | number> } | null>(null);
  const [error, setError] = useState<{ error: unknown; fallback: TranslationKey } | null>(null);
  const locked = disabled || generating;
  const usesFallbackContent = fallbackLocales.includes(cvLocale);

  function selectTemplate(next: CvTemplate) {
    setTemplate(next);
    setStatus(null);
    setError(null);
  }

  function selectLocale(next: Locale) {
    setCvLocale(next);
    setStatus(null);
    setError(null);
  }

  async function generateCv() {
    if (locked || hasUnsavedChanges) return;
    setGenerating(true);
    setStatus(null);
    setError(null);
    try {
      const path = await window.__TAURI__.core.invoke<string>("generate_cv_pdf", {
        template,
        locale: cvLocale,
      });
      setStatus({ key: "cv.saved", params: { path } });
    } catch (err) {
      setError({ error: err, fallback: "cv.generateError" });
    } finally {
      setGenerating(false);
    }
  }

  return (
    <section id="cv-generator-panel" className="cv-generator liquid-glass" aria-label={t("cv.panelAria")}>
      <div className="cv-generator-controls">
        <div className="cv-control-group">
          <span className="cv-control-label">{t("cv.templateLabel")}</span>
          <div className="cv-segmented" role="group" aria-label={t("cv.templateLabel")}>
            {templates.map((item) => (
              <button
                key={item.value}
                type="button"
                className="glass-option cv-segment"
                aria-pressed={template === item.value}
                disabled={locked}
                onClick={() => selectTemplate(item.value)}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </div>
        </div>
        <div className="cv-control-group">
          <span className="cv-control-label">{t("cv.languageLabel")}</span>
          <div className="cv-segmented" role="group" aria-label={t("cv.languageLabel")}>
            {cvLocales.map((item) => (
              <button
                key={item.value}
                type="button"
                className="glass-option cv-segment"
                aria-pressed={cvLocale === item.value}
                disabled={locked}
                onClick={() => selectLocale(item.value)}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          className="liquid-glass-chip glass-cta cv-generate-button"
          disabled={locked || hasUnsavedChanges}
          onClick={generateCv}
        >
          {generating && <span className="cv-spinner" aria-hidden="true" />}
          <span>{generating ? t("cv.generating") : t("cv.generatePdf")}</span>
        </button>
      </div>
      {hasUnsavedChanges && <p role="note" className="cv-fallback-notice">{t("cv.unsavedChangesNotice")}</p>}
      {usesFallbackContent && <p role="note" className="cv-fallback-notice">{t("cv.emptyLocaleFallback")}</p>}
      {status && <p role="status" className="surface-notice cv-feedback">{t(status.key, status.params)}</p>}
      {error && <p role="alert" className="surface-notice cv-feedback">{tError(error.error, error.fallback)}</p>}
    </section>
  );
}
