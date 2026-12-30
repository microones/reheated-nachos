// Email: the messages the app sends (confirm the address, reset the password) and everything that
// keeps them from being abused. Used by auth.ts (Better Auth calls the send functions) and server.ts
// (the checks before the auth endpoints that send email, and the admin panel).
//
// - Sending: through Gmail's SMTP with an app password, set from the admin panel (or SMTP_USER /
//   SMTP_PASS in .env). Without any (on a development machine), each message is printed in the server
//   log instead, so the links can be followed; in production without any, nothing is sent.
//   Every message uses the same model: the logo on top, the text and one button (and plain text).
// - Limits (all kept in the database, so restarting the server doesn't reset them):
//   per address, so many messages a day; per IP, so many requests that send email a day;
//   in all, so many a day (the numbers are in ajustos.ts; Gmail lets a normal account send about 500): over 80 %, an alert to
//   the sender address and the log, once a day.
// - Bots: the forms have a hidden field ("web") only bots fill in. An IP that fills it, or that keeps
//   asking far beyond the limits, is banned for BAN_HOURS: every auth request from it is refused.
// - Throwaway addresses (mailinator and the like) can't sign up.
// - Nothing tells whether an address has an account: signing up with an existing address and asking
//   to reset the password of an unknown one answer the same as the rest.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import { limit } from "./ajustos";
import { db } from "./auth";
import { senseCorreus } from "./registre";

// (how many emails a day, in all, to an address and per IP: ajustos.ts, changed from the admin panel)
const BAN_HOURS = 24;
// requests from one IP in an hour (any of the ones that send email) that only a bot makes
const BOT_PER_HOUR = 30;
const DAY = 86_400_000;

const firstRun = !db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'mail_log'").get();
db.exec(`
  CREATE TABLE IF NOT EXISTS mail_log (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    at      INTEGER NOT NULL,
    kind    TEXT    NOT NULL,          -- verificacio | canvi | avis-canvi | contrasenya | ja-existeix | alerta | prova
    toEmail TEXT    NOT NULL,
    ip      TEXT    NOT NULL DEFAULT '',
    sent    INTEGER NOT NULL           -- 1 = sent (or printed, in development); 0 = held back by a limit
  );
  CREATE INDEX IF NOT EXISTS mail_log_at ON mail_log (at);
  CREATE INDEX IF NOT EXISTS mail_log_to ON mail_log (toEmail, at);
  -- every request to an auth endpoint that sends email, and the ones refused (to spot bots)
  CREATE TABLE IF NOT EXISTS auth_attempt (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    at      INTEGER NOT NULL,
    ip      TEXT    NOT NULL,
    action  TEXT    NOT NULL,          -- registre | recupera | reenvia | canvi
    outcome TEXT    NOT NULL           -- ok | limit | parany | ban | temporal
  );
  CREATE INDEX IF NOT EXISTS auth_attempt_ip ON auth_attempt (ip, at);
  CREATE TABLE IF NOT EXISTS ip_ban (
    ip     TEXT    PRIMARY KEY,
    until  INTEGER NOT NULL,
    reason TEXT    NOT NULL,
    at     INTEGER NOT NULL
  );
  -- every change of a user's address (a trigger fills it, whoever changes it): to tell the old address,
  -- and to move the friend requests sent to it
  CREATE TABLE IF NOT EXISTS email_change (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    userId   TEXT    NOT NULL,
    oldEmail TEXT    NOT NULL,
    newEmail TEXT    NOT NULL,
    at       INTEGER NOT NULL,
    notified INTEGER NOT NULL DEFAULT 0
  );
  CREATE TRIGGER IF NOT EXISTS user_email_changed AFTER UPDATE OF email ON user
  WHEN lower(old.email) <> lower(new.email) BEGIN
    INSERT INTO email_change (userId, oldEmail, newEmail, at) VALUES (new.id, lower(old.email), lower(new.email), CAST(unixepoch('subsec') * 1000 AS INTEGER));
    UPDATE OR IGNORE friend_request SET toEmail = lower(new.email) WHERE toEmail = lower(old.email);
  END;
  -- who opened the app each day (one row per user and day): the admin panel counts them
  CREATE TABLE IF NOT EXISTS activity (
    userId TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    day    TEXT NOT NULL,              -- YYYY-MM-DD (UTC)
    PRIMARY KEY (userId, day)
  );
`);
// the accounts made before signing up existed were created by an admin: their addresses count as
// confirmed (otherwise, now that the address must be confirmed, they couldn't sign in)
if (firstRun) db.exec("UPDATE user SET emailVerified = 1 WHERE emailVerified = 0");

