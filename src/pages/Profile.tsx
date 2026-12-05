import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import FilePicker from "../components/FilePicker";
import ProfileCvSections from "../components/ProfileCvSections";
import ProfileLocation from "../components/ProfileLocation";
import { invalidFieldMessage } from "../formValidation";
import { isSupportedLocale, localeLabels, supportedLocales, type TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";
import { isProfileComplete, requiredProfileFields } from "../profile";
import {
  toProfileCvForm,
  toProfileCvPayload,
  type ProfileCvFields,
  type ProfileCvForm,
} from "../profileCv";
import type { Residence } from "../profileLocation";

type ProfileBaseData = Residence & {
  name: string;
  email: string;
  phone: string;
  github: string;
  linkedin: string;
  orcid: string;
  website: string;
  professional_summary: string;
  academic_summary: string;
  documents_dir: string;
};

type ProfilePayload = ProfileBaseData & ProfileCvFields;
type ProfileFormData = ProfileBaseData & ProfileCvForm;

type ProfileMessage =
  | { key: TranslationKey }
  | { error: unknown; fallback: TranslationKey }
  | null;

declare global {
  interface Window {
    __TAURI__: {
      core: {
        invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
      };
    };
  }
}

type TextProfileFieldName =
  | "name"
  | "email"
  | "phone"
  | "github"
  | "linkedin"
  | "orcid"
  | "google_scholar"
  | "website"
  | "documents_dir"
  | "headline"
  | "professional_summary"
  | "academic_summary"
  | "additional_info";

type ProfileField = {
  name: TextProfileFieldName;
  labelKey: TranslationKey;
  multiline?: boolean;
  wide?: boolean;
  placeholder?: string;
  placeholderKey?: TranslationKey;
};

const identityFields: ProfileField[] = [
  { name: "name", labelKey: "profile.name" },
  { name: "email", labelKey: "profile.email" },
  { name: "phone", labelKey: "profile.phone" },
];

const additionalFields: ProfileField[] = [
  { name: "github", labelKey: "profile.github" },
  { name: "linkedin", labelKey: "profile.linkedin" },
  { name: "orcid", labelKey: "profile.orcid" },
  { name: "google_scholar", labelKey: "profile.googleScholar" },
  { name: "website", labelKey: "profile.website" },
  { name: "documents_dir", labelKey: "profile.documentsDir", placeholder: "~/Certdex" },
  { name: "headline", labelKey: "profile.headline", wide: true, placeholderKey: "profile.headlinePlaceholder" },
  { name: "professional_summary", labelKey: "profile.professionalSummary", multiline: true },
  { name: "academic_summary", labelKey: "profile.academicSummary", multiline: true },
  { name: "additional_info", labelKey: "profile.additionalInfo", multiline: true },
];

function Profile({ setup = false, onComplete, onPhotoChange }: { setup?: boolean; onComplete?: () => void; onPhotoChange?: () => void }) {
  const { locale, setLocale, t, tError } = useI18n();
  const [profile, setProfile] = useState<ProfileFormData | null>(null);
  const [message, setMessage] = useState<ProfileMessage>(null);
  const [saving, setSaving] = useState(false);
  const [photoName, setPhotoName] = useState("");

  useEffect(() => {
    let active = true;
    window.__TAURI__.core.invoke<ProfileBaseData & Partial<ProfileCvFields>>("get_profile")
      .then((data) => {
        if (active) setProfile({ ...data, documents_dir: data.documents_dir ?? "", ...toProfileCvForm(data) });
      })
      .catch(() => { if (active) setMessage({ key: "profile.loadError" }); });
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
    const payload: ProfilePayload = {
      name: profile.name,
      email: profile.email,
      phone: profile.phone,
      city: profile.city,
      state: profile.state,
      country: profile.country,
      github: profile.github,
      linkedin: profile.linkedin,
      orcid: profile.orcid,
      website: profile.website,
      professional_summary: profile.professional_summary,
      academic_summary: profile.academic_summary,
      documents_dir: profile.documents_dir ?? "",
      ...toProfileCvPayload(profile),
    };
    try {
      await window.__TAURI__.core.invoke("save_profile", { profile: payload });
      if (setup) onComplete?.();
      else {
        setProfile((current) => current && { ...current, ...toProfileCvForm(payload) });
        setMessage({ key: "profile.saved" });
      }
    } catch (error) {
      setMessage({ error, fallback: "profile.saveError" });
    } finally {
      setSaving(false);
    }
  }

  async function handlePhotoChange(file: File) {
    if (saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const data = Array.from(new Uint8Array(await file.arrayBuffer()));
      await window.__TAURI__.core.invoke("save_profile_photo", { data });
      setPhotoName(file.name);
      onPhotoChange?.();
      setMessage({ key: "profile.photoSaved" });
    } catch (error) {
      setMessage({ error, fallback: "profile.photoSaveError" });
    } finally {
      setSaving(false);
    }
  }

  const renderedMessage = !message
    ? ""
    : "key" in message
      ? t(message.key)
      : tError(message.error, message.fallback);

  function renderField(field: ProfileField) {
    const fieldProps = {
      name: field.name,
      value: profile?.[field.name] ?? "",
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = event.target.value;
        setProfile((current) => current && { ...current, [field.name]: value });
        setMessage(null);
      },
    };
    return (
      <label key={field.name} className={field.multiline || field.wide ? "profile-field-wide" : undefined}>
        <span>{t(field.labelKey)}</span>
        {field.multiline ? <textarea {...fieldProps} rows={4} /> : (
          <input {...fieldProps} required={requiredProfileFields.some((name) => name === field.name)}
            type={field.name === "email" ? "email" : "text"}
            placeholder={field.placeholderKey ? t(field.placeholderKey) : field.placeholder} />
        )}
      </label>
    );
  }

  return (
    <section className="profile">
      <h1>{setup ? t("profile.setupTitle") : t("profile.title")}</h1>
      {setup && <p>{t("profile.setupPrompt")}</p>}
      {profile ? (
        <form onSubmit={handleSubmit} onInvalid={(event) => {
          const key = invalidFieldMessage(event);
          if (key) setMessage({ key });
        }}>
          {!setup && <div className="photo-field surface-panel">
            <FilePicker label={t("profile.photoLabel")} accept="image/png,image/jpeg,image/gif,image/webp"
              fileName={photoName} disabled={saving} onSelect={handlePhotoChange} />
            <span className="photo-hint">{t("profile.photoHint")}</span>
          </div>}
          <fieldset disabled={saving} className="profile-fields surface-panel">
            <label>
              <span>{t("profile.language")}</span>
              <select
                value={locale}
                onChange={(event) => {
                  const next = event.target.value;
                  if (isSupportedLocale(next)) setLocale(next);
                }}
              >
                {supportedLocales.map((code) => (
                  <option key={code} value={code}>
                    {localeLabels[code]}
                  </option>
                ))}
              </select>
            </label>
            {identityFields.map(renderField)}
            <ProfileLocation
              value={{ country: profile.country, state: profile.state, city: profile.city }}
              onChange={(location) => {
                setProfile((current) => current && { ...current, ...location });
                setMessage(null);
              }}
            />
            {!setup && additionalFields.map(renderField)}
          </fieldset>
          {!setup && (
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
          )}
          <div className="profile-actions">
            <button type="submit" className="liquid-glass-chip glass-cta" disabled={saving}>{saving ? t("profile.saving") : setup ? t("profile.saveAndContinue") : t("profile.saveChanges")}</button>
            <p role="status" className="surface-notice">{renderedMessage}</p>
          </div>
        </form>
      ) : <p role="status" className="surface-notice">{renderedMessage || t("profile.loading")}</p>}
    </section>
  );
}

export default Profile;
