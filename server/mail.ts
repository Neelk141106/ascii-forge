const { RESEND_API_KEY: key, MAIL_FROM: from, VERCEL_PROJECT_PRODUCTION_URL: vercelHost } = process.env;
const hosted = !!(process.env.VERCEL || process.env.COOKIE_SECURE || process.env.NODE_ENV === "production");

/** Comes from configuration, never from the request's Host header, which the sender controls. */
const appUrl = (process.env.APP_URL || (vercelHost ? `https://${vercelHost}` : hosted ? "" : "http://localhost:5173")).replace(/\/+$/, "");

/** Local development always works, because the link is printed. A hosted site needs Resend and a public address. */
export const mailReady = !hosted || !!(key && from && appUrl);

/** The token goes after the #, so browsers never send it to a server or in a Referer header. */
export async function sendResetLink(to: string, token: string, minutes: number): Promise<void> {
  const link = `${appUrl}/#reset=${token}`;
  if (!key || !from) { console.log(`Password reset link for ${to} (email is not set up): ${link}`); return; }
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to, subject: "Reset your ASCII Forge password",
      text: `Someone asked to reset the password for your ASCII Forge account.\n\nChoose a new password here:\n${link}\n\nThe link works once, for ${minutes} minutes. If this wasn't you, ignore this email and your password stays the same.\n`,
    }),
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`Resend answered ${r.status}: ${await r.text()}`);
}
