import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import FilePicker from "../components/FilePicker";
import ProfileLocation from "../components/ProfileLocation";
import { invalidFieldMessage } from "../formValidation";
import { type TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";
import { isProfileComplete, requiredProfileFields } from "../profile";
import {
  hasProfileChanges,
  toProfileFormData,
  toProfileSavePayload,
  type ProfileApiData,
  type ProfileFormData,
} from "../profileCv";

type ProfileMessage =
  | { key: TranslationKey }
  | { error: unknown; fallback: TranslationKey }
  | null;

type TextProfileFieldName =
  | "name"
  | "email"
  | "phone"
  | "github"
  | "linkedin"
  | "orcid"
  | "google_scholar"
  | "website"
  | "documents_dir";

type ProfileField = {
  name: TextProfileFieldName;
  labelKey: TranslationKey;
  wide?: boolean;
  placeholder?: string;
};

const identityFields: ProfileField[] = [
  { name: "name", labelKey: "profile.name", wide: true },
  { name: "email", labelKey: "profile.email" },
  { name: "phone", labelKey: "profile.phone" },
];

const documentsDirField: ProfileField = {
  name: "documents_dir",
  labelKey: "profile.documentsDir",
  wide: true,
  placeholder: "~/Certdex",
};

const linkFields: ProfileField[] = [
  { name: "github", labelKey: "profile.github" },
  { name: "linkedin", labelKey: "profile.linkedin" },
  { name: "orcid", labelKey: "profile.orcid" },
  { name: "google_scholar", labelKey: "profile.googleScholar" },
  { name: "website", labelKey: "profile.website", wide: true },
];

function Profile({
  setup = false,
  photoUrl = null,
  onComplete,
  onPhotoChange,
}: {
  setup?: boolean;
  photoUrl?: string | null;
  onComplete?: () => void;
  onPhotoChange?: () => void;
}) {
  const { locale, t, tError } = useI18n();
  const [profile, setProfile] = useState<ProfileFormData | null>(null);
  const [savedProfile, setSavedProfile] = useState<ProfileFormData | null>(null);
  const [message, setMessage] = useState<ProfileMessage>(null);
  const [saving, setSaving] = useState(false);
  const [photoName, setPhotoName] = useState("");

  useEffect(() => {
    let active = true;
    window.__TAURI__.core.invoke<ProfileApiData>("get_profile")
      .then((data) => {
        if (!active) return;
        const normalized = toProfileFormData(data, locale);
        setProfile(normalized);
        setSavedProfile(normalized);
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
    const payload = toProfileSavePayload(profile);
    try {
      await window.__TAURI__.core.invoke("save_profile", { profile: payload });
      if (setup) onComplete?.();
      else {
        const next = toProfileFormData(payload, locale);
        setProfile(next);
        setSavedProfile(next);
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
      const data = new Uint8Array(await file.arrayBuffer());
      await window.__TAURI__.core.invoke("save_profile_photo", data);
      setPhotoName(file.name);
      onPhotoChange?.();
      setMessage({ key: "profile.photoSaved" });
    } catch (error) {
      setMessage({ error, fallback: "profile.photoSaveError" });
    } finally {
      setSaving(false);
    }
  }

  async function handlePhotoRemove() {
    if (saving || !photoUrl) return;
    setSaving(true);
    setMessage(null);
    try {
      await window.__TAURI__.core.invoke("remove_profile_photo");
      setPhotoName("");
      onPhotoChange?.();
      setMessage({ key: "profile.photoRemoved" });
    } catch (error) {
      setMessage({ error, fallback: "profile.photoRemoveError" });
    } finally {
      setSaving(false);
    }
  }

  const renderedMessage = !message
    ? ""
    : "key" in message
      ? t(message.key)
      : tError(message.error, message.fallback);

  const isDirty = !setup && profile !== null && savedProfile !== null && hasProfileChanges(profile, savedProfile);
  const showStickyBar = !setup && (isDirty || saving);

  function renderField(field: ProfileField) {
    const fieldProps = {
      name: field.name,
      value: profile?.[field.name] ?? "",
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        const value = event.target.value;
        setProfile((current) => current && { ...current, [field.name]: value });
        setMessage(null);
      },
    };
    return (
      <label key={field.name} className={field.wide ? "profile-field-wide" : undefined}>
        <span>{t(field.labelKey)}</span>
        <input
          {...fieldProps}
          required={requiredProfileFields.some((name) => name === field.name)}
          type={field.name === "email" ? "email" : "text"}
          placeholder={field.placeholder}
        />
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
          {!setup && (
            <div className="photo-field surface-panel">
              <div className="photo-preview">
                {photoUrl ? (
                  <img src={photoUrl} alt={t("profile.photoPreviewAlt")} />
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" role="img" aria-label={t("app.noProfilePhoto")}>
                    <circle cx="12" cy="8" r="3.25" />
                    <path d="M5.5 19a6.5 6.5 0 0 1 13 0" />
                  </svg>
                )}
              </div>
              <div className="photo-controls">
                <FilePicker
                  label={t("profile.photoLabel")}
                  accept="image/png,image/jpeg,image/gif,image/webp"
                  fileName={photoName}
                  disabled={saving}
                  onSelect={handlePhotoChange}
                />
                <div className="photo-actions">
                  {photoUrl && (
                    <button
                      type="button"
                      className="delete-confirm photo-remove"
                      disabled={saving}
                      onClick={handlePhotoRemove}
                    >
                      {t("profile.removePhoto")}
                    </button>
                  )}
                  <span className="photo-hint">{t("profile.photoHint")}</span>
                </div>
              </div>
            </div>
          )}
          <fieldset disabled={saving} className="profile-fields surface-panel">
            {identityFields.map(renderField)}
            <ProfileLocation
              value={{ country: profile.country, state: profile.state, city: profile.city }}
              onChange={(location) => {
                setProfile((current) => current && { ...current, ...location });
                setMessage(null);
              }}
            />
            {!setup && (
              <>
                {renderField(documentsDirField)}
                <fieldset className="profile-links profile-field-wide">
                  <legend>{t("profile.links")}</legend>
                  {linkFields.map(renderField)}
                </fieldset>
              </>
            )}
          </fieldset>
          <div className={showStickyBar ? "profile-actions sticky-save-bar liquid-glass" : "profile-actions"}>
            {showStickyBar && <span className="sticky-save-label">{t("form.unsavedChanges")}</span>}
            <div className="sticky-save-actions">
              <button type="submit" className="liquid-glass-chip glass-cta" disabled={saving}>
                {saving ? t("profile.saving") : setup ? t("profile.saveAndContinue") : t("profile.saveChanges")}
              </button>
              <p role="status" className="surface-notice">{renderedMessage}</p>
            </div>
          </div>
        </form>
      ) : <p role="status" className="surface-notice">{renderedMessage || t("profile.loading")}</p>}
    </section>
  );
}

export default Profile;
