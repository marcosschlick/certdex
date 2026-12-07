import { useEffect, useState } from "react";
import OllamaStatusBar from "./components/OllamaStatusBar";
import SetupLanguageBar from "./components/SetupLanguageBar";
import SidebarSettings from "./components/SidebarSettings";
import VaultSetup, { type VaultSelectionResult } from "./components/VaultSetup";
import { type TranslationKey } from "./i18n.ts";
import { useI18n } from "./i18nContext";
import Chat from "./pages/Chat";
import Documents from "./pages/Documents";
import Profile from "./pages/Profile";
import Resume from "./pages/Resume";
import "./App.css";

type PageId = "documents" | "resume" | "chat" | "profile";

type VaultStatusPayload = {
  vault_path: string | null;
  default_path: string;
  missing_vault_path: string | null;
  profile_complete: boolean;
};

const navItems: { id: PageId; labelKey: TranslationKey }[] = [
  { id: "documents", labelKey: "nav.documents" },
  { id: "resume", labelKey: "nav.resume" },
  { id: "chat", labelKey: "nav.chat" },
  { id: "profile", labelKey: "nav.profile" },
];

function NavIcon({ page }: { page: PageId }) {
  if (page === "documents") {
    return (
      <svg className="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      </svg>
    );
  }
  if (page === "resume") {
    return (
      <svg className="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5" />
        <path d="M9 13h6" />
        <path d="M9 17h4" />
      </svg>
    );
  }
  if (page === "chat") {
    return (
      <svg className="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M21 12a8.5 8.5 0 0 1-8.5 8.5 8.4 8.4 0 0 1-3.8-.9L3 21l1.4-5.7A8.4 8.4 0 0 1 3.5 12 8.5 8.5 0 1 1 21 12z" />
      </svg>
    );
  }
  return (
    <svg className="sidebar-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 19.5a7 7 0 0 1 14 0" />
    </svg>
  );
}

function App() {
  const { t } = useI18n();
  const [setup, setSetup] = useState<"loading" | "vault" | "profile" | "complete" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [vaultPath, setVaultPath] = useState<string | null>(null);
  const [defaultVaultPath, setDefaultVaultPath] = useState("");
  const [missingVaultPath, setMissingVaultPath] = useState<string | null>(null);
  const [vaultRevision, setVaultRevision] = useState(0);
  const [page, setPage] = useState<PageId>("documents");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoRevision, setPhotoRevision] = useState(0);

  useEffect(() => {
    let active = true;
    window.__TAURI__.core.invoke<VaultStatusPayload>("get_vault_status")
      .then((status) => {
        if (!active) return;
        setVaultPath(status.vault_path);
        setDefaultVaultPath(status.default_path);
        setMissingVaultPath(status.missing_vault_path);
        if (!status.vault_path) setSetup("vault");
        else if (!status.profile_complete) setSetup("profile");
        else setSetup("complete");
      })
      .catch(() => { if (active) setSetup("error"); });
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    if (setup !== "complete") {
      setPhotoUrl(null);
      return;
    }
    let active = true;
    let url: string | null = null;
    window.__TAURI__.core.invoke<{ data: number[]; mime_type: string } | null>("get_profile_photo")
      .then((photo) => {
        if (!active) return;
        if (photo) url = URL.createObjectURL(new Blob([new Uint8Array(photo.data)], { type: photo.mime_type }));
        setPhotoUrl(url);
      })
      .catch(() => { if (active) setPhotoUrl(null); });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [setup, photoRevision, vaultRevision]);

  function handleVaultSelected(result: VaultSelectionResult) {
    setVaultPath(result.vault_path);
    setMissingVaultPath(null);
    setVaultRevision((value) => value + 1);
    setPhotoRevision((value) => value + 1);
    setSetup(result.profile_complete ? "complete" : "profile");
  }

  if (setup !== "complete") {
    return (
      <main className="content">
        <div className="setup-shell">
          {(setup === "vault" || setup === "profile") && <SetupLanguageBar />}
          <OllamaStatusBar />
          {setup === "vault" ? (
            <VaultSetup
              defaultPath={vaultPath ?? defaultVaultPath}
              missingVaultPath={missingVaultPath}
              onSelect={handleVaultSelected}
            />
          ) : setup === "profile" ? (
            <>
              {vaultPath && (
                <div className="setup-vault-bar surface-panel">
                  <span>{t("vault.resolvedHint", { path: vaultPath })}</span>
                  <button type="button" className="open-pdf" onClick={() => setSetup("vault")}>
                    {t("vault.changeFolder")}
                  </button>
                </div>
              )}
              <Profile key={vaultRevision} setup onComplete={() => setSetup("complete")} />
            </>
          ) : setup === "error" ? (
            <div className="profile-actions">
              <p role="alert" className="surface-notice">{t("app.loadProfileError")}</p>
              <button type="button" className="liquid-glass-chip glass-cta" onClick={() => { setSetup("loading"); setAttempt((value) => value + 1); }}>
                {t("app.tryAgain")}
              </button>
            </div>
          ) : (
            <p role="status" className="surface-notice">{t("app.loadingProfile")}</p>
          )}
        </div>
      </main>
    );
  }

  return (
    <div className={page === "chat" ? "app app-chat" : "app"}>
      <aside className="sidebar liquid-glass">
        <div className="brand">
          <img src="/certdex-logo-lockup.svg" alt="Certdex" className="brand-lockup" />
        </div>
        <div className="sidebar-photo">
          {photoUrl ? <img src={photoUrl} alt={t("app.profileAlt")} /> : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" role="img" aria-label={t("app.noProfilePhoto")}>
              <circle cx="12" cy="8" r="3.25" />
              <path d="M5.5 19a6.5 6.5 0 0 1 13 0" />
            </svg>
          )}
        </div>
        <nav aria-label={t("app.mainNavigation")}>
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className="glass-option"
              aria-current={page === item.id ? "page" : undefined}
              onClick={() => setPage(item.id)}
            >
              <NavIcon page={item.id} />
              <span>{t(item.labelKey)}</span>
            </button>
          ))}
        </nav>
        <div className="sidebar-footer">
          <SidebarSettings vaultPath={vaultPath} onVaultChange={handleVaultSelected} />
        </div>
      </aside>
      <main className="content">
        <OllamaStatusBar />
        <div key={`${page}-${vaultRevision}`} className="page-stage">
          {page === "documents" ? (
            <Documents />
          ) : page === "resume" ? (
            <Resume />
          ) : page === "chat" ? (
            <Chat />
          ) : (
            <Profile photoUrl={photoUrl} onPhotoChange={() => setPhotoRevision((value) => value + 1)} />
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