// failed = why the mail server didn't take it (NULL if it did)
if (!db.query<{ name: string }, []>("PRAGMA table_info(mail_log)").all().some((c) => c.name === "failed")) db.exec("ALTER TABLE mail_log ADD COLUMN failed TEXT");

const q = {
  log: db.query<{ id: number }, [number, string, string, string, number]>("INSERT INTO mail_log (at, kind, toEmail, ip, sent) VALUES (?, ?, ?, ?, ?) RETURNING id"),
  failed: db.query<null, [string, number]>("UPDATE mail_log SET failed = ? WHERE id = ?"),
  latest: db.query<{ at: number; kind: string; toEmail: string; sent: number; failed: string | null }, []>("SELECT at, kind, toEmail, sent, failed FROM mail_log ORDER BY id DESC LIMIT 40"),
  sentSince: db.query<{ n: number }, [number]>("SELECT COUNT(*) AS n FROM mail_log WHERE sent = 1 AND at >= ?"),
  toAddressSince: db.query<{ n: number }, [string, number]>("SELECT COUNT(*) AS n FROM mail_log WHERE sent = 1 AND toEmail = ? AND at >= ?"),
  alertSince: db.query<{ n: number }, [number]>("SELECT COUNT(*) AS n FROM mail_log WHERE kind = 'alerta' AND at >= ?"),
  attempt: db.query<null, [number, string, string, string]>("INSERT INTO auth_attempt (at, ip, action, outcome) VALUES (?, ?, ?, ?)"),
  fromIpSince: db.query<{ n: number }, [string, number]>("SELECT COUNT(*) AS n FROM auth_attempt WHERE ip = ? AND at >= ?"),
  okFromIpSince: db.query<{ n: number }, [string, number]>("SELECT COUNT(*) AS n FROM auth_attempt WHERE ip = ? AND at >= ? AND outcome = 'ok'"),
  ban: db.query<null, [string, number, string, number]>(
    "INSERT INTO ip_ban (ip, until, reason, at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (ip) DO UPDATE SET until = ?2, reason = ?3, at = ?4"),
  banned: db.query<{ until: number }, [string, number]>("SELECT until FROM ip_ban WHERE ip = ? AND until > ?"),
  unban: db.query<null, [string]>("DELETE FROM ip_ban WHERE ip = ?"),
  seen: db.query<null, [string, string]>("INSERT OR IGNORE INTO activity (userId, day) VALUES (?, ?)"),
};

