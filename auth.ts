import { Database } from "bun:sqlite";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { getMigrations } from "better-auth/db/migration";
import { username } from "better-auth/plugins/username";

// shared by the web server (server.ts) and the command-line scripts (crea-usuari.ts)
export const PORT = Number(process.env.PORT ?? 3002);
// the app lives under this prefix (nginx proxies /app/ here unchanged)
export const BASE = (process.env.BASE_PATH ?? "/app").replace(/\/$/, "");
export const db = new Database(process.env.DB_PATH ?? new URL("./reheated-nachos.db", import.meta.url).pathname, { create: true });
// (busy_timeout: si un altre procés hi escriu, com crea-usuari.ts, s'espera en lloc de fallar)
db.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");

// public demo account: /app/demo signs visitors in as this user without any password.
// It is protected in server.ts: its password, email and name can't be changed and it can't be deleted.
export const DEMO_EMAIL = "demo@microones.cat";
// (accounts deleted before December 2026 kept their dishes under an address of this domain: see deleteAccount in server.ts)
export const DELETED_EMAIL_DOMAIN = "eliminat.invalid";

// auth.api.demoSignIn: creates a session for the demo user and sets the signed session cookie,
// the same way signing in does. SERVER_ONLY: it is not reachable over HTTP, only from server.ts
const demo = {
  id: "demo",
  endpoints: {
    demoSignIn: createAuthEndpoint("/demo-sign-in", { method: "POST", metadata: { SERVER_ONLY: true } }, async (ctx) => {
      const found = await ctx.context.internalAdapter.findUserByEmail(DEMO_EMAIL);
      if (!found) throw new APIError("NOT_FOUND", { message: "No hi ha cap compte demo" });
      let user = found.user;
      // nobody could ever change it, so never ask for it
      if ((user as { mustChangePassword?: boolean }).mustChangePassword) {
        user = await ctx.context.internalAdapter.updateUser(user.id, { mustChangePassword: false });
      }
      const session = await ctx.context.internalAdapter.createSession(user.id);
      await setSessionCookie(ctx, { session, user });
      return ctx.json({ ok: true });
    }),
  },
} satisfies BetterAuthPlugin;

// usernames ("nom d'usuari"): unique, always lowercase. It's chosen when signing up; whoever has none (the accounts from
// before, or made by an admin) picks it the next time they open the app
export const USERNAME = /^[a-z0-9._]{3,20}$/;
export const cleanUsername = (v: unknown) => (typeof v === "string" ? v.trim().replace(/^@/, "").toLowerCase() : "");

// the answer doesn't wait for the mail server: how long it takes would tell whether a message was sent (and so, whether
// there is an account). It's already noted in mail_log, where it says if it failed
const sense = (sent: Promise<void>) => { sent.catch((e) => console.error("correu:", (e as Error).message)); };

