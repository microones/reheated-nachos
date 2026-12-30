// bun test: l'API pública (api.ts), amb peticions de debò al servidor.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "3971";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost:3971";
process.env.TEMPORADA_PROVA = "";
const { auth, db, createUserWithTempPassword, DEMO_EMAIL } = await import("./auth");
await import("./server");
const ARREL = "http://localhost:3971/app", MIN = 60_000;

let n = 0;
async function compte(correu = `a${++n}@exemple.cat`) {
  const { user, password } = await createUserWithTempPassword(correu, "Prova " + n);
  await (await auth.$context).internalAdapter.updateUser(user.id, { mustChangePassword: false });
  const r = await fetch(ARREL + "/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3971", "x-forwarded-for": "10.0.0." + n }, body: JSON.stringify({ email: correu, password }) });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const web = async (path: string, body?: unknown) => { const x = await fetch(ARREL + path, { method: body === undefined ? "GET" : "POST", headers: { cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: x.status, d: await x.json() as any }; };
  return { id: user.id, web };
}
const api = (key: string) => async (method: string, path: string, body?: unknown) => {
  const r = await fetch(ARREL + "/api/v1" + path, { method, headers: { authorization: "Bearer " + key, ...(body !== undefined && { "content-type": "application/json" }) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, d: await r.json() as any, h: r.headers };
};
async function ambClau(canWrite = true) {
  const c = await compte(), r = await c.web("/api/account/keys", { name: "pcb", canWrite });
  expect(r.status).toBe(201);
  return { ...c, key: r.d.key as string, v1: api(r.d.key) };
}
const enrere = (id: string, ms: number) => db.query("UPDATE timer SET startedAt = startedAt - ? WHERE userId = ? AND endedAt IS NULL").run(ms, id);

test("les claus: es fan amb la sessió, no es desen, i deixen de valer quan s'esborren", async () => {
  const { web, key, v1, id } = await ambClau();
  expect(key).toMatch(/^rn_[\w-]{32}$/);
  expect(JSON.stringify(db.query("SELECT * FROM api_key").all())).not.toContain(key);
  const { d } = await web("/api/account/keys");
  expect(d).toMatchObject([{ name: "pcb", hint: key.slice(-4), canWrite: true }]);
  expect((await v1("GET", "/me")).d).toMatchObject({ id, color: "#f0302a", doNotDisturb: false, key: { name: "pcb", canWrite: true } });
  for (const mal of [{ name: "", canWrite: true }, { name: "x" }, { name: "x".repeat(51), canWrite: true }]) expect((await web("/api/account/keys", mal)).status).toBe(400);
  for (const k of ["", "rn_" + "a".repeat(32), key + "a"]) expect((await api(k)("GET", "/me")).status).toBe(401);
  // un altre no la pot esborrar; amb la clau no es poden tocar ni les claus ni el compte
  expect((await (await compte()).web(`/api/account/keys/${d[0].id}/delete`, {})).status).toBe(404);
  for (const p of ["/api/account/keys", "/api/account/settings", "/api/timers", "/api/admin/users"]) expect((await fetch(ARREL + p, { headers: { authorization: "Bearer " + key } })).status).toBe(401);
  for (let i = 1; i < 10; i++) expect((await web("/api/account/keys", { name: "c" + i, canWrite: false })).status).toBe(201);
  expect((await web("/api/account/keys", { name: "massa", canWrite: false })).status).toBe(400);
  expect((await web(`/api/account/keys/${d[0].id}/delete`, {})).d).toHaveLength(9);
  expect((await v1("GET", "/me")).status).toBe(401);
  expect((await fetch(ARREL + "/api/account/keys")).status).toBe(401);
});

test("una clau de només llegir no canvia res", async () => {
  const { v1 } = await ambClau(false);
  for (const [m, p] of [["POST", "/timer/start"], ["DELETE", "/dishes/t1"], ["PATCH", "/dishes/t1"], ["POST", "/friends/requests"], ["POST", "/me/do-not-disturb"]] as const) expect((await v1(m, p, {})).status).toBe(403);
  expect((await v1("GET", "/timer")).d.state).toBe("idle");
});

test("un plat de principi a fi", async () => {
  const { v1, id } = await ambClau();
  expect((await v1("POST", "/timer/start", { food: "pizza" })).status).toBe(400);
  expect((await v1("POST", "/timer/start", { food: "raim" })).status).toBe(disponibleAvui("raim") ? 200 : 400);
  if (disponibleAvui("raim")) await v1("POST", "/timer/stop");
  expect((await v1("POST", "/timer/start", { food: "crispetes", minutes: 30, label: "física" })).d).toMatchObject({ state: "running", mode: "timer", food: "crispetes", label: "física", targetMs: 30 * MIN });
  expect((await v1("POST", "/timer/start", {})).status).toBe(409);
  enrere(id, 10 * MIN);
  const { d } = await v1("GET", "/timer");
  expect(Math.round(d.remainingMs / MIN)).toBe(20);
  expect(d.endsAt - d.now).toBe(d.remainingMs);
  expect((await v1("POST", "/timer/pause")).d).toMatchObject({ state: "paused", endsAt: null });
  expect((await v1("POST", "/timer/resume")).d.state).toBe("running");
  expect((await v1("POST", "/timer/label", { label: "llegir" })).d.label).toBe("llegir");
  expect((await v1("POST", "/timer/comment", { comment: "**bé**" })).d.comment).toBe("**bé**");
  enrere(id, 25 * MIN);
  expect(Math.round((await v1("GET", "/timer")).d.overMs / MIN)).toBe(5);
  const fi = (await v1("POST", "/timer/stop")).d;
  expect(fi).toMatchObject({ saved: true, dish: { food: "crispetes", label: "llegir", comment: "**bé**", rating: null }, timer: { state: "idle" } });
  const p = `/dishes/${fi.dish.id}`;
  expect((await v1("PATCH", p, { rating: 4, label: "x", comment: "c" })).d).toMatchObject({ rating: 4, label: "x", comment: "c", startedAt: fi.dish.startedAt });
  // o tot o res
  expect((await v1("PATCH", p, { rating: 1, endedAt: 5 })).status).toBe(400);
  expect((await v1("GET", p)).d.rating).toBe(4);
  expect((await v1("GET", "/dishes?food=crispetes&label=x")).d).toMatchObject({ total: 1, dishes: [{ id: fi.dish.id }] });
  for (const mal of ["limit=0", "limit=x", "from=-1", "food=pizza", "from=9&to=3"]) expect((await v1("GET", "/dishes?" + mal)).status).toBe(400);
  expect((await v1("GET", "/stats?from=1")).d).toMatchObject({ dishes: 1, byLabel: [{ label: "x" }], byFood: [{ food: "crispetes" }] });
  expect((await v1("GET", "/stats?tz=Mart")).status).toBe(400);
  // el plat d'un, un altre no el veu
  const altre = await ambClau();
  for (const [m, b] of [["GET"], ["DELETE"], ["PATCH", { rating: 1 }]] as const) expect((await altre.v1(m, p, b)).status).toBe(404);
  expect((await v1("POST", p + "/continue")).d.state).toBe("running");
  expect((await v1("POST", "/timer/stop")).d.saved).toBe(false);
  expect((await v1("DELETE", p)).d).toEqual({ ok: true });
  expect((await v1("GET", p)).status).toBe(404);
  // menys de 10 segons
  await v1("POST", "/timer/start", {});
  expect((await v1("POST", "/timer/stop", {})).d).toMatchObject({ saved: false, dish: null });
});

test("un pomodoro, com el faria un aparell amb botons", async () => {
  const { v1, id } = await ambClau();
  expect((await v1("POST", "/timer/start", { food: "pomodoro", pomodoro: { blocks: 2, minutes: 25, breakMinutes: 5 } })).d).toMatchObject({ mode: "pomodoro", pomodoro: { block: 1, blocks: 2, blockMs: 25 * MIN, breakMs: 5 * MIN } });
  expect((await v1("POST", "/timer/break")).status).toBe(409);
  enrere(id, 26 * MIN);
  expect((await v1("POST", "/timer/break")).d).toMatchObject({ state: "break", pomodoro: { block: 2 }, targetMs: 5 * MIN });
  expect((await v1("POST", "/timer/pause")).status).toBe(409);
  expect((await v1("POST", "/timer/block")).d).toMatchObject({ state: "running", pomodoro: { block: 2 } });
  const { d } = await v1("POST", "/timer/stop");
  expect(d).toMatchObject({ saved: true, dish: { food: "pomodoro", parts: [{ type: "block" }, { type: "break" }] } });
  const b = d.dish.parts[0];
  expect((await v1("PATCH", "/dishes/" + d.dish.id, { label: "p", parts: [{ id: b.id, type: "block", durationMs: 20 * MIN }] })).d).toMatchObject({ label: "p", durationMs: 20 * MIN });
  expect((await v1("PATCH", "/dishes/" + d.dish.id, { startedAt: 5 })).status).toBe(400);
});

test("el rebost, els preferits i els amics", async () => {
  const a = await ambClau(), b = await ambClau();
  await a.v1("POST", "/timer/start", { food: "natxos" }); enrere(a.id, 5 * MIN); await a.v1("POST", "/timer/stop");
  const foods = (await a.v1("GET", "/pantry")).d.foods;
  expect(foods[0]).toMatchObject({ id: "natxos", season: null, seasonal: false });
  expect(foods[0].unlockedAt).toBeGreaterThan(0);
  const amagat = foods.find((f: any) => f.seasonal && !f.availableNow);
  expect(amagat).toMatchObject({ id: null, name: null, season: null, unlockedAt: null });
  const fav = (await a.v1("POST", "/favourites", { food: "crispetes", minutes: 15, label: "te" })).d.favourites[0];
  expect(fav).toMatchObject({ food: "crispetes", minutes: 15, pomodoro: null });
  expect((await a.v1("POST", "/timer/start", { favourite: fav.id })).d).toMatchObject({ food: "crispetes", label: "te", targetMs: 15 * MIN });
  expect((await b.v1("POST", "/timer/start", { favourite: fav.id })).status).toBe(404);
  // encara no són amics: res; després, el que es comparteix, i mai el comentari ni el correu
  expect((await b.v1("GET", "/friends/" + a.id)).d.timers).toBeUndefined();
  expect((await a.v1("POST", "/friends/requests", { id: b.id })).status).toBe(200);
  const rebuda = (await b.v1("GET", "/friends")).d.requests.received[0];
  expect((await b.v1("POST", `/friends/requests/${rebuda.id}/accept`)).status).toBe(200);
  expect((await b.v1("GET", "/friends")).d.friends).toMatchObject([{ id: a.id, live: { state: "running", food: "crispetes", label: "te" } }]);
  const perfil = (await b.v1("GET", "/friends/" + a.id)).d;
  expect(perfil).toMatchObject({ friend: true, timers: [{ food: "natxos" }] });
  expect(perfil.pantry[0].id).toBe("natxos");
  expect(JSON.stringify(perfil)).not.toContain("@exemple.cat");
  expect((await b.v1("POST", `/friends/${a.id}/drawing`, { icon: "flama", message: "ànims" })).status).toBe(200);
  expect((await a.v1("GET", "/drawings")).d.drawings).toMatchObject([{ icon: "flama", message: "ànims" }]);
  expect((await a.v1("POST", "/me/do-not-disturb", { on: true })).d).toEqual({ doNotDisturb: true });
  await a.web("/api/account/settings", { shareRebost: false, shareStats: false });
  expect((await b.v1("GET", "/friends/" + a.id)).d).toMatchObject({ pantry: null, timers: null });
  expect((await b.web("/api/friends/" + a.id)).d.rebost).toBeNull();
  expect((await a.v1("DELETE", "/favourites/" + fav.id)).d.favourites).toEqual([]);
  expect((await b.v1("DELETE", "/friends/" + a.id)).status).toBe(200);
  expect((await b.v1("GET", "/friends/" + a.id)).d.timers).toBeUndefined();
});

test("en directe, des d'un navegador d'una altra web, i amb límit", async () => {
  const { v1, key } = await ambClau(), talla = new AbortController();
  const r = await fetch(ARREL + "/api/v1/events", { headers: { authorization: "Bearer " + key }, signal: talla.signal });
  const lector = r.body!.pipeThrough(new TextDecoderStream()).getReader();
  expect((await lector.read()).value).toContain("event: hola");
  await v1("POST", "/timer/start", {});
  expect((await lector.read()).value).toContain("event: plats");
  talla.abort();
  const pre = await fetch(ARREL + "/api/v1/timer", { method: "OPTIONS" });
  expect([pre.status, pre.headers.get("access-control-allow-origin")]).toEqual([204, "*"]);
  let ultima = await v1("GET", "/timer");
  expect(ultima.h.get("access-control-allow-origin")).toBe("*");
  for (let i = 0; i < 130 && ultima.status === 200; i++) ultima = await v1("GET", "/timer");
  expect(ultima.status).toBe(429);
  expect(Number(ultima.h.get("retry-after"))).toBeGreaterThan(0);
});

test("ni el compte demo ni els que han de canviar la contrasenya no tenen claus; en eliminar el compte, s'esborren", async () => {
  const demo = await compte(DEMO_EMAIL);
  expect((await demo.web("/api/account/keys", { name: "x", canWrite: false })).status).toBe(403);
  const { v1, id } = await ambClau();
  db.query("UPDATE user SET mustChangePassword = 1 WHERE id = ?").run(id);
  expect((await v1("GET", "/me")).status).toBe(403);
  const { deleteAccount } = await import("./server");
  deleteAccount(id);
  expect((await v1("GET", "/me")).status).toBe(401);
});
const { disponible } = await import("./menjars");
function disponibleAvui(f: string) { return disponible(f, Date.now()); }
