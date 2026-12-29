import express, { type NextFunction, type Request, type Response } from "express";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash, createHmac, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";
import path from "node:path";
import { CreationInput, CreationPatch, ForgotInput, ProfileInput, RESET_MINUTES, ResetInput, SignInInput, SignUpInput, type Creation, type User } from "../shared/schema.js";
import { DATA_DIR, db, type StoredUser } from "./db.js";
import { mailReady, sendResetLink } from "./mail.js";

const COOKIE = "af_session";
const WEEK = 7 * 24 * 3600;
const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

/** On Vercel the secret must come from the environment. Locally it is generated once and kept in data/. */
function loadSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  if (process.env.VERCEL) throw new Error("SESSION_SECRET is not set. Add it under Vercel > Settings > Environment Variables.");
  const f = path.join(DATA_DIR, "secret.txt");
  try { return readFileSync(f, "utf8").trim(); } catch {
    const created = randomBytes(32).toString("hex");
    mkdirSync(DATA_DIR, { recursive: true });
    writeFileSync(f, created);
    return created;
  }
}
const SECRET = loadSecret();

// ---- sessions: signed, expiring token in an HttpOnly cookie ----
const sig = (p: string) => createHmac("sha256", SECRET).update(p).digest("base64url");
/** Also covers the time of the last password reset, so a reset ends every older session. */
const sessionSig = (u: StoredUser, exp: string) => sig(`${u.id}.${exp}${u.pwChangedAt ? `.${u.pwChangedAt}` : ""}`);
const sign = (u: StoredUser) => { const exp = String(Math.floor(Date.now() / 1000) + WEEK); return `${u.id}.${exp}.${sessionSig(u, exp)}`; };
async function verify(token?: string): Promise<StoredUser | undefined> {
  if (!token) return undefined;
  const [uid, exp, s] = token.split(".");
  if (!uid || !exp || !s || !(Number(exp) > Date.now() / 1000)) return undefined;
  const u = await db.getUserById(uid);
  if (!u) return undefined;
  const good = Buffer.from(sessionSig(u, exp)), got = Buffer.from(s);
  return good.length === got.length && timingSafeEqual(good, got) ? u : undefined;
}
const readCookie = (q: Request) => q.headers.cookie?.split(";").map((s) => s.trim()).find((s) => s.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
const setSession = (r: Response, u: StoredUser) =>
  r.setHeader("Set-Cookie", `${COOKIE}=${sign(u)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${WEEK}${process.env.COOKIE_SECURE || process.env.VERCEL ? "; Secure" : ""}`);
const clearSession = (r: Response) => r.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);

const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
const hashPw = async (pw: string, salt: Buffer) => (await scrypt(pw, salt, 64)).toString("hex");
const pub = (u: StoredUser): User => ({ id: u.id, name: u.name, email: u.email, createdAt: u.createdAt });
const firstError = (e: { issues: { message: string }[] }) => e.issues[0]?.message ?? "Invalid input";

// Basic brute-force guard: a number of attempts per 5 minutes per key. Sign-in uses IP + email.
const attempts = new Map<string, { n: number; t: number }>();
function limited(key: string, max = 10): boolean {
  const now = Date.now(), a = attempts.get(key);
  if (!a || now - a.t > 300_000) { attempts.set(key, { n: 1, t: now }); return false; }
  return ++a.n > max;
}

export const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));

const requireUser = async (q: Request, r: Response, next: NextFunction) => {
  const u = await verify(readCookie(q));
  if (!u) { r.status(401).json({ error: "Please sign in" }); return; }
  r.locals.user = u;
  next();
};
const me = (r: Response) => r.locals.user as StoredUser;

app.get("/api/health", (_q, r) => { r.json({ ok: true }); });

// ---- auth ----
app.post("/api/auth/signup", async (q, r) => {
  const p = SignUpInput.safeParse(q.body);
  if (!p.success) { r.status(400).json({ error: firstError(p.error) }); return; }
  const salt = randomBytes(16);
  const hash = await hashPw(p.data.password, salt);
  const result: StoredUser = { id: randomUUID(), name: p.data.name, email: p.data.email, createdAt: new Date().toISOString(), salt: salt.toString("hex"), hash };
  if (!(await db.createUser(result))) { r.status(409).json({ error: "An account with this email already exists. Try signing in." }); return; }
  setSession(r, result);
  r.status(201).json(pub(result));
});

