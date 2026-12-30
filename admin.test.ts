// bun test: el panell d'admin (admin.ts), i que els ajustos, les suspensions i el manteniment es respecten a tot arreu.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const carpeta = mkdtempSync(join(tmpdir(), "nachos-"));
process.env.DB_PATH = join(carpeta, "prova.db");
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
process.env.TEMPORADA_PROVA = "raim";
const { auth, db, createUserWithTempPassword, DEMO_EMAIL } = await import("./auth");
const { respon } = await import("./server");
const { limit } = await import("./ajustos");
const { fesCopia, copies } = await import("./copies");
afterAll(() => { db.close(); rmSync(carpeta, { recursive: true }); });

type R = { status: number; dades: any };
async function crida(path: string, body?: object, headers: Record<string, string> = {}): Promise<R> {
  const r = await respon(new Request("http://localhost/app" + path, { headers: { "content-type": "application/json", ...headers }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }), { timeout() {} });
  const t = await r.text();
  try { return { status: r.status, dades: JSON.parse(t) }; } catch { return { status: r.status, dades: t }; }
}
async function compte(nom: string, admin = false) {
  const { user, password } = await createUserWithTempPassword(`${nom}@prova.cat`, nom, admin);
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(user.id);
  const entra = async () => {
    const r = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true });
    return { status: r.status, cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "), dades: await r.json() as any };
  };
  const { cookie } = await entra();
  return { id: user.id, password, entra, api: (path: string, body?: object) => crida(path, body, { cookie }) };
}
const jo = await compte("admin", true), bet = await compte("bet"), carla = await compte("carla");
const panell = async () => (await jo.api("/api/admin/panel")).dades;
const ordre = (path: string, body: object = {}) => jo.api("/api/admin" + path, body);

test("només hi entren els admins, i no diu res de privat", async () => {
  for (const r of [await crida("/api/admin/panel"), await crida("/api/admin/users", { email: "x@prova.cat" })]) expect(r.status).toBe(401);
  for (const [p, b] of [["panel"], ["users"], ["limits", {}], [`users/${bet.id}/admin`, { si: true }], ["backup", {}]] as [string, object?][]) expect((await bet.api("/api/admin/" + p, b)).status).toBe(403);
  await bet.api("/api/timers/start", { food: "natxos", label: "etiqueta-secreta" });
  db.query("UPDATE timer SET comment = 'comentari-secret', startedAt = startedAt - 60000 WHERE userId = ?").run(bet.id);
  await bet.api("/api/timers/stop", {});
  const tot = JSON.stringify([await panell(), (await jo.api("/api/admin/users")).dades]);
  expect(tot).toContain("bet@prova.cat");
  expect(tot).not.toContain("secret");
  expect((await panell()).dies).toHaveLength(90);
  expect((await panell()).dies.at(-1).ms).toBeGreaterThan(0);
});

test("suspendre: no pot entrar ni fer servir les claus, el plat queda en pausa i no es perd res", async () => {
  const { key } = (await bet.api("/api/account/keys", { name: "k", canWrite: true })).dades, amb = { authorization: "Bearer " + key };
  expect((await crida("/api/v1/me", undefined, amb)).status).toBe(200);
  await bet.api("/api/timers/start", { food: "natxos" });
  expect((await ordre(`/users/${bet.id}/suspend`, { si: true })).status).toBe(200);
  expect((await bet.api("/api/timers")).status).toBe(401);
  expect((await crida("/api/v1/me", undefined, amb)).status).toBe(403);
  const no = await bet.entra();
  expect([no.status, no.dades.code]).toEqual([403, "COMPTE_SUSPES"]);
  expect(db.query<any, [string]>("SELECT pausedAt FROM timer WHERE userId = ? AND endedAt IS NULL").get(bet.id).pausedAt).toBeGreaterThan(0);
  await ordre(`/users/${bet.id}/suspend`, { si: false });
  const si = await bet.entra();
  expect(si.status).toBe(200);
  bet.api = (path, body) => crida(path, body, { cookie: si.cookie });
  expect((await bet.api("/api/timers")).dades.total).toBe(1);
  const p = await panell();
  expect(p.claus[0]).toMatchObject({ name: "k", de: "bet", avui: 1 });
  expect((await ordre(`/keys/${p.claus[0].id}/delete`)).status).toBe(200);
  expect((await crida("/api/v1/me", undefined, amb)).status).toBe(401);
});

