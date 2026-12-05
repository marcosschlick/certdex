import { useEffect, useState } from "react";
import SidebarSettings from "./components/SidebarSettings";
import { type TranslationKey } from "./i18n.ts";
import { useI18n } from "./i18nContext";
import Chat from "./pages/Chat";
import Documents from "./pages/Documents";
import Profile from "./pages/Profile";
import Resume from "./pages/Resume";
import { isProfileComplete } from "./profile";
import "./App.css";

type PageId = "documents" | "resume" | "chat" | "profile";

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
  const [setup, setSetup] = useState<"loading" | "required" | "complete" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState<PageId>("documents");
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoRevision, setPhotoRevision] = useState(0);

  useEffect(() => {
    let active = true;
    window.__TAURI__.core.invoke<Record<"name" | "email" | "phone" | "city" | "state" | "country", string>>("get_profile")
      .then((profile) => { if (active) setSetup(isProfileComplete(profile) ? "complete" : "required"); })
      .catch(() => { if (active) setSetup("error"); });
    return () => { active = false; };
  }, [attempt]);

  useEffect(() => {
    if (setup !== "complete") return;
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
  }, [setup, photoRevision]);

  if (setup !== "complete") {
    return (
      <main className="content">
        <div className="setup-shell">
          {setup === "required" ? <Profile setup onComplete={() => setSetup("complete")} /> :
            setup === "error" ? <div className="profile-actions"><p role="alert" className="surface-notice">{t("app.loadProfileError")}</p><button type="button" className="liquid-glass-chip glass-cta" onClick={() => { setSetup("loading"); setAttempt((value) => value + 1); }}>{t("app.tryAgain")}</button></div> :
            <p role="status" className="surface-notice">{t("app.loadingProfile")}</p>}
        </div>
      </main>
    );
  }

  return (
    <div className={page === "chat" ? "app app-chat" : "app"}>
      <aside className="sidebar liquid-glass">
        <div className="brand">
          <img src="/certdex-logo.svg" alt="" className="brand-logo" />
          <span>Certdex</span>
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
          <SidebarSettings />
        </div>
      </aside>
      <main className="content">
        <div key={page} className="page-stage">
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