app.post("/api/auth/signin", async (q, r) => {
  const p = SignInInput.safeParse(q.body);
  if (!p.success) { r.status(400).json({ error: firstError(p.error) }); return; }
  if (limited(`${q.ip}|${p.data.email}`)) { r.status(429).json({ error: "Too many attempts. Wait a few minutes and try again." }); return; }
  const u = await db.getUserByEmail(p.data.email);
  const attempt = await hashPw(p.data.password, u ? Buffer.from(u.salt, "hex") : Buffer.alloc(16));
  const ok = u && timingSafeEqual(Buffer.from(attempt), Buffer.from(u.hash));
  if (!u || !ok) { r.status(401).json({ error: "Wrong email or password" }); return; }
  attempts.delete(`${q.ip}|${p.data.email}`);
  setSession(r, u);
  r.json(pub(u));
});

app.post("/api/auth/forgot", async (q, r) => {
  const p = ForgotInput.safeParse(q.body);
  if (!p.success) { r.status(400).json({ error: firstError(p.error) }); return; }
  if (!mailReady) { r.status(503).json({ error: "Password reset by email isn't set up on this site yet." }); return; }
  if (limited(`forgot|${q.ip}`) || limited(`forgot|${p.data.email}`, 3)) { r.status(429).json({ error: "Too many attempts. Wait a few minutes and try again." }); return; }
  // Same answer after the same wait, whether or not the account exists. A mail failure is only logged.
  const wait = sleep(1000);
  try {
    const u = await db.getUserByEmail(p.data.email);
    if (u) {
      const token = randomBytes(32).toString("hex");
      await db.addReset(hashToken(token), { userId: u.id, salt: u.salt }, RESET_MINUTES * 60);
      await sendResetLink(u.email, token, RESET_MINUTES);
    }
  } catch (e) { console.error("Could not send a password reset link", e); }
  await wait;
  r.status(204).end();
});

app.post("/api/auth/reset", async (q, r) => {
  const p = ResetInput.safeParse(q.body);
  if (!p.success) { r.status(400).json({ error: firstError(p.error) }); return; }
  const reset = await db.takeReset(hashToken(p.data.token));
  const u = reset && (await db.getUserById(reset.userId));
  if (!u || u.salt !== reset.salt) { r.status(400).json({ error: "This link has expired or was already used. Ask for a new one." }); return; }
  const salt = randomBytes(16);
  await db.setPassword(u.id, salt.toString("hex"), await hashPw(p.data.password, salt));
  attempts.delete(`${q.ip}|${u.email}`);
  clearSession(r);
  r.status(204).end();
});

app.post("/api/auth/signout", (_q, r) => { clearSession(r); r.status(204).end(); });

app.get("/api/auth/me", requireUser, (_q, r) => { r.json(pub(me(r))); });

app.patch("/api/auth/me", requireUser, async (q, r) => {
  const p = ProfileInput.safeParse(q.body);
  if (!p.success) { r.status(400).json({ error: firstError(p.error) }); return; }
  const updated = await db.renameUser(me(r).id, p.data.name);
  r.json(updated ? pub(updated) : pub(me(r)));
});

app.delete("/api/auth/me", requireUser, async (_q, r) => {
  await db.deleteUser(me(r).id);
  clearSession(r);
  r.status(204).end();
});

// ---- creations (always scoped to the signed-in user) ----
app.get("/api/creations", requireUser, async (_q, r) => {
  const mine = await db.listCreations(me(r).id);
  r.json(mine.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
});

app.post("/api/creations", requireUser, async (q, r) => {
  const p = CreationInput.safeParse(q.body);
  if (!p.success) { r.status(400).json({ error: firstError(p.error) }); return; }
  const created: Creation = { ...p.data, id: randomUUID(), userId: me(r).id, favorite: false, createdAt: new Date().toISOString() };
  await db.addCreation(created);
  r.status(201).json(created);
});

app.patch("/api/creations/:id", requireUser, async (q, r) => {
  const p = CreationPatch.safeParse(q.body);
  if (!p.success) { r.status(400).json({ error: firstError(p.error) }); return; }
  const item = await db.patchCreation(me(r).id, String(q.params.id), p.data);
  if (item) r.json(item); else r.status(404).json({ error: "Not found" });
});

app.delete("/api/creations/:id", requireUser, async (q, r) => {
  const removed = await db.deleteCreation(me(r).id, String(q.params.id));
  if (removed) r.status(204).end(); else r.status(404).json({ error: "Not found" });
});

app.use("/api", (_q, r) => { r.status(404).json({ error: "Not found" }); });

app.use((err: Error, _q: Request, r: Response, _n: NextFunction) => {
  console.error(err);
  r.status(500).json({ error: "Something went wrong on the server" });
});