// ---- sending ----
// The sender (a Gmail address and its app password) is set from the admin panel and kept in
// mail_config, the password encrypted with the server's secret (AES-256-GCM): the panel never shows
// it again. SMTP_USER / SMTP_PASS in .env are used while the panel has none.
db.exec(`CREATE TABLE IF NOT EXISTS mail_config (
  id        INTEGER PRIMARY KEY CHECK (id = 1),
  smtpUser  TEXT    NOT NULL,
  smtpPass  TEXT    NOT NULL,          -- iv.tag.ciphertext (base64)
  updatedAt INTEGER NOT NULL
)`);
const secretKey = () => createHash("sha256").update("correu:" + (process.env.BETTER_AUTH_SECRET ?? "")).digest();
function encrypt(text: string) {
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", secretKey(), iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}
function decrypt(stored: string): string | null {
  try {
    const [iv, tag, data] = stored.split(".").map((x) => Buffer.from(x, "base64"));
    const d = createDecipheriv("aes-256-gcm", secretKey(), iv!);
    d.setAuthTag(tag!);
    return Buffer.concat([d.update(data!), d.final()]).toString("utf8");
  } catch { return null; }   // the secret changed: it has to be entered again
}
const qc = {
  get: db.query<{ smtpUser: string; smtpPass: string; updatedAt: number }, []>("SELECT smtpUser, smtpPass, updatedAt FROM mail_config WHERE id = 1"),
  set: db.query<null, [string, string, number]>(
    "INSERT INTO mail_config (id, smtpUser, smtpPass, updatedAt) VALUES (1, ?1, ?2, ?3) ON CONFLICT (id) DO UPDATE SET smtpUser = ?1, smtpPass = ?2, updatedAt = ?3"),
  clear: db.query<null, []>("DELETE FROM mail_config"),
};
type Sender = { user: string; pass: string; from: "panell" | "env" };
function sender(): Sender | null {
  const c = qc.get.get();
  const pass = c && decrypt(c.smtpPass);
  if (c && pass) return { user: c.smtpUser, pass, from: "panell" };
  if (process.env.SMTP_USER && process.env.SMTP_PASS) return { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS, from: "env" };
  return null;
}
const transportFor = (s: { user: string; pass: string }) =>
  nodemailer.createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: s.user, pass: s.pass } });
let smtp: { key: string; t: ReturnType<typeof transportFor> } | null = null;
function transport() {
  const s = sender();
  if (!s) return null;
  const key = s.user + "\n" + s.pass;
  if (smtp?.key !== key) smtp = { key, t: transportFor(s) };
  return { t: smtp.t, user: s.user };
}
const production = process.env.NODE_ENV === "production" || /^https:/.test(process.env.BETTER_AUTH_URL ?? "");
if (!sender()) console.warn(production ? "correu: no hi ha cap remitent (panell d'admin o .env): no s'enviarà cap correu" : "correu: sense SMTP, els correus surten al registre del servidor");

// the admin panel: which address sends (never the password), set it (checked with Gmail first), remove it
export function mailConfig() {
  const s = sender(), c = qc.get.get();
  return { user: s?.user ?? "", configured: !!s, from: s?.from ?? null, updatedAt: s?.from === "panell" ? c!.updatedAt : null, broken: !!c && !s };
}
export async function setMailConfig(user: string, pass: string) {
  user = user.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user) || user.length > 200) throw new Error("El correu no és vàlid.");
  // an empty password keeps the one there is (to change only the address... of the same account)
  pass = pass.replace(/\s+/g, "") || (sender()?.from === "panell" ? sender()!.pass : "");
  if (!pass || pass.length > 100) throw new Error("Falta la contrasenya d'aplicació.");
  try { await transportFor({ user, pass }).verify(); }
  catch { throw new Error("Gmail no accepta aquest correu i contrasenya d'aplicació."); }
  qc.set.run(user, encrypt(pass), Date.now());
}
export const clearMailConfig = () => { qc.clear.run(); };

// the IP the request comes from (server.ts leaves only nginx's value in X-Forwarded-For)
export const ipOf = (req?: Request | null) => req?.headers.get("x-forwarded-for")?.split(",").pop()?.trim() || "local";