export const auth = betterAuth({
  database: db,
  baseURL: process.env.BETTER_AUTH_URL ?? `http://localhost:${PORT}`,
  basePath: `${BASE}/api/auth`,
  // Anyone can sign up, but the account can't be used until the address is confirmed with the link
  // emailed to it. The emails, their limits and the checks against bots are in correu.ts (loaded when
  // needed: it uses this file's database). Admins can still create accounts (crea-usuari.ts, panel).
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    // the reset link lasts an hour and works once; using it signs the account out everywhere
    resetPasswordTokenExpiresIn: 3600,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }, req) => sense((await import("./correu")).sendPasswordReset(user.email, user.name, url, req)),
    // signing up with an address that already has an account answers the same as a new one (nobody
    // learns who has an account); the owner gets an email saying so
    onExistingUserSignUp: async ({ user }, req) =>
      sense((await import("./correu")).sendAlreadyRegistered(user.email, user.name, (process.env.BETTER_AUTH_URL ?? `http://localhost:${PORT}`) + BASE + "/", req)),
    // a password chosen through the emailed link counts as their own: no need to change it again
    onPasswordReset: async ({ user }) => { await (await auth.$context).internalAdapter.updateUser(user.id, { mustChangePassword: false }); },
  },
  emailVerification: {
    sendOnSignUp: true,
    // signing in to an unconfirmed account sends the link again (within the limits)
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    expiresIn: 86_400,
    // a confirmed account asking for this is changing its address (user.email is the new one); otherwise, a new account
    sendVerificationEmail: async ({ user, url }, req) => sense(user.emailVerified
      ? (await import("./correu")).sendEmailChange(user.email, user.name, url, req, user.id)
      : (await import("./correu")).sendVerification(user.email, user.name, url, req)),
    // after the new address is confirmed: the old one is told (in case it wasn't its owner)
    afterEmailVerification: async (user) => (await import("./correu")).noticeEmailChanged(user.id, user.name),
  },
  // the tokens of the links are kept hashed: someone who read the database couldn't use them
  verification: { storeIdentifier: "hashed" },
  // limit requests per IP (Better Auth only does it by default when NODE_ENV=production);
  // sign-in gets a stricter built-in limit. nginx passes the visitor's IP in X-Forwarded-For.
  rateLimit: { enabled: true },
  // username: one can sign in with it as well as with the email
  plugins: [demo, username({ minUsernameLength: 3, maxUsernameLength: 20, displayUsername: false, usernameValidator: (u) => USERNAME.test(u.toLowerCase()) })],
  disabledPaths: ["/is-username-available"],
  // a suspended account can't open any session, whatever way it signs in (its password is checked before: nobody else learns it)
  databaseHooks: { session: { create: { before: async (s) => {
    if (db.query<{ suspes: number }, [string]>("SELECT suspes FROM user WHERE id = ?").get(s.userId)?.suspes) throw new APIError("FORBIDDEN", { code: "COMPTE_SUSPES", message: "Aquest compte està suspès." });
    claimUsername(s.userId);   // (nobody gets here without having confirmed the address)
  } } } },
  user: {
    // from the settings page: the link goes to the new address, and the address only changes when it's
    // clicked (so it's always one the user can read). A taken address answers the same and sends nothing.
    changeEmail: { enabled: true },
    additionalFields: {
      // set by crea-usuari.ts: the user must pick a new password after the first sign-in
      mustChangePassword: { type: "boolean", defaultValue: false, input: false },
      // can open the admin panel (create users, reset passwords, delete users)
      isAdmin: { type: "boolean", defaultValue: false, input: false },
      // suspended from the admin panel: nothing is lost, but they can't sign in (databaseHooks) nor use their API keys
      suspes: { type: "boolean", defaultValue: false, input: false },
    },
  },
});

// Better Auth's own tables (user, session, account, verification)
const { runMigrations } = await getMigrations(auth.options);
await runMigrations();

db.exec(`
  CREATE TABLE IF NOT EXISTS timer (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    userId    TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    label     TEXT    NOT NULL DEFAULT '',
    startedAt INTEGER NOT NULL,
    endedAt   INTEGER
  );
  CREATE INDEX IF NOT EXISTS timer_user_started ON timer (userId, startedAt DESC);
`);
// importId = id of the session in an imported backup, so importing the same file twice adds nothing
if (!db.query<{ name: string }, []>("PRAGMA table_info(timer)").all().some((c) => c.name === "importId")) {
  db.exec("ALTER TABLE timer ADD COLUMN importId TEXT");
}
// food = what was being reheated; only nachos for now, more kinds will come
if (!db.query<{ name: string }, []>("PRAGMA table_info(timer)").all().some((c) => c.name === "food")) {
  db.exec("ALTER TABLE timer ADD COLUMN food TEXT NOT NULL DEFAULT 'natxos'");
}
// pause: pausedAt = when the running timer was paused (NULL if it isn't), pausedMs = time it
// has spent paused so far. Stopping subtracts it, so endedAt - startedAt is always time worked.
if (!db.query<{ name: string }, []>("PRAGMA table_info(timer)").all().some((c) => c.name === "pausedAt")) {
  db.exec("ALTER TABLE timer ADD COLUMN pausedAt INTEGER; ALTER TABLE timer ADD COLUMN pausedMs INTEGER NOT NULL DEFAULT 0");
}
// comment = private notes about a finished session, in Markdown (only its owner ever sees it)
if (!db.query<{ name: string }, []>("PRAGMA table_info(timer)").all().some((c) => c.name === "comment")) {
  db.exec("ALTER TABLE timer ADD COLUMN comment TEXT NOT NULL DEFAULT ''");
}
// rating = how the session went, 1 to 5 stars (NULL = not rated)
if (!db.query<{ name: string }, []>("PRAGMA table_info(timer)").all().some((c) => c.name === "rating")) {
  db.exec("ALTER TABLE timer ADD COLUMN rating INTEGER");
}

