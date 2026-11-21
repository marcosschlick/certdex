import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import FilePicker from "../components/FilePicker";
import ProfileLocation from "../components/ProfileLocation";
import { invalidFieldMessage } from "../formValidation";
import { isSupportedLocale, localeLabels, supportedLocales, type TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";
import { isProfileComplete, requiredProfileFields } from "../profile";
import type { Residence } from "../profileLocation";

type ProfileData = Residence & {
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

type ProfileField = { name: keyof ProfileData; labelKey: TranslationKey; multiline?: boolean; placeholder?: string };
const identityFields: ProfileField[] = [
  { name: "name", labelKey: "profile.name" },
  { name: "email", labelKey: "profile.email" },
  { name: "phone", labelKey: "profile.phone" },
];
const additionalFields: ProfileField[] = [
  { name: "github", labelKey: "profile.github" },
  { name: "linkedin", labelKey: "profile.linkedin" },
  { name: "orcid", labelKey: "profile.orcid" },
  { name: "website", labelKey: "profile.website" },
  { name: "documents_dir", labelKey: "profile.documentsDir", placeholder: "~/Certdex" },
  { name: "professional_summary", labelKey: "profile.professionalSummary", multiline: true },
  { name: "academic_summary", labelKey: "profile.academicSummary", multiline: true },
];

function Profile({ setup = false, onComplete, onPhotoChange }: { setup?: boolean; onComplete?: () => void; onPhotoChange?: () => void }) {
  const { locale, setLocale, t, tError } = useI18n();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [message, setMessage] = useState<ProfileMessage>(null);
  const [saving, setSaving] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [photoName, setPhotoName] = useState("");

  useEffect(() => {
    let active = true;
    window.__TAURI__.core.invoke<ProfileData>("get_profile")
      .then((data) => { if (active) setProfile(data); })
      .catch(() => { if (active) setMessage({ key: "profile.loadError" }); });
    return () => { active = false; };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || saving || lookingUp) return;
    if (!isProfileComplete(profile)) {
      setMessage({ key: "error.profile.required_fields" });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await window.__TAURI__.core.invoke("save_profile", {
        profile: { ...profile, documents_dir: profile.documents_dir ?? "", postal_code: profile.postal_code?.trim() ?? "" },
      });
      if (setup) onComplete?.();
      else setMessage({ key: "profile.saved" });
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
      <label key={field.name} className={field.multiline ? "profile-field-wide" : undefined}>
        <span>{t(field.labelKey)}</span>
        {field.multiline ? <textarea {...fieldProps} rows={4} /> : (
          <input {...fieldProps} required={requiredProfileFields.some((name) => name === field.name)}
            type={field.name === "email" ? "email" : "text"} placeholder={field.placeholder} />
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
          {!setup && <div className="photo-field liquid-glass" data-liquid-glass="">
            <FilePicker label={t("profile.photoLabel")} accept="image/png,image/jpeg,image/gif,image/webp"
              fileName={photoName} disabled={saving} onSelect={handlePhotoChange} />
            <span className="photo-hint">{t("profile.photoHint")}</span>
          </div>}
          <fieldset disabled={saving} className="profile-fields liquid-glass" data-liquid-glass="">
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
              value={{ country: profile.country, state: profile.state, city: profile.city, postal_code: profile.postal_code ?? "" }}
              onChange={(location) => {
                setProfile((current) => current && { ...current, ...location });
                setMessage(null);
              }}
              lookingUp={lookingUp}
              onLookupChange={setLookingUp}
            />
            {!setup && additionalFields.map(renderField)}
          </fieldset>
          <div className="profile-actions">
            <button type="submit" className="liquid-glass-chip glass-cta" disabled={saving || lookingUp}>{saving ? t("profile.saving") : setup ? t("profile.saveAndContinue") : t("profile.saveChanges")}</button>
            <p role="status" className="liquid-glass-menu">{renderedMessage}</p>
          </div>
        </form>
      ) : <p role="status" className="liquid-glass-menu">{renderedMessage || t("profile.loading")}</p>}
    </section>
  );
}

export default Profile;