test("admins, sessions i confirmar un correu", async () => {
  for (const que of ["admin", "suspend", "delete", "reset"]) expect((await ordre(`/users/${jo.id}/${que}`, { si: false })).status).toBe(400);
  await ordre(`/users/${carla.id}/admin`, { si: true });
  expect((await carla.api("/api/admin/panel")).status).toBe(200);
  expect((await ordre(`/users/${carla.id}/suspend`, { si: true })).status).toBe(400);
  await ordre(`/users/${carla.id}/admin`, { si: false });
  expect((await carla.api("/api/admin/panel")).status).toBe(403);
  const meves = (await jo.api(`/api/admin/users/${jo.id}/sessions`)).dades;
  expect(meves.map((s: any) => s.aquesta)).toEqual([true]);
  expect((await ordre(`/users/${jo.id}/sessions`, { id: meves[0].id })).status).toBe(400);
  const [s] = (await jo.api(`/api/admin/users/${carla.id}/sessions`)).dades;
  expect((await ordre(`/users/${bet.id}/sessions`, { id: s.id })).status).toBe(404);
  await ordre(`/users/${carla.id}/sessions`, { id: s.id });
  expect((await carla.api("/api/timers")).status).toBe(401);
  db.query("UPDATE user SET emailVerified = 0 WHERE id = ?").run(carla.id);
  expect((await ordre(`/users/${carla.id}/resend`)).status).toBe(200);
  expect((await panell()).correu.ultims[0]).toMatchObject({ kind: "verificacio", to: "carla@prova.cat", state: "enviat" });
  await ordre(`/users/${carla.id}/confirm`);
  expect((await carla.entra()).status).toBe(200);
});

test("límits, registre i invitacions", async () => {
  for (const [clau, valor] of [["amistats", 0], ["amistats", 1.5], ["amistats", "3"], ["correusDia", 501], ["constructor", 3], ["x", 3]]) expect((await ordre("/limits", { clau, valor })).status).toBe(400);
  expect((await ordre("/limits", { clau: "correusIp", valor: 100 })).status).toBe(200);
  expect(limit("correusIp")).toBe(100);
  const nou = (n: string, h = {}) => crida("/api/auth/sign-up/email", { name: n, email: n + "@prova.cat", password: "una-contrasenya" }, h);
  const existeix = (n: string) => !!db.query("SELECT 1 FROM user WHERE email = ?").get(n + "@prova.cat");
  await ordre("/signup", { valor: "tancat" });
  const { url } = (await ordre("/invite")).dades, codi = new URL(url).searchParams.get("invitacio")!;
  expect((await nou("dora", { "x-invitacio": codi })).status).toBe(403);
  await ordre("/signup", { valor: "invitacio" });
  expect((await crida("/api/estat")).dades).toEqual({ registre: "invitacio", demo: true });
  expect([(await nou("dora")).status, (await nou("dora", { "x-invitacio": "inventat" })).status, existeix("dora")]).toEqual([403, 403, false]);
  // si el registre falla, la invitació no es gasta; després, només serveix un cop
  expect((await crida("/api/auth/sign-up/email", { name: "d", email: "dora@prova.cat", password: "curta" }, { "x-invitacio": codi })).status).toBe(400);
  expect([(await nou("dora", { "x-invitacio": codi })).status, existeix("dora")]).toEqual([200, true]);
  expect([(await nou("eli", { "x-invitacio": codi })).status, existeix("eli")]).toEqual([403, false]);
  await ordre("/signup", { valor: "obert" });
  expect((await nou("eli")).status).toBe(200);
});

