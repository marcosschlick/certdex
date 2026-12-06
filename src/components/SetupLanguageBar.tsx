import { localeLabels, supportedLocales } from "../i18n.ts";
import { useI18n } from "../i18nContext";

export default function SetupLanguageBar() {
  const { locale, setLocale, t } = useI18n();

  return (
    <div className="setup-language-bar">
      <div className="cv-segmented" role="radiogroup" aria-label={t("settings.language")}>
        {supportedLocales.map((code) => (
          <button
            key={code}
            type="button"
            role="radio"
            aria-checked={locale === code}
            className="glass-option cv-segment"
            onClick={() => setLocale(code)}
          >
            {localeLabels[code]}
          </button>
        ))}
      </div>
    </div>
  );
}
