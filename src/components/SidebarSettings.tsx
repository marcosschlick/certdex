import { useEffect, useRef, useState } from "react";
import { localeLabels, supportedLocales, type TranslationKey } from "../i18n.ts";
import { useI18n } from "../i18nContext";
import type { VaultSelectionResult } from "./VaultSetup";

type SidebarSettingsProps = {
  vaultPath?: string | null;
  onVaultChange?: (result: VaultSelectionResult) => void;
};

function SidebarSettings({ vaultPath = null, onVaultChange }: SidebarSettingsProps = {}) {
  const { locale, setLocale, t, tError } = useI18n();
  const [open, setOpen] = useState(false);
  const [switchingFolder, setSwitchingFolder] = useState(false);
  const [folderError, setFolderError] = useState<{ error: unknown; fallback: TranslationKey } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open || typeof document === "undefined") return;

    function handlePointerDown(event: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  async function handleChangeFolder() {
    if (switchingFolder) return;
    setSwitchingFolder(true);
    setFolderError(null);
    let picked: string | null;
    try {
      picked = await window.__TAURI__.core.invoke<string | null>("pick_vault_folder", {
        initialDir: vaultPath ?? undefined,
      });
    } catch (error) {
      setFolderError({ error, fallback: "vault.pickError" });
      setSwitchingFolder(false);
      return;
    }
    if (!picked) {
      setSwitchingFolder(false);
      return;
    }
    try {
      const result = await window.__TAURI__.core.invoke<VaultSelectionResult>("select_vault", {
        path: picked,
      });
      setOpen(false);
      onVaultChange?.(result);
    } catch (error) {
      setFolderError({ error, fallback: "vault.openError" });
    } finally {
      setSwitchingFolder(false);
    }
  }

  return (
    <div ref={containerRef} className="sidebar-settings">
      <div
        id="sidebar-settings-popover"
        role="region"
        aria-label={t("settings.title")}
        aria-hidden={!open}
        data-open={open ? "true" : "false"}
        className="settings-popover"
      >
        <div className="settings-popover-header">
          <span>{t("settings.title")}</span>
        </div>
        <div className="settings-group">
          <span id="sidebar-settings-language" className="settings-group-label">
            {t("settings.language")}
          </span>
          <div className="settings-options" role="radiogroup" aria-labelledby="sidebar-settings-language">
            {supportedLocales.map((code) => {
              const active = locale === code;
              return (
                <button
                  key={code}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  tabIndex={open ? 0 : -1}
                  className="settings-option"
                  onClick={() => setLocale(code)}
                >
                  <span>{localeLabels[code]}</span>
                  {active && (
                    <svg
                      className="settings-option-check"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M5 12.5l4.2 4.2L19 7.5" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div className="settings-group">
          <span id="sidebar-settings-folder" className="settings-group-label">
            {t("settings.folder")}
          </span>
          {vaultPath && (
            <p className="settings-folder-path" title={vaultPath}>
              {t("vault.currentFolder", { path: vaultPath })}
            </p>
          )}
          <button
            type="button"
            tabIndex={open ? 0 : -1}
            className="settings-option settings-folder-action"
            disabled={switchingFolder}
            onClick={handleChangeFolder}
          >
            <span>{switchingFolder ? t("vault.changing") : t("vault.changeFolder")}</span>
          </button>
          {folderError && (
            <p role="alert" className="field-error">
              {tError(folderError.error, folderError.fallback)}
            </p>
          )}
        </div>
      </div>
      <button
        ref={triggerRef}
        type="button"
        className="glass-option sidebar-settings-trigger"
        aria-expanded={open}
        aria-controls="sidebar-settings-popover"
        onClick={() => {
          setFolderError(null);
          setOpen((current) => !current);
        }}
      >
        <svg
          className="sidebar-icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
        <span>{t("settings.title")}</span>
        <svg
          className="sidebar-settings-chevron"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M18 15l-6-6-6 6" />
        </svg>
      </button>
    </div>
  );
}

export default SidebarSettings;
