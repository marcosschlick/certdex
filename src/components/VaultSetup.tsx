import { useState, type FormEvent } from "react";
import { focusFirstInvalid, validateVaultPath } from "../formValidation";
import type { TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";

export type VaultSelectionResult = {
  vault_path: string;
  profile_complete: boolean;
};

type VaultSetupProps = {
  defaultPath: string;
  missingVaultPath?: string | null;
  onSelect: (result: VaultSelectionResult) => void;
};

function previewVaultPath(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const cleaned = trimmed.length > 1 ? trimmed.replace(/[\\/]+$/, "") : trimmed;
  const separator = cleaned.includes("\\") && !cleaned.includes("/") ? "\\" : "/";
  const baseName = cleaned.split(/[\\/]/).filter(Boolean).pop() ?? "";
  if (baseName.toLowerCase() === "certdex") return cleaned;
  if (cleaned === "~") return "~/Certdex";
  if (cleaned.endsWith("/") || cleaned.endsWith("\\")) return `${cleaned}Certdex`;
  return `${cleaned}${separator}Certdex`;
}

export default function VaultSetup({ defaultPath, missingVaultPath = null, onSelect }: VaultSetupProps) {
  const { t, tError } = useI18n();
  const [path, setPath] = useState(defaultPath);
  const [picking, setPicking] = useState(false);
  const [opening, setOpening] = useState(false);
  const [fieldError, setFieldError] = useState<TranslationKey | undefined>();
  const [error, setError] = useState<{ error: unknown; fallback: TranslationKey } | null>(null);
  const busy = picking || opening;

  async function chooseFolder() {
    if (busy) return;
    setPicking(true);
    setError(null);
    try {
      const picked = await window.__TAURI__.core.invoke<string | null>("pick_vault_folder", {
        initialDir: path.trim() || defaultPath || undefined,
      });
      if (picked) {
        setPath(picked);
        setFieldError(undefined);
      }
    } catch (reason) {
      setError({ error: reason, fallback: "vault.pickError" });
    } finally {
      setPicking(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const pathError = validateVaultPath(path);
    if (pathError) {
      setFieldError(pathError);
      focusFirstInvalid(event.currentTarget);
      return;
    }
    setOpening(true);
    setFieldError(undefined);
    setError(null);
    try {
      const result = await window.__TAURI__.core.invoke<VaultSelectionResult>("select_vault", {
        path: path.trim(),
      });
      onSelect(result);
    } catch (reason) {
      setError({ error: reason, fallback: "vault.openError" });
    } finally {
      setOpening(false);
    }
  }

  const resolvedPreview = !fieldError ? previewVaultPath(path) : "";

  return (
    <section className="profile vault-setup-section">
      <div className="vault-setup-header">
        <img src="/certdex-logo.svg" alt="" className="brand-logo" />
        <div>
          <h1>{t("vault.setupTitle")}</h1>
          <p>{t("vault.setupPrompt")}</p>
        </div>
      </div>
      {missingVaultPath && (
        <p role="alert" className="surface-notice">
          {t("vault.missingNotice", { path: missingVaultPath })}
        </p>
      )}
      <form className="vault-setup surface-panel" noValidate onSubmit={handleSubmit}>
        <label className="profile-field-wide" data-required="true">
          <span>{t("vault.folderLabel")}</span>
          <div className="vault-path-row">
            <input
              name="vault_path"
              type="text"
              value={path}
              disabled={busy}
              aria-invalid={fieldError ? "true" : undefined}
              onChange={(event) => {
                setPath(event.target.value);
                setFieldError(undefined);
                setError(null);
              }}
            />
            <button
              type="button"
              className="liquid-glass-chip glass-secondary"
              disabled={busy}
              onClick={chooseFolder}
            >
              {t("vault.chooseFolder")}
            </button>
          </div>
          {fieldError && <span className="field-error">{t(fieldError)}</span>}
        </label>
        {resolvedPreview && (
          <p className="cv-hint">{t("vault.resolvedHint", { path: resolvedPreview })}</p>
        )}
        {error && (
          <p role="alert" className="surface-notice">
            {tError(error.error, error.fallback)}
          </p>
        )}
        <div className="profile-actions">
          <button type="submit" className="liquid-glass-chip glass-cta" disabled={busy}>
            {opening ? t("vault.opening") : t("vault.continue")}
          </button>
        </div>
      </form>
    </section>
  );
}
