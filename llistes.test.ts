// bun test: les llistes del panell d'admin (llistes.ts) i els correus que es desen (correu.ts): cada xifra és la de la seva llista,
// només les veuen els admins, i cap enllaç amb accés a un compte no queda desat enlloc.
import { afterAll, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const carpeta = mkdtempSync(join(tmpdir(), "nachos-"));
process.env.DB_PATH = join(carpeta, "prova.db");
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { auth, db, createUserWithTempPassword } = await import("./auth");
const { respon, deleteAccount } = await import("./server");

const { forgetOldContent, HIDDEN_LINK } = await import("./correu");
const { llista, LLISTES } = await import("./llistes");
afterAll(() => { db.close(); rmSync(carpeta, { recursive: true }); });

const DIA = 86_400_000;
let ip = 0;
async function crida(path: string, body?: object, headers: Record<string, string> = {}) {
  const r = await respon(new Request("http://localhost/app" + path, { headers: { "content-type": "application/json", origin: "http://localhost", "x-forwarded-for": `10.3.0.${++ip}`, ...headers }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }), { timeout() {} });
  return { status: r.status, dades: (await r.json().catch(() => null)) as any };
}
async function compte(nom: string, admin = false) {
  const { user, password } = await createUserWithTempPassword(`${nom.toLowerCase()}@prova.cat`, nom, admin);
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(user.id);
  const r = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return { id: user.id, cookie, api: (path: string, body?: object) => crida(path, body, { cookie }) };
}
const jo = await compte("Admin", true), maia = await compte("Maia"), pau = await compte("Pau");
const panell = async () => (await jo.api("/api/admin/panel")).dades;
const ll = async (que: string) => { const r = await jo.api("/api/admin/llista/" + que); expect([que, r.status]).toEqual([que, 200]); return r.dades; };
// els enllaços que surten al registre del servidor (aquí no hi ha cap remitent): els de debò, amb el testimoni
const enllacos: string[] = [], log = console.log;
console.log = (...a) => { const t = a.join(" "); enllacos.push(...(t.match(/http:\/\/\S+/g) ?? [])); if (!t.includes("---- correu")) log(...a); };
const totaLaBase = (b = db) => b.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((t) => JSON.stringify(b.query(`SELECT * FROM "${t.name}"`).all())).join("\n");

test("només per als admins, i només el que hi ha", async () => {
  for (const nom of Object.keys(LLISTES)) for (const [qui, estat] of [[crida, 401], [maia.api, 403]] as const) expect((await qui("/api/admin/llista/" + nom)).status).toBe(estat);
  for (const [qui, estat] of [[crida, 401], [maia.api, 403]] as const) expect((await qui("/api/admin/mail/1")).status).toBe(estat);
  for (const dolent of ["nohies", "constructor", "correus?tipus=x", "correus?estat=x", "correus?dies=0", "correus?dies=1;x", "correus?dia=2026-02-31", "correus?ordre=html", "correus?ordre=at&dir=x", "correus?pag=-1", "correus?cerca=" + "x".repeat(101),
    "entrades?hores=24", "entrades?vista=x", "nous?confirmat=x", "tenen", "tenen?plat=x", "amics", "hores?usuari=%27", "intents?motiu=x", "peticions?clau=x"]) expect([dolent, (await jo.api("/api/admin/llista/" + dolent)).status]).toEqual([dolent, 400]);
  for (const id of ["x", "0"]) expect((await jo.api("/api/admin/mail/" + id)).status).toBe(404);
});

test("cada xifra del panell és la de la seva llista", async () => {
  const ara = Date.now(), mitja = (d: number) => Date.parse(new Date(ara - d * DIA).toISOString().slice(0, 10) + "T00:00:00Z");
  const plat = db.query("INSERT INTO timer (userId, label, startedAt, endedAt, food, comment, rating) VALUES (?, 'etiqueta-secreta', ?, ?, ?, 'comentari-secret', 5)");
  // just a banda i banda de cada tall: el primer moment del dia, i el d'abans
  for (const [i, u] of [maia, pau].entries()) for (const d of [0, 6, 7, 29, 30, 89, 90]) {
    plat.run(u.id, mitja(d), mitja(d) + 60_000 * (i + 1), i ? "crispetes" : "natxos");
    plat.run(u.id, mitja(d) - 1000, mitja(d) + 59_000, "natxos");
    db.query("INSERT OR IGNORE INTO activity VALUES (?, ?)").run(u.id, new Date(ara - d * DIA).toISOString().slice(0, 10));
  }
  const correu = db.query("INSERT INTO mail_log (at, kind, toEmail, ip, sent, failed) VALUES (?, ?, 'pau@prova.cat', '1.2.3.4', ?, ?)");
  for (const at of [ara - 1000, ara - DIA + 60_000, ara - DIA - 60_000, mitja(6), mitja(6) - 1, mitja(29), mitja(29) - 1]) for (const [s, f] of [[1, null], [0, null], [1, "no ha volgut"]] as const) correu.run(at, "prova", s, f);
  for (const at of [ara - 1000, mitja(6), mitja(6) - 1]) for (const [a, o] of [["registre", "limit"], ["registre", "ok"], ["entra", "contrasenya"]]) db.query("INSERT INTO auth_attempt (at, ip, action, outcome) VALUES (?, '9.9.9.9', ?, ?)").run(at, a!, o!);
  db.query("INSERT INTO error_log (at, text) VALUES (?, 'un error'), (?, 'un de vell')").run(ara - 1000, ara - 2 * DIA);
  await jo.api("/api/admin/ban", { ip: "9.9.9.9", hours: 24 });
  db.query("INSERT INTO friendship VALUES (?, ?, 1)").run(...[maia.id, pau.id].sort() as [string, string]);
  await maia.api("/api/account/keys", { name: "la clau", canWrite: false });
  db.query("INSERT INTO api_us (keyId, day, n) SELECT id, ?, 7 FROM api_key").run(new Date(ara).toISOString().slice(0, 10));

  const P = await panell(), suma = (n: number, k: string) => P.dies.slice(-n).reduce((s: number, d: any) => s + d[k], 0);
  const total = async (que: string, k = "total") => (await ll(que))[k];
  expect(await total("entrades?dies=7")).toBe(P.actius7);
  expect(await total("entrades?dies=30")).toBe(P.actius30);
  for (const n of [7, 30, 90]) {
    expect(await total(`entrades?dies=${n}&vista=dies`)).toBe(suma(n, "actius"));
    expect(await total(`nous?dies=${n}`)).toBe(suma(n, "nous"));
    expect(await total(`hores?dies=${n}`, "ms")).toBe(suma(n, "ms"));
    expect(await total(`correus?dies=${n}&estat=enviat`)).toBe(suma(n, "correus"));
    expect(await total(`intents?dies=${n}`)).toBe(suma(n, "rebutjats"));
  }
  const d = P.dies.at(-7);
  expect([await total("hores?dia=" + d.day, "ms"), await total("correus?estat=enviat&dia=" + d.day), await total("intents?dia=" + d.day)]).toEqual([d.ms, d.correus, d.rebutjats]);
  for (const [estat, k] of [["enviat", "correus24h"], ["falla", "fallits24h"], ["retingut", "retinguts24h"]]) { expect(P[k!]).toBeGreaterThan(0); expect(await total(`correus?hores=24&estat=${estat}`)).toBe(P[k!]); }
  for (const x of P.perTipus) expect(await total(`correus?dies=30&estat=enviat&tipus=${x.kind}`)).toBe(x.n);
  expect([await total("ips"), await total("errors"), await total("errors?hores=24"), await total("copies"), await total("invitacions"), await total("connectades")]).toEqual([P.bloquejades.length, P.nErrors, P.errors24h, P.servidor.copies.length, P.invitacions, P.persones]);
  expect(await total("android")).toBe(P.servidor.android);
  expect(await total("peticions?dies=1", "n")).toBe(7);
  expect([P.claus[0].avui, P.claus[0].mes]).toEqual([7, 7]);
  for (const p of P.plats) expect([await total("tenen?plat=" + p.food), await total("hores?plat=" + p.food, "n")]).toEqual([p.tenen, p.n]);
  for (const u of (await jo.api("/api/admin/users")).dades) {
    expect([await total(`hores?dies=7&usuari=${u.id}`, "ms"), await total(`hores?usuari=${u.id}`, "ms"), await total(`hores?usuari=${u.id}`, "n"), await total("amics?usuari=" + u.id)]).toEqual([u.weekMs, u.totalMs, u.plats, u.amics]);
  }
  // res de privat, a cap llista
  for (const nom of Object.keys(LLISTES)) expect(JSON.stringify(await ll(nom + "?plat=natxos&usuari=" + maia.id))).not.toContain("secret");
});

test("filtrar, buscar, ordenar i passar pàgines", async () => {
  const p = new URLSearchParams(), tots: any[] = [];
  const { total } = await ll("correus?dir=asc");
  for (let pag = 1; pag <= Math.ceil(total / 25); pag++) tots.push(...(await ll("correus?dir=asc&pag=" + pag)).files);
  expect(new Set(tots.map((x) => x.id)).size).toBe(total);
  expect(tots.map((x) => x.at)).toEqual(tots.map((x) => x.at).toSorted((a, b) => a - b));
  expect((await ll("correus?pag=9999")).pag).toBe(Math.ceil(total / 25));
  expect((await ll("hores?ordre=qui&dies=7")).files.map((x: any) => x.qui.nom)).toEqual(["Maia", "Maia", "Maia", "Pau", "Pau", "Pau"].slice(0, (await ll("hores?dies=7")).total));
  expect((await ll("nous?cerca=MÀIA")).files.map((x: any) => x.qui.nom)).toEqual(["Maia"]);
  // el % i la cometa són text
  for (const c of ["%", "_", "'", "\\"]) expect((await ll("correus?cerca=" + encodeURIComponent(c))).total).toBe(0);
  for (const [nom, L] of Object.entries(LLISTES)) for (const o of L.ordre) for (const dir of ["asc", "desc"]) { p.set("ordre", o); p.set("dir", dir); p.set("plat", "natxos"); p.set("usuari", maia.id); expect([nom, o, typeof llista(nom, p)]).toEqual([nom, o, "object"]); }
});

test("el contingut dels correus es veu, però l'enllaç no es desa enlloc", async () => {
  enllacos.length = 0;
  await crida("/api/auth/sign-up/email", { name: "Mar <b>", email: "mar@prova.cat", password: "una-contrasenya" });
  await crida("/api/auth/request-password-reset", { email: "maia@prova.cat", redirectTo: "/app/contrasenya-nova" });
  await pau.api("/api/auth/change-email", { newEmail: "pau.nou@prova.cat", callbackURL: "/app/configuracio" });
  await Bun.sleep(50);
  const testimonis = enllacos.map((u) => /token=([^&]+)|reset-password\/([^?]+)/.exec(u)).map((m) => m?.[1] ?? m?.[2]).filter((t): t is string => !!t);
  expect(testimonis).toHaveLength(3);
  const base = totaLaBase(), fitxers = ["", "-wal"].map((f) => { try { return readFileSync(process.env.DB_PATH + f, "latin1"); } catch { return ""; } }).join("");
  const files = (await ll("correus?dir=desc")).files.slice(0, 3), respostes = JSON.stringify(await Promise.all(files.map(async (x: any) => (await jo.api("/api/admin/mail/" + x.id)).dades)));
  for (const t of testimonis) for (const lloc of [base, fitxers, respostes, JSON.stringify(await panell())]) expect(lloc.includes(t)).toBe(false);

  const [canvi, contrasenya, verificacio] = await Promise.all(["canvi", "contrasenya", "verificacio"].map(async (tipus) => (await jo.api("/api/admin/mail/" + (await ll("correus?tipus=" + tipus)).files[0].id)).dades));
  for (const m of [canvi, contrasenya, verificacio]) {
    expect(m).toMatchObject({ contingut: "si", estat: "enviat" });
    expect(m.text).toContain(HIDDEN_LINK);
    expect(m.html).toContain(HIDDEN_LINK);
    expect(m.html).not.toMatch(/href=/);
    expect(m.html).toContain("data:image/png;base64,");
  }
  expect(contrasenya).toMatchObject({ a: "maia@prova.cat", qui: { id: maia.id }, assumpte: "Canvia la contrasenya | reheated nachos" });
  // (a una adreça que encara no és la seva)
  expect(canvi).toMatchObject({ a: "pau.nou@prova.cat", qui: { id: pau.id } });
  expect((await ll("correus?tipus=canvi&usuari=" + pau.id)).total).toBe(1);
  expect(verificacio.html).not.toContain("<b>");
  // d'un d'abans, no se n'inventa res
  const vell = (await ll("correus?tipus=prova&dir=asc")).files[0];
  expect((await jo.api("/api/admin/mail/" + vell.id)).dades).toMatchObject({ contingut: "mai", html: null, text: null, assumpte: null, de: null });
});

test("el que passa dels límits es desa amb el motiu", async () => {
  for (let i = 0; i < 4; i++) await crida("/api/auth/request-password-reset", { email: "maia@prova.cat" });
  await Bun.sleep(50);
  const [x] = (await ll("correus?tipus=contrasenya&estat=retingut")).files;
  expect((await jo.api("/api/admin/mail/" + x.id)).dades).toMatchObject({ estat: "retingut", contingut: "si", resposta: expect.stringContaining("límit: ") });
});

test("el contingut s'esborra: a les còpies, al cap de 30 dies i amb el compte", async () => {
  const amb = (b = db) => b.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM mail_log WHERE html IS NOT NULL OR text IS NOT NULL").get()!.n, n = amb(), files = (await ll("correus")).total;
  expect(n).toBeGreaterThan(3);
  await jo.api("/api/admin/backup", {});
  const cami = join(carpeta, "copies", (await ll("copies")).files[0].nom), c = new Database(cami, { readonly: true });
  expect([amb(c), c.query<{ n: number }, []>("SELECT COUNT(*) AS n FROM mail_log").get()!.n]).toEqual([0, files]);
  c.close();
  expect(readFileSync(cami, "latin1")).not.toContain("Per acabar de crear el compte");   // (ni a les pàgines que han quedat lliures)
  expect(amb()).toBe(n);
  // un compte eliminat
  const seu = (await ll("correus?tipus=canvi")).files[0].id;
  deleteAccount(pau.id);
  expect((await jo.api("/api/admin/mail/" + seu)).dades).toMatchObject({ contingut: "esborrat", html: null, text: null, a: "", qui: null });
  expect(totaLaBase()).not.toContain("pau.nou@prova.cat");
  expect(amb()).toBe(n - 1);
  // 30 dies
  forgetOldContent(Date.now() + 29 * DIA);
  expect(amb()).toBe(n - 1);
  forgetOldContent(Date.now() + 31 * DIA);
  expect(amb()).toBe(0);
  const m = (await ll("correus?tipus=contrasenya")).files[0];
  expect((await jo.api("/api/admin/mail/" + m.id)).dades).toMatchObject({ contingut: "esborrat", assumpte: "Canvia la contrasenya | reheated nachos", a: "maia@prova.cat" });
  expect((await ll("correus")).total).toBe(files);
});

test("els intents d'entrar: no compten com a bot, i una IP no pot omplir la taula", async () => {
  const una = { "x-forwarded-for": "10.8.8.8" };
  for (let i = 0; i < 110; i++) await crida("/api/auth/sign-in/email", { email: "maia@prova.cat", password: "equivocada-" + i }, una);
  const r = await ll("intents?ip=10.8.8.8&accio=entra");
  expect(r.total).toBe(100);
  expect((await ll("ips?cerca=10.8.8.8")).total).toBe(0);
  expect(totaLaBase()).not.toContain("equivocada-");
});