// ---- the model email: the logo on top, the text, one button; and the same as plain text ----
const LOGO = new URL("./logos/correu-logo.png", import.meta.url).pathname;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
type Message = { subject: string; hello: string; lines: string[]; button?: { text: string; url: string }; after?: string[] };
export function render(m: Message) {
  const p = (t: string) => `<p style="margin:0 0 16px">${esc(t)}</p>`;
  const html = `<!DOCTYPE html><html lang="ca"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(m.subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#ffffff"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;border:1px solid #000000">
<tr><td align="center" style="padding:24px 24px 8px"><img src="cid:logo" width="300" height="84" alt="reheated nachos" style="display:block;border:0;width:300px;max-width:100%;height:auto"></td></tr>
<tr><td style="padding:16px 28px 8px;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.5;color:#000000">
${p(m.hello)}${m.lines.map(p).join("")}
${m.button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 20px"><tr><td style="border:1px solid #000000;background:#f0302a"><a href="${esc(m.button.url)}" style="display:inline-block;padding:10px 20px;font-family:Georgia,'Times New Roman',serif;font-size:16px;color:#ffffff;text-decoration:none">${esc(m.button.text)}</a></td></tr></table>
<p style="margin:0 0 16px;font-size:13px;color:#888888">Si el botó no funciona, copia aquest enllaç al navegador:<br><a href="${esc(m.button.url)}" style="color:#888888;word-break:break-all">${esc(m.button.url)}</a></p>` : ""}
${(m.after ?? []).map((t) => `<p style="margin:0 0 16px;font-size:13px;color:#888888">${esc(t)}</p>`).join("")}
</td></tr></table>
</td></tr></table></body></html>`;
  const text = [m.hello, "", ...m.lines.flatMap((l) => [l, ""]), ...(m.button ? [m.button.url, ""] : []), ...(m.after ?? []).flatMap((l) => [l, ""])].join("\n").trim();
  return { subject: m.subject, html, text };
}

type Kind = "verificacio" | "canvi" | "avis-canvi" | "contrasenya" | "ja-existeix" | "alerta" | "prova";
async function send(kind: Kind, to: string, m: Message, req?: Request | null) {
  const now = Date.now(), ip = ipOf(req);
  to = to.toLowerCase();
  // the limits: held back without telling anybody (the answer must be the same)
  const today = q.sentSince.get(now - DAY)!.n;
  // (the notice of a changed address only follows a confirmed change: nobody can make it repeat, and it must arrive)
  const perAddress = kind !== "avis-canvi" && q.toAddressSince.get(to, now - DAY)!.n >= limit("correusAdreca");
  if (kind !== "alerta" && kind !== "prova" && (today >= limit("correusDia") || perAddress)) {
    q.log.get(now, kind, to, ip, 0);
    console.warn(`correu: no s'envia (${kind}) a ${to}: límit`);
    return;
  }
  const { id } = q.log.get(now, kind, to, ip, 1)!;
  if (kind !== "alerta" && today + 1 >= limit("correusDia") * 0.8 && !q.alertSince.get(now - DAY)!.n) alert(today + 1);
  const { subject, html, text } = render(m), tr = transport();
  if (!tr) {
    if (!production) console.log(`\n---- correu (${kind}) a ${to} ----\n${subject}\n\n${text}\n----\n`);
    if (production) q.failed.run("no hi ha cap remitent", id);
    if (kind === "prova") throw new Error("No hi ha cap remitent configurat.");
    return;
  }
  try {
    await tr.t.sendMail({ from: { name: "reheated nachos", address: tr.user }, to, subject, text, html,
      attachments: [{ filename: "reheated-nachos.png", path: LOGO, cid: "logo" }] });
  } catch (e) {
    q.failed.run(senseCorreus((e as Error).message).slice(0, 200), id);
    console.error(`correu: no s'ha pogut enviar (${kind}) a ${to}:`, (e as Error).message);
    if (kind === "prova") throw new Error("Gmail no l'ha volgut enviar: " + (e as Error).message);
  }
}
function alert(n: number) {
  console.error(`correu: avui ja s'han enviat ${n} correus (el límit és ${limit("correusDia")})`);
  const s = sender();
  if (s) send("alerta", s.user, { subject: "reheated nachos: molts correus avui", hello: "Hola:",
    lines: [`En les últimes 24 hores s'han enviat ${n} correus. A partir de ${limit("correusDia")} ja no se n'enviarà cap més fins l'endemà.`, "Mira el panell d'admin."] }).catch(() => {});
}