test("interruptors, manteniment i avís", async () => {
  expect((await ordre("/switches", { clau: "toString", si: true })).status).toBe(400);
  await ordre("/switches", { clau: "manteniment", si: true });
  expect([(await bet.api("/api/timers")).status, (await jo.api("/api/timers")).status, (await crida("/api/v1/me")).status, (await crida("/api/estat")).status]).toEqual([503, 200, 503, 503]);
  expect((await bet.api("/api/timers")).dades.manteniment).toBe(true);
  await ordre("/switches", { clau: "manteniment", si: false });
  expect((await bet.api("/api/timers")).status).toBe(200);
  await ordre("/switches", { clau: "api", si: false });
  expect((await crida("/api/v1/me")).status).toBe(503);
  await ordre("/switches", { clau: "api", si: true });
  await createUserWithTempPassword(DEMO_EMAIL, "Demo");
  await ordre("/switches", { clau: "demo", si: false });
  expect((await crida("/demo")).status).toBe(403);
  await ordre("/switches", { clau: "demo", si: true });
  await ordre("/switches", { clau: "cerca", si: false });
  expect((await bet.api("/api/friends/search", { name: "carla" })).dades).toEqual([]);
  await ordre("/switches", { clau: "cerca", si: true });
  expect((await bet.api("/api/friends/search", { name: "carla" })).dades).toHaveLength(1);

  const fins = Date.now() + 60_000;
  for (const mal of [{}, { text: "x" }, { text: "", fins }, { text: "x".repeat(201), fins }, { text: "x", fins: 5 }]) expect((await ordre("/notice", mal)).status).toBe(400);
  await ordre("/notice", { text: "demà no anirà", fins, admins: true });
  expect([(await bet.api("/api/timers")).dades.avis, (await jo.api("/api/timers")).dades.avis.text]).toEqual([null, "demà no anirà"]);
  await ordre("/notice", { text: "demà no anirà", fins });
  expect((await bet.api("/api/timers")).dades.avis.text).toBe("demà no anirà");
  await ordre("/notice/remove");
  expect((await bet.api("/api/timers")).dades.avis).toBeNull();
});

test("els plats: com se'n parla, i amagar-ne un de temporada", async () => {
  for (const mal of [{ food: "natxos", femeni: false, plural: true, amagat: true }, { food: "x", femeni: true, plural: true, amagat: false }, { food: "raim", femeni: 1, plural: false, amagat: false }]) expect((await ordre("/dishes", mal)).status).toBe(400);
  expect((await bet.api("/api/timers")).dades.temporada).toMatchObject({ plats: ["raim"], formes: { raim: { femeni: false, plural: false } } });
  await ordre("/dishes", { food: "raim", femeni: true, plural: true, amagat: true });
  expect((await bet.api("/api/timers")).dades.temporada).toMatchObject({ plats: [], formes: { raim: { femeni: true, plural: true } } });
  expect((await bet.api("/api/recipes", { food: "raim" })).status).toBe(400);
});

test("còpies: senceres, privades, i només es baixen amb la contrasenya", async () => {
  expect((await ordre("/backup")).status).toBe(200);
  const [c] = (await panell()).servidor.copies;
  expect(statSync(join(carpeta, "copies", c.nom)).mode & 0o777).toBe(0o600);
  expect((await ordre("/backup/download", { nom: "../prova.db", password: jo.password })).status).toBe(404);
  expect((await ordre("/backup/download", { nom: c.nom, password: "no" })).status).toBe(403);
  const r = await ordre("/backup/download", { nom: c.nom, password: jo.password });
  expect([r.status, String(r.dades).startsWith("SQLite format 3")]).toEqual([200, true]);
  for (let i = 0; i < 5; i++) await ordre("/backup/download", { nom: c.nom, password: "no" });
  expect((await ordre("/backup/download", { nom: c.nom, password: jo.password })).dades.error).toContain("Massa intents");
  for (let i = 1; i <= 12; i++) fesCopia(Date.now() + i * 1000);
  expect(copies()).toHaveLength(10);
  expect((await ordre("/check")).dades).toEqual({ ok: true, mal: null });
});

test("el registre diu què s'ha fet i, d'un compte eliminat, ni el nom; els errors, sense correus", async () => {
  console.error("prova:", new Error("no s'ha pogut enviar a bet@prova.cat"));
  await ordre(`/users/${bet.id}/delete`);
  const p = await panell(), fets = (await Promise.all([1, 2].map(async (pag) => (await jo.api("/api/admin/llista/accions?pag=" + pag)).dades.files))).flat(), textos = fets.map((a: any) => a.text + (a.qui?.com ?? ""));
  expect(textos[0]).toBe("ha eliminat un compte");
  expect(textos).toContain("ha suspès el compte d'algú que ja no hi és");
  expect(textos).toContain("ha tornat a enviar la confirmació a carla");
  expect(JSON.stringify(fets)).not.toContain("bet");
  expect(p.errors[0].text).toContain("***@prova.cat");
  expect(JSON.stringify(p.errors)).not.toContain("bet@");
});
