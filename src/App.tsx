import { useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./auth";
import AuthPage from "./pages/AuthPage";
import Home from "./pages/Home";
import Studio from "./pages/Studio";
import Gallery from "./pages/Gallery";
import Profile from "./pages/Profile";
import { ToastProvider, useTheme, type Theme, type View } from "./ui";
import type { Source } from "../shared/schema";

const VIEWS: View[] = ["home", "studio", "gallery", "profile"];
const NAV: [View, string, string][] = [["home", "Home", "⌂"], ["studio", "Studio", "✦"], ["gallery", "Gallery", "▦"], ["profile", "Profile", "☺"]];
const fromHash = (): View => { const h = location.hash.slice(1) as View; return VIEWS.includes(h) ? h : "home"; };

function Shell({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const { user, signOut } = useAuth();
  const [view, setView] = useState<View>(fromHash);
  const [mode, setMode] = useState<Source>("Demo");
  useEffect(() => { const h = () => setView(fromHash()); addEventListener("hashchange", h); return () => removeEventListener("hashchange", h); }, []);

  const go = (v: View, m?: Source) => { if (m) setMode(m); setView(v); location.hash = v; window.scrollTo({ top: 0 }); };

  return (
    <div className="shell">
      <header className="topbar">
        <button className="logo" onClick={() => go("home")}><span>▚</span> ascii forge</button>
        <nav className="tabs" aria-label="Main">
          {NAV.map(([v, label, g]) => <button key={v} className={view === v ? "on" : ""} aria-current={view === v ? "page" : undefined} onClick={() => go(v, v === "studio" ? "Demo" : undefined)}><i aria-hidden="true">{g}</i><span>{label}</span></button>)}
        </nav>
        <div className="me">
          <button className="icon-btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label="Toggle theme" title="Toggle theme">{theme === "dark" ? "☀" : "☾"}</button>
          <button className="avatar" onClick={() => go("profile")} aria-label="Profile" title={user?.name}>{user?.name[0]?.toUpperCase()}</button>
          <button className="btn sm hide-s" onClick={() => void signOut()}>Sign out</button>
        </div>
      </header>
      <main key={view + (view === "studio" ? mode : "")} className="page">
        {view === "home" && <Home user={user!} go={go} />}
        {view === "studio" && <Studio initial={mode} />}
        {view === "gallery" && <Gallery go={go} />}
        {view === "profile" && <Profile theme={theme} setTheme={setTheme} />}
      </main>
      <footer className="foot">ascii forge · made of text, with care</footer>
    </div>
  );
}

const resetFromHash = () => /^#reset=([0-9a-f]+)$/.exec(location.hash)?.[1];

function Gate({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const { user, loading } = useAuth();
  const [reset, setReset] = useState(resetFromHash);
  useEffect(() => { const h = () => setReset(resetFromHash()); addEventListener("hashchange", h); return () => removeEventListener("hashchange", h); }, []);
  const endReset = () => { history.replaceState(null, "", location.pathname); setReset(undefined); };
  if (loading) return <div className="splash"><pre>{"▚ ascii forge\nwarming up the glyphs…"}</pre></div>;
  return user && !reset ? <Shell theme={theme} setTheme={setTheme} /> : <AuthPage resetToken={reset} endReset={endReset} />;
}

export default function App() {
  const [theme, setTheme] = useTheme();
  return <ToastProvider><AuthProvider><Gate theme={theme} setTheme={setTheme} /></AuthProvider></ToastProvider>;
}