// the messages
export const verification = (name: string, url: string): Message => ({
  subject: "Confirma el teu correu | reheated nachos", hello: `Hola, ${name}:`,
  lines: ["Per acabar de crear el compte de reheated nachos, confirma el correu:"],
  button: { text: "confirma el correu", url },
  after: ["L'enllaç caduca d'aquí a 24 hores i només es pot fer servir un cop. Si no has estat tu, no cal que facis res: sense confirmar-lo, el compte no es pot fer servir."],
});
export const sendVerification = (email: string, name: string, url: string, req?: Request | null) => send("verificacio", email, verification(name, url), req);
export const passwordReset = (name: string, url: string): Message => ({
  subject: "Canvia la contrasenya | reheated nachos", hello: `Hola, ${name}:`,
  lines: ["Has demanat canviar la contrasenya de reheated nachos. Tria'n una de nova:"],
  button: { text: "tria una contrasenya nova", url },
  after: ["L'enllaç caduca d'aquí a una hora i només es pot fer servir un cop. Si no has estat tu, no cal que facis res: la contrasenya no canvia."],
});
export const sendPasswordReset = (email: string, name: string, url: string, req?: Request | null) => send("contrasenya", email, passwordReset(name, url), req);
export const sendAlreadyRegistered = (email: string, name: string, base: string, req?: Request | null) =>
  send("ja-existeix", email, {
    subject: "Ja tens un compte | reheated nachos", hello: `Hola, ${name}:`,
    lines: ["Algú (potser tu) ha intentat crear un compte de reheated nachos amb aquest correu, però ja en tens un.",
      "Si no recordes la contrasenya, la pots canviar des de la pàgina d'entrada (\"has oblidat la contrasenya?\")."],
    button: { text: "obre reheated nachos", url: base },
    after: ["Si no has estat tu, no cal que facis res."],
  }, req);
export const sendEmailChange = (email: string, name: string, url: string, req?: Request | null) =>
  send("canvi", email, {
    subject: "Confirma el correu nou | reheated nachos", hello: `Hola, ${name}:`,
    lines: ["Per fer servir aquest correu al teu compte de reheated nachos, confirma'l:"],
    button: { text: "confirma el correu nou", url },
    after: ["L'enllaç caduca d'aquí a 24 hores. Fins que no el confirmis, el compte continua amb el correu d'abans. Si no has estat tu, no cal que facis res."],
  }, req);
// the address just changed (the newest change of this user, of the last minutes): tell the old one
export async function noticeEmailChanged(userId: string, name: string) {
  const c = db.query<{ id: number; oldEmail: string; newEmail: string }, [string, number]>(
    "SELECT id, oldEmail, newEmail FROM email_change WHERE userId = ? AND at > ? AND notified = 0 ORDER BY id DESC LIMIT 1").get(userId, Date.now() - 600_000);
  if (!c) return;
  db.query("UPDATE email_change SET notified = 1 WHERE id = ?").run(c.id);
  await send("avis-canvi", c.oldEmail, {
    subject: "El correu del teu compte ha canviat | reheated nachos", hello: `Hola, ${name}:`,
    lines: [`El correu del teu compte de reheated nachos ara és ${c.newEmail}. Aquesta adreça ja no hi està lligada.`],
    after: ["Si no has estat tu, respon aquest correu."],
  });
}
// the admin panel: the model (what a confirmation looks like), to see it or send it to oneself
export const modelMessage = (name: string, base: string) => verification(name, base);
export const sendTest = (to: string, name: string, base: string) => send("prova", to, modelMessage(name, base));
// the logo, for the preview in the panel (in the emails it goes attached)
export const logoFile = () => Bun.file(LOGO);

