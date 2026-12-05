import { useEffect, useState } from "react";
import { useI18n } from "./i18nContext";
import Chat from "./pages/Chat";
import Documents from "./pages/Documents";
import Profile from "./pages/Profile";
import Resume from "./pages/Resume";
import { isProfileComplete } from "./profile";
import "./App.css";

function App() {
  const { t } = useI18n();
  const [setup, setSetup] = useState<"loading" | "required" | "complete" | "error">("loading");
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState<"documents" | "resume" | "chat" | "profile">("documents");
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
          <button
            type="button"
            className="glass-option"
            aria-current={page === "documents" ? "page" : undefined}
            onClick={() => setPage("documents")}
          >
            {t("nav.documents")}
          </button>
          <button
            type="button"
            className="glass-option"
            aria-current={page === "resume" ? "page" : undefined}
            onClick={() => setPage("resume")}
          >
            {t("nav.resume")}
          </button>
          <button
            type="button"
            className="glass-option"
            aria-current={page === "chat" ? "page" : undefined}
            onClick={() => setPage("chat")}
          >
            {t("nav.chat")}
          </button>
          <button
            type="button"
            className="glass-option"
            aria-current={page === "profile" ? "page" : undefined}
            onClick={() => setPage("profile")}
          >
            {t("nav.profile")}
          </button>
        </nav>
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
            <Profile onPhotoChange={() => setPhotoRevision((value) => value + 1)} />
          )}
        </div>
      </main>
    </div>
  );
}

export default App;