// ---- gender: how the app talks about them ("el rebost de la Maia") ----
// 'f' (ella), 'm' (ell), 'i' (elli), 'e' (elle) or 'altres' (just the name, no article). NULL = not chosen yet: the page asks for it when opening the app
if (!db.query<{ name: string }, []>("PRAGMA table_info(user)").all().some((c) => c.name === "gender")) db.exec("ALTER TABLE user ADD COLUMN gender TEXT");
export const GENDERS = ["f", "m", "i", "e", "altres"], BAD_GENDER = "Tria com vols que parlem de tu: ella, ell, elli, elle o només el teu nom.";
export const setGender = (userId: string, gender: string) => { db.query("UPDATE user SET gender = ? WHERE id = ?").run(gender, userId); };

// ---- the username chosen when signing up ----
// It's only reserved until the address is confirmed, and also when that address already had an account (userId NULL):
// if the name stayed free only then, trying it again would tell who has an account. Both are let go on the same day.
db.exec(`CREATE TABLE IF NOT EXISTS usuari_reservat (
  username TEXT    PRIMARY KEY,
  userId   TEXT    REFERENCES user(id) ON DELETE CASCADE,
  fins     INTEGER NOT NULL
)`);
const RESERVED_MS = 7 * 86_400_000;
export const isReserved = (username: string, userId = "", now = Date.now()) =>
  !!db.query<{ one: number }, [string, number, string]>("SELECT 1 AS one FROM usuari_reservat WHERE username = ? AND fins > ? AND userId IS NOT ?").get(username, now, userId);
export const usernameTaken = (username: string, userId = "") =>
  !!db.query<{ one: number }, [string, string]>("SELECT 1 AS one FROM user WHERE username = ? AND id <> ?").get(username, userId) || isReserved(username, userId);
export function reserveUsername(username: string, userId: string | null, now = Date.now()) {
  db.query("DELETE FROM usuari_reservat WHERE fins <= ?").run(now);
  db.query("INSERT OR IGNORE INTO usuari_reservat (username, userId, fins) VALUES (?, ?, ?)").run(username, userId, now + RESERVED_MS);
}
function claimUsername(userId: string, now = Date.now()) {
  const r = db.query<{ username: string }, [string, number]>("SELECT username FROM usuari_reservat WHERE userId = ? AND fins > ?").get(userId, now);
  if (!r) return;
  db.query("UPDATE OR IGNORE user SET username = ? WHERE id = ? AND username IS NULL").run(r.username, userId);
  db.query("DELETE FROM usuari_reservat WHERE userId = ?").run(userId);
}

// ---- user management, shared by crea-usuari.ts and the admin panel ----

// 16 characters without look-alikes (0/O, 1/l/I), in groups of 4 so it's easy to read out
export function randomPassword(): string {
  const ALPHABET = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(16));
  return Array.from(bytes, (n) => ALPHABET[n % ALPHABET.length]).join("").replace(/(.{4})(?=.)/g, "$1-");
}

export const validEmail = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200;

// creates a user with a random password they must change after their first sign-in
export async function createUserWithTempPassword(email: string, name = "", isAdmin = false) {
  email = email.trim().toLowerCase();
  if (!validEmail(email)) throw new Error("El correu no és vàlid.");
  const ctx = await auth.$context;
  if (await ctx.internalAdapter.findUserByEmail(email)) throw new Error(`Ja hi ha un compte amb el correu ${email}.`);
  const password = randomPassword();
  const user = await ctx.internalAdapter.createUser({
    email,
    name: name.trim().slice(0, 100) || email.split("@")[0] || email,
    // an admin creates it: the address counts as confirmed
    emailVerified: true,
    mustChangePassword: true,
    isAdmin,
  }, { method: "admin" });
  await ctx.internalAdapter.linkAccount({
    userId: user.id,
    providerId: "credential",
    accountId: user.id,
    password: await ctx.password.hash(password),
  });
  return { user, password };
}

// gives the user a new random password, signs them out everywhere and makes them change it
export async function resetPassword(userId: string) {
  const ctx = await auth.$context;
  const password = randomPassword();
  await ctx.internalAdapter.updatePassword(userId, await ctx.password.hash(password));
  await ctx.internalAdapter.updateUser(userId, { mustChangePassword: true });
  await ctx.internalAdapter.deleteUserSessions(userId);
  return password;
}