// ---- before the auth endpoints that send email (server.ts) ----
// (signing in to an unconfirmed account also sends the link again: only the per-address limit applies)
export type Action = "registre" | "recupera" | "reenvia" | "canvi";
export const isBanned = (ip: string) => !!q.banned.get(ip, Date.now());
function banIp(ip: string, reason: string) {
  q.ban.run(ip, Date.now() + BAN_HOURS * 3_600_000, reason, Date.now());
  console.warn(`correu: IP ${ip} bloquejada ${BAN_HOURS} h (${reason})`);
}
export const unbanIp = (ip: string) => q.unban.run(ip);
// from the admin panel: an IP (v4 or v6) for some hours (0 = a year)
export function banIpByHand(ip: string, hours: number) {
  ip = ip.trim();
  if (!/^[0-9a-fA-F.:]{2,45}$/.test(ip) || !(ip.includes(".") || ip.includes(":"))) throw new Error("La IP no és vàlida.");
  if (!Number.isInteger(hours) || hours < 0 || hours > 8760) throw new Error("Les hores no són vàlides.");
  q.ban.run(ip, Date.now() + (hours || 8760) * 3_600_000, "a mà", Date.now());
}
// null = go ahead; otherwise, the outcome to note (the caller answers as if it had worked, except for
// "temporal", where the person must use another address, and "ban")
export function check(ip: string, action: Action, trap: boolean, email?: string): null | "limit" | "parany" | "ban" | "temporal" {
  const now = Date.now();
  const note = (outcome: string) => q.attempt.run(now, ip, action, outcome);
  if (isBanned(ip)) { note("ban"); return "ban"; }
  if (trap) { note("parany"); banIp(ip, "ha omplert el camp amagat"); return "parany"; }
  if (q.fromIpSince.get(ip, now - 3_600_000)!.n >= BOT_PER_HOUR) { note("limit"); banIp(ip, `més de ${BOT_PER_HOUR} intents en una hora`); return "ban"; }
  if (q.okFromIpSince.get(ip, now - DAY)!.n >= limit("correusIp")) { note("limit"); return "limit"; }
  if ((action === "registre" || action === "canvi") && email && isThrowaway(email)) { note("temporal"); return "temporal"; }
  note("ok");
  return null;
}

// throwaway address services (the most common ones; a full list would be thousands)
const THROWAWAY = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "guerrillamailblock.com", "sharklasers.com", "grr.la",
  "10minutemail.com", "10minutemail.net", "tempmail.com", "temp-mail.org", "temp-mail.io", "tempmail.net", "tempmailo.com", "tempail.com",
  "yopmail.com", "yopmail.net", "yopmail.fr", "trashmail.com", "trashmail.de", "getnada.com", "nada.email", "dispostable.com",
  "maildrop.cc", "throwawaymail.com", "fakeinbox.com", "mintemail.com", "mohmal.com", "emailondeck.com", "tempr.email", "discard.email",
  "mailnesia.com", "spamgourmet.com", "burnermail.io", "mailcatch.com", "moakt.com", "mytemp.email", "spambox.us", "tmail.ws",
  "emailfake.com", "fakemail.net", "mail.tm", "mail.gw", "inboxkitten.com", "minuteinbox.com", "dropmail.me", "1secmail.com",
  "1secmail.org", "1secmail.net", "harakirimail.com", "mailpoof.com", "33mail.com", "spam4.me", "trbvm.com", "cuvox.de", "armyspy.com",
  "dayrep.com", "einrot.com", "fleckens.hu", "gustr.com", "jourrapide.com", "rhyta.com", "superrito.com", "teleworm.us",
]);
export const isThrowaway = (email: string) => THROWAWAY.has(email.split("@").pop()!.toLowerCase());

// someone opened the app today (server.ts calls it when the app asks for its data)
export const markSeen = (userId: string) => q.seen.run(userId, new Date().toISOString().slice(0, 10));

