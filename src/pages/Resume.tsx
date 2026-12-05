import { useEffect, useState, type FormEvent } from "react";
import CvGenerator from "../components/CvGenerator";
import ProfileCvSections from "../components/ProfileCvSections";
import type { TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";
import { isProfileComplete } from "../profile";
import {
  hasResumeChanges,
  toProfileFormData,
  toProfileSavePayload,
  type ProfileBaseData,
  type ProfileCvFields,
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

function Resume() {
  const { t, tError } = useI18n();
  const [profile, setProfile] = useState<ProfileFormData | null>(null);
  const [savedProfile, setSavedProfile] = useState<ProfileFormData | null>(null);
  const [message, setMessage] = useState<ResumeMessage>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    window.__TAURI__.core.invoke<ProfileBaseData & Partial<ProfileCvFields>>("get_profile")
      .then((data) => {
        if (!active) return;
        const normalized = toProfileFormData(data);
        setProfile(normalized);
        setSavedProfile(normalized);
      })
      .catch(() => { if (active) setMessage({ key: "resume.loadError" }); });
    return () => { active = false; };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || saving) return;
    if (!isProfileComplete(profile)) {
      setMessage({ key: "error.profile.required_fields" });
      return;
    }
    setSaving(true);
    setMessage(null);
    const payload = toProfileSavePayload(profile);
    try {
      await window.__TAURI__.core.invoke("save_profile", { profile: payload });
      const next = toProfileFormData(payload);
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

  return (
    <section className="profile">
      <h1>{t("resume.title")}</h1>
      {profile ? (
        <>
          <CvGenerator disabled={saving} />
          <form onSubmit={handleSubmit}>
            <fieldset disabled={saving} className="profile-fields surface-panel">
              {resumeFields.map((field) => (
                <label key={field.name} className="profile-field-wide">
                  <span>{t(field.labelKey)}</span>
                  {field.multiline ? (
                    <textarea
                      name={field.name}
                      rows={4}
                      value={profile[field.name]}
                      onChange={(event) => {
                        const value = event.target.value;
                        setProfile((current) => current && { ...current, [field.name]: value });
                        setMessage(null);
                      }}
                    />
                  ) : (
                    <input
                      name={field.name}
                      type="text"
                      value={profile[field.name]}
                      placeholder={field.placeholderKey ? t(field.placeholderKey) : undefined}
                      onChange={(event) => {
                        const value = event.target.value;
                        setProfile((current) => current && { ...current, [field.name]: value });
                        setMessage(null);
                      }}
                    />
                  )}
                </label>
              ))}
            </fieldset>
            <ProfileCvSections
              value={{
                education: profile.education,
                experience: profile.experience,
                skills: profile.skills,
                languages: profile.languages,
              }}
              disabled={saving}
              onChange={(cvLists) => {
                setProfile((current) => current && { ...current, ...cvLists });
                setMessage(null);
              }}
            />
            <div className={showStickyBar ? "profile-actions sticky-save-bar liquid-glass" : "profile-actions"}>
              {showStickyBar && <span className="sticky-save-label">{t("form.unsavedChanges")}</span>}
              <div className="sticky-save-actions">
                <button type="submit" className="liquid-glass-chip glass-cta" disabled={saving}>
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
