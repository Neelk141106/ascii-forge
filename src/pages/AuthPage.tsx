import { useEffect, useState, type FormEvent } from "react";
import AsciiBackdrop from "../components/AsciiBackdrop";
import { api } from "../api";
import { useAuth } from "../auth";
import { BANNER } from "../lib/brand";
import { RESET_MINUTES } from "../../shared/schema";

const LINES = ["photos into poetry", "your webcam, in characters", "words as giant lettering", "doodles on a glyph grid", "living scenes made of text"];
const PERKS: [string, string][] = [
  ["◉", "Image, video & live camera to ASCII"],
  ["░", "Animated scenes: Starry Night, Aurora, Matrix, Fire"],
  ["✎", "A glyph drawing pad with fill, undo and symmetry"],
  ["♥", "A private gallery with PNG and text export"],
];

function strength(p: string): number {
  let s = 0;
  if (p.length >= 8) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p) || p.length >= 14) s++;
  return s;
}
const LABELS = ["Too short", "Weak", "Okay", "Good", "Strong"];

type Tab = "in" | "up" | "forgot" | "reset";
const COPY: Record<Tab, { title: string; sub: string; go: string }> = {
  in: { title: "Welcome back", sub: "Sign in to open your studio and gallery.", go: "Sign in →" },
  up: { title: "Join ASCII Forge", sub: "It takes ten seconds. No email verification, no spam.", go: "Create my account →" },
  forgot: { title: "Forgot your password?", sub: "Enter your email and we'll send you a link to choose a new one.", go: "Send reset link →" },
  reset: { title: "Choose a new password", sub: "This signs you out on every device.", go: "Save new password →" },
};

export default function AuthPage({ resetToken, endReset }: { resetToken?: string; endReset: () => void }) {
  const { signIn, signUp, resetPassword } = useAuth();
  const [tab, setTab] = useState<Tab>(resetToken ? "reset" : "in");
  const [f, setF] = useState({ name: "", email: "", password: "", confirm: "" });
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState(0);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value }));
  const sc = strength(f.password);

  useEffect(() => { const id = setInterval(() => setLine((n) => (n + 1) % LINES.length), 2600); return () => clearInterval(id); }, []);

  const switchTab = (t: Tab) => { setTab(t); setErr(""); setNote(""); if (resetToken) endReset(); };
  useEffect(() => { if (resetToken) { setTab("reset"); setErr(""); setNote(""); } }, [resetToken]);
  const newPw = tab === "up" || tab === "reset";
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setNote("");
    if (newPw && f.password !== f.confirm) { setErr("The two passwords don't match"); return; }
    setBusy(true);
    try {
      if (tab === "in") await signIn(f.email, f.password);
      else if (tab === "up") await signUp(f.name, f.email, f.password);
      else if (tab === "forgot") { await api.forgot(f.email); setNote(`If that email has an account, a reset link is on its way. It works for ${RESET_MINUTES} minutes.`); }
      else {
        await resetPassword(resetToken ?? "", f.password);
        setF((p) => ({ ...p, password: "", confirm: "" })); switchTab("in"); setNote("Password changed. Sign in with your new one.");
      }
    } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="auth">
      <AsciiBackdrop scene="Aurora" cell={11} />
      <div className="auth-shade" />
      <section className="auth-art">
        <pre className="banner" aria-label="ASCII Forge">{BANNER}</pre>
        <h2>Turn <span className="swap" key={line}>{LINES[line]}</span></h2>
        <p>The all-in-one studio for character art. Sign in to pick up where you left off, or create a free account to start forging.</p>
        <ul className="perks">{PERKS.map(([g, t]) => <li key={t}><b>{g}</b>{t}</li>)}</ul>
      </section>

      <section className="auth-card glass">
        {(tab === "in" || tab === "up") && <div className="seg" role="tablist">
          <button role="tab" aria-selected={tab === "in"} className={tab === "in" ? "on" : ""} onClick={() => switchTab("in")}>Sign in</button>
          <button role="tab" aria-selected={tab === "up"} className={tab === "up" ? "on" : ""} onClick={() => switchTab("up")}>Create account</button>
        </div>}
        <h1>{COPY[tab].title}</h1>
        <p className="sub">{COPY[tab].sub}</p>

        <form onSubmit={submit} noValidate>
          {tab === "up" && (
            <label className="field">Your name
              <input value={f.name} onChange={set("name")} autoComplete="name" placeholder="Ada Lovelace" maxLength={40} required />
            </label>
          )}
          {tab !== "reset" && <label className="field">Email
            <input type="email" value={f.email} onChange={set("email")} autoComplete="email" placeholder="you@example.com" required />
          </label>}
          {tab !== "forgot" && <label className="field">{tab === "reset" ? "New password" : "Password"}
            <span className="input-wrap">
              <input type={show ? "text" : "password"} value={f.password} onChange={set("password")} autoComplete={tab === "in" ? "current-password" : "new-password"} placeholder={tab === "in" ? "Your password" : "At least 8 characters"} required />
              <button type="button" className="reveal" onClick={() => setShow((s) => !s)}>{show ? "Hide" : "Show"}</button>
            </span>
          </label>}
          {tab === "in" && <button type="button" className="forgot" onClick={() => switchTab("forgot")}>Forgot password?</button>}
          {newPw && (
            <>
              <div className="meter" aria-live="polite">
                <div className="bars">{[1, 2, 3, 4].map((n) => <i key={n} className={sc >= n ? `on s${sc}` : ""} />)}</div>
                <span>{f.password ? LABELS[sc] : "Pick something memorable"}</span>
              </div>
              <label className="field">Confirm password
                <input type={show ? "text" : "password"} value={f.confirm} onChange={set("confirm")} autoComplete="new-password" placeholder="Type it once more" required />
              </label>
            </>
          )}
          {err && <p className="form-err" role="alert">{err}</p>}
          {note && <p className="form-ok" role="status">{note}</p>}
          <button className="btn pri big" disabled={busy}>{busy ? "One moment…" : COPY[tab].go}</button>
        </form>

        <p className="switch">
          {tab === "reset" ? "Link not working? " : tab === "in" ? "New here? " : tab === "up" ? "Already have an account? " : "Remembered it? "}
          <button type="button" onClick={() => switchTab(tab === "reset" ? "forgot" : tab === "in" ? "up" : "in")}>{tab === "reset" ? "Get a new one" : tab === "in" ? "Create an account" : "Sign in"}</button>
        </p>
        <p className="fine">Passwords are salted and hashed on your server. Your art never leaves your account.</p>
      </section>
    </div>
  );
}