// the admin panel: the latest emails (never what they say, and the address half hidden)
const halfHidden = (a: string) => a.replace(/^(.)[^@]*@/, "$1***@");
export const latestMail = () => q.latest.all().map((m) => ({ at: m.at, kind: m.kind, to: halfHidden(m.toEmail), state: !m.sent ? "retingut" : m.failed ? "falla" : "enviat", why: m.failed }));

// ---- the admin panel: how the app is doing ----
export function overview(now = Date.now()) {
  const n = (sql: string, ...args: (string | number)[]) => db.query<{ n: number }, (string | number)[]>(sql).get(...args)!.n;
  const daysAgo = (d: number) => new Date(now - d * DAY).toISOString().slice(0, 10);
  // the last 90 days, one row each: who opened the app, new accounts, hours heated, emails, refused requests
  // (Better Auth keeps createdAt as ISO text; activity, days; the rest, ms. All in UTC)
  const des = daysAgo(89), desMs = Date.parse(des + "T00:00:00Z");
  const perDia = (sql: string, from: string | number) => new Map(db.query<{ day: string; n: number }, [string | number]>(sql).all(from).map((r) => [r.day, r.n]));
  const dia = (col: string) => `strftime('%Y-%m-%d', ${col} / 1000, 'unixepoch')`;
  const actius = perDia("SELECT day, COUNT(*) AS n FROM activity WHERE day >= ? GROUP BY day", des);
  const nous = perDia("SELECT substr(createdAt, 1, 10) AS day, COUNT(*) AS n FROM user WHERE createdAt >= ? AND email NOT LIKE '%@eliminat.invalid' GROUP BY day", des);
  const escalfat = perDia(`SELECT ${dia("startedAt")} AS day, SUM(endedAt - startedAt) AS n FROM timer WHERE endedAt IS NOT NULL AND startedAt >= ? GROUP BY day`, desMs);
  const correus = perDia(`SELECT ${dia("at")} AS day, COUNT(*) AS n FROM mail_log WHERE sent = 1 AND at >= ? GROUP BY day`, desMs);
  const rebutjats = perDia(`SELECT ${dia("at")} AS day, COUNT(*) AS n FROM auth_attempt WHERE outcome <> 'ok' AND at >= ? GROUP BY day`, desMs);
  const days = Array.from({ length: 90 }, (_, i) => {
    const day = daysAgo(89 - i), v = (m: Map<string, number>) => m.get(day) ?? 0;
    return { day, actius: v(actius), nous: v(nous), ms: v(escalfat), correus: v(correus), rebutjats: v(rebutjats) };
  });
  return {
    comptes: n("SELECT COUNT(*) AS n FROM user WHERE email NOT LIKE '%@eliminat.invalid'"),
    senseVerificar: n("SELECT COUNT(*) AS n FROM user WHERE emailVerified = 0 AND email NOT LIKE '%@eliminat.invalid'"),
    actius7: n("SELECT COUNT(DISTINCT userId) AS n FROM activity WHERE day >= ?", daysAgo(6)),
    actius30: n("SELECT COUNT(DISTINCT userId) AS n FROM activity WHERE day >= ?", daysAgo(29)),
    correus24h: q.sentSince.get(now - DAY)!.n,
    limitDiari: limit("correusDia"),
    smtp: !!sender(),
    perTipus: db.query<{ kind: string; n: number }, [number]>(
      "SELECT kind, COUNT(*) AS n FROM mail_log WHERE sent = 1 AND at >= ? GROUP BY kind ORDER BY n DESC").all(now - 30 * DAY),
    dies: days,
    bloquejades: db.query<{ ip: string; until: number; reason: string; at: number }, [number]>(
      "SELECT ip, until, reason, at FROM ip_ban WHERE until > ? ORDER BY at DESC").all(now),
    intents: db.query<{ at: number; ip: string; action: string; outcome: string }, [number]>(
      "SELECT at, ip, action, outcome FROM auth_attempt WHERE outcome <> 'ok' AND at >= ? ORDER BY at DESC LIMIT 20").all(now - 7 * DAY),
  };
}
