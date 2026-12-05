import { useEffect, useRef, useState, type FormEvent } from "react";
import CvGenerator from "../components/CvGenerator";
import ProfileCvSections from "../components/ProfileCvSections";
import type { Locale, TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";
import { isProfileComplete } from "../profile";
import {
  applyCvTranslationsToTopLevel,
  getCvFallbackLocales,
  hasResumeChanges,
  isCvContentFormEmpty,
  toCvContentForm,
  toCvContentPayload,
  toProfileFormData,
  toProfileSavePayload,
  updateProfileLocaleCv,
  type CvContentPayload,
  type ProfileApiData,
  type ProfileFormData,
} from "../profileCv";

type ResumeMessage =
  | { key: TranslationKey }
  | { error: unknown; fallback: TranslationKey }
  | null;

type ResumeTextFieldName = "headline" | "professional_summary" | "academic_summary" | "additional_info";

type ResumeField = {
  name: ResumeTextFieldName;
  labelKey: TranslationKey;
  multiline?: boolean;
  placeholderKey?: TranslationKey;
};

const resumeFields: ResumeField[] = [
  { name: "headline", labelKey: "profile.headline", placeholderKey: "profile.headlinePlaceholder" },
  { name: "professional_summary", labelKey: "profile.professionalSummary", multiline: true },
  { name: "academic_summary", labelKey: "profile.academicSummary", multiline: true },
  { name: "additional_info", labelKey: "profile.additionalInfo", multiline: true },
];

const contentTabs: { value: Locale; tabKey: TranslationKey; nameKey: TranslationKey }[] = [
  { value: "pt-BR", tabKey: "resume.tabPtBr", nameKey: "cv.localePtBr" },
  { value: "en", tabKey: "resume.tabEn", nameKey: "cv.localeEn" },
  { value: "es-UY", tabKey: "resume.tabEsUy", nameKey: "cv.localeEsUy" },
];

function Resume() {
  const { locale, t, tError } = useI18n();
  const [profile, setProfile] = useState<ProfileFormData | null>(null);
  const [savedProfile, setSavedProfile] = useState<ProfileFormData | null>(null);
  const [contentLocale, setContentLocale] = useState<Locale>(locale);
  const [message, setMessage] = useState<ResumeMessage>(null);
  const [saving, setSaving] = useState(false);
  const [translatingSource, setTranslatingSource] = useState<Locale | null>(null);
  const [translationStatus, setTranslationStatus] = useState<TranslationKey | null>(null);
  const [translationError, setTranslationError] = useState<unknown>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    window.__TAURI__.core.invoke<ProfileApiData>("get_profile")
      .then((data) => {
        if (!active) return;
        const normalized = applyCvTranslationsToTopLevel(toProfileFormData(data, locale), locale);
        setProfile(normalized);
        setSavedProfile(normalized);
      })
      .catch(() => { if (active) setMessage({ key: "resume.loadError" }); });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, []);

  const translating = translatingSource !== null;
  const busy = saving || translating;

  function selectContentLocale(nextLocale: Locale) {
    if (busy) return;
    setContentLocale(nextLocale);
    setTranslationStatus(null);
    setTranslationError(null);
  }

  async function handleTranslateFrom(sourceLocale: Locale) {
    if (!profile || busy) return;
    const sourceContent = profile.cv_translations[sourceLocale];
    if (isCvContentFormEmpty(sourceContent)) return;
    const targetLocale = contentLocale;
    setTranslatingSource(sourceLocale);
    setTranslationStatus(null);
    setTranslationError(null);
    setMessage(null);
    try {
      const translated = await window.__TAURI__.core.invoke<CvContentPayload>("translate_cv_content", {
        content: toCvContentPayload(sourceContent),
        sourceLocale,
        targetLocale,
      });
      if (!mountedRef.current) return;
      setProfile((current) => current && updateProfileLocaleCv(current, targetLocale, toCvContentForm(translated), locale));
      setTranslationStatus("resume.translated");
    } catch (error) {
      if (!mountedRef.current) return;
      setTranslationError(error);
    } finally {
      if (mountedRef.current) setTranslatingSource(null);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || busy) return;
    if (!isProfileComplete(profile)) {
      setMessage({ key: "error.profile.required_fields" });
      return;
    }
    setSaving(true);
    setMessage(null);
    setTranslationStatus(null);
    setTranslationError(null);
    const payload = toProfileSavePayload(applyCvTranslationsToTopLevel(profile, locale));
    try {
      await window.__TAURI__.core.invoke("save_profile", { profile: payload });
      const next = applyCvTranslationsToTopLevel(toProfileFormData(payload, locale), locale);
      setProfile(next);
      setSavedProfile(next);
      setMessage({ key: "resume.saved" });
    } catch (error) {
      setMessage({ error, fallback: "resume.saveError" });
    } finally {
      setSaving(false);
    }
  }

  const renderedMessage = !message
    ? ""
    : "key" in message
      ? t(message.key)
      : tError(message.error, message.fallback);

  const isDirty = profile !== null && savedProfile !== null && hasResumeChanges(profile, savedProfile);
  const showStickyBar = isDirty || saving;
  const activeContent = profile?.cv_translations[contentLocale];
  const availableSources = profile
    ? contentTabs.filter((item) => item.value !== contentLocale && !isCvContentFormEmpty(profile.cv_translations[item.value]))
    : [];

  return (
    <section className="profile">
      <h1>{t("resume.title")}</h1>
      {profile && activeContent ? (
        <>
          <CvGenerator disabled={busy} fallbackLocales={getCvFallbackLocales(profile)} />
          <form onSubmit={handleSubmit}>
            <div className="resume-locale-bar surface-panel">
              <div className="resume-locale-controls">
                <div className="cv-control-group">
                  <span className="cv-control-label">{t("resume.contentLanguage")}</span>
                  <div className="cv-segmented" role="tablist" aria-label={t("resume.contentLanguage")}>
                    {contentTabs.map((item) => (
                      <button
                        key={item.value}
                        type="button"
                        role="tab"
                        aria-selected={contentLocale === item.value}
                        className="glass-option cv-segment"
                        disabled={busy}
                        onClick={() => selectContentLocale(item.value)}
                      >
                        {t(item.tabKey)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="resume-translate-actions">
                  {availableSources.length === 0 ? (
                    <button
                      type="button"
                      className="liquid-glass-chip glass-secondary resume-translate-button"
                      disabled
                    >
                      {t("resume.translateWithAi")}
                    </button>
                  ) : (
                    availableSources.map((sourceItem) => (
                      <button
                        key={sourceItem.value}
                        type="button"
                        className="liquid-glass-chip glass-secondary resume-translate-button"
                        disabled={busy}
                        onClick={() => handleTranslateFrom(sourceItem.value)}
                      >
                        {translatingSource === sourceItem.value && <span className="cv-spinner" aria-hidden="true" />}
                        <span>
                          {translatingSource === sourceItem.value
                            ? t("resume.translating")
                            : t("resume.translateFrom", { language: t(sourceItem.nameKey) })}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
              {translationStatus && <p role="status" className="surface-notice cv-feedback">{t(translationStatus)}</p>}
              {translationError !== null && (
                <p role="alert" className="surface-notice cv-feedback">{tError(translationError, "resume.translateError")}</p>
              )}
            </div>
            <fieldset disabled={busy} className="profile-fields surface-panel">
              {resumeFields.map((field) => (
                <label key={field.name} className="profile-field-wide">
                  <span>{t(field.labelKey)}</span>
                  {field.multiline ? (
                    <textarea
                      name={field.name}
                      rows={4}
                      value={activeContent[field.name]}
                      onChange={(event) => {
                        const value = event.target.value;
                        setProfile((current) => current && updateProfileLocaleCv(
                          current,
                          contentLocale,
                          { ...current.cv_translations[contentLocale], [field.name]: value },
                          locale,
                        ));
                        setMessage(null);
                        setTranslationStatus(null);
                        setTranslationError(null);
                      }}
                    />
                  ) : (
                    <input
                      name={field.name}
                      type="text"
                      value={activeContent[field.name]}
                      placeholder={field.placeholderKey ? t(field.placeholderKey) : undefined}
                      onChange={(event) => {
                        const value = event.target.value;
                        setProfile((current) => current && updateProfileLocaleCv(
                          current,
                          contentLocale,
                          { ...current.cv_translations[contentLocale], [field.name]: value },
                          locale,
                        ));
                        setMessage(null);
                        setTranslationStatus(null);
                        setTranslationError(null);
                      }}
                    />
                  )}
                </label>
              ))}
            </fieldset>
            <ProfileCvSections
              value={{
                education: activeContent.education,
                experience: activeContent.experience,
                skills: activeContent.skills,
                languages: activeContent.languages,
              }}
              disabled={busy}
              onChange={(cvLists) => {
                setProfile((current) => current && updateProfileLocaleCv(
                  current,
                  contentLocale,
                  { ...current.cv_translations[contentLocale], ...cvLists },
                  locale,
                ));
                setMessage(null);
                setTranslationStatus(null);
                setTranslationError(null);
              }}
            />
            <div className={showStickyBar ? "profile-actions sticky-save-bar liquid-glass" : "profile-actions"}>
              {showStickyBar && <span className="sticky-save-label">{t("form.unsavedChanges")}</span>}
              <div className="sticky-save-actions">
                <button type="submit" className="liquid-glass-chip glass-cta" disabled={busy}>
                  {saving ? t("profile.saving") : t("profile.saveChanges")}
                </button>
                <p role="status" className="surface-notice">{renderedMessage}</p>
              </div>
            </div>
          </form>
        </>
      ) : (
        <p role="status" className="surface-notice">{renderedMessage || t("resume.loading")}</p>
      )}
    </section>
  );
}

export default Resume;
