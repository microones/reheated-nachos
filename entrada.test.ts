// bun test: les pàgines d'entrada (entrada.ts): on porten, que no diguin qui té compte i que la contrasenya no surti enlloc.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { db, createUserWithTempPassword, DEMO_EMAIL } = await import("./auth");
const { respon } = await import("./server");

let ip = 0;
const SECRETA = "una-contrasenya-secreta";
type Resposta = { status: number; on: string | null; cookie: string; html: string; h: Headers };
async function demana(ruta: string, camps?: Record<string, string>, h: Record<string, string> = {}): Promise<Resposta> {
  const r = await respon(new Request("http://localhost/app/" + ruta, { headers: { "x-forwarded-for": `10.1.0.${++ip}`, ...(camps ? { "content-type": "application/x-www-form-urlencoded", origin: "http://localhost" } : {}), ...h },
    ...(camps ? { method: "POST", body: new URLSearchParams(camps).toString() } : {}) }), { timeout() {} });
  return { status: r.status, on: r.headers.get("location"), cookie: r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "), html: await r.text(), h: r.headers };
}
async function compte(nom: string) {
  const { user, password } = await createUserWithTempPassword(`${nom}@prova.cat`, nom);
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(user.id);
  return { id: user.id, email: user.email, password };
}
const maia = await compte("maia");
const entra = (username: string, password: string, mes = {}, h = {}) => demana("entra", { username, password, ...mes }, h);
const avis = (r: Resposta) => /<p id="error"[^>]*>([^<]*)</.exec(r.html)?.[1];

test("el formulari ja hi és en obrir la pàgina, i és l'únic", async () => {
  for (const [ruta, camps] of [["entra", ["current-password"]], ["registre", ["new-password", "new-password"]], ["recupera", []], ["contrasenya-nova?token=abc", ["new-password", "new-password"]]] as const) {
    const r = await demana(ruta);
    expect(r.status).toBe(200);
    expect(r.h.get("cache-control")).toBe("no-store");
    expect([...r.html.matchAll(/type="password"[^>]*autocomplete="([\w-]+)"/g)].map((m) => m[1]!)).toEqual([...camps]);
    expect(r.html.match(/<form [^>]*>/g)).toEqual([expect.stringContaining('method="post"')]);
    expect(r.html).not.toMatch(/<form[^>]*hidden/);
  }
  expect((await demana("entra")).html).toContain('autocomplete="username"');
});

test("sense sessió s'hi va, i després es torna on s'era: només a dins de l'app", async () => {
  expect((await demana("")).on).toBe("/app/entra");
  expect((await demana("estadistiques")).on).toBe("/app/entra?cap=estadistiques");
  expect((await demana("amics?amic=x1")).on).toBe("/app/entra?cap=" + encodeURIComponent("amics?amic=x1"));
  expect((await demana("entra?cap=amics%3Famic%3Dx1")).html).toContain('name="cap" value="amics?amic=x1"');
  const si = await entra("maia@prova.cat", maia.password, { cap: "estadistiques#plats" });
  expect([si.status, si.on]).toEqual([303, "/app/estadistiques#plats"]);
  expect((await demana("", undefined, { cookie: si.cookie })).status).toBe(200);
  for (const dolent of ["https://dolent.cat", "//dolent.cat", "/\\dolent.cat", "\\\\dolent.cat", "../../x", "api/auth/sign-out", "javascript:alert(1)", "amics/../x", "amics?x=\"><b>", "amics\r\nx: y", "http:dolent", "nohies"]) {
    expect((await entra("maia@prova.cat", maia.password, { cap: dolent })).on).toBe("/app/");
    expect((await demana("entra?cap=" + encodeURIComponent(dolent))).html).not.toContain('name="cap"');
    expect((await demana("entra?cap=" + encodeURIComponent(dolent), undefined, { cookie: si.cookie })).on).toBe("/app/");
  }
  // amb sessió, no hi ha res a fer-hi
  for (const r of ["entra", "registre", "recupera"]) expect((await demana(r, undefined, { cookie: si.cookie })).on).toBe("/app/");
});

test("una contrasenya equivocada: ho diu, recorda l'usuari i apunta l'intent sense el que s'ha escrit", async () => {
  const no = await entra("maia@prova.cat", SECRETA, { cap: "rebost" });
  expect([no.status, no.cookie]).toEqual([401, ""]);
  expect(avis(no)).toStartWith("L'usuari o la contrasenya no són correctes.");
  expect(no.html).toContain('value="maia@prova.cat"');
  expect(no.html).toContain('name="cap" value="rebost"');
  expect(no.html).not.toContain(SECRETA);
  expect(db.query<any, []>("SELECT action, outcome FROM auth_attempt ORDER BY id DESC LIMIT 1").get()).toEqual({ action: "entra", outcome: "contrasenya" });
  expect((await entra('"><script>x</script>', SECRETA)).html).not.toContain("<script>x");
  // si és per l'adreça, la contrasenya no es llegeix ni es torna a ensenyar
  expect((await demana("entra?username=maia&password=" + SECRETA)).html).not.toContain(SECRETA);
  const taules = db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  for (const { name } of taules) expect(JSON.stringify(db.query(`SELECT * FROM "${name}"`).all())).not.toContain(SECRETA);
});

test("un formulari que ve d'una altra pàgina no es mira", async () => {
  for (const h of [{ origin: "https://dolent.cat" }, { origin: "null" }, { "sec-fetch-site": "cross-site" }]) {
    const r = await entra("maia@prova.cat", maia.password, {}, h);
    expect([r.status, r.cookie]).toEqual([403, ""]);
  }
});

test("registrar-se i després voler entrar no diu si el correu ja tenia compte", async () => {
  const registra = (email: string, usuari: string, mes = {}) => demana("registre", { nom: "Mar", usuari, genere: "e", email, password: SECRETA, repeteix: SECRETA, ...mes });
  const [nou, vell] = [await registra("mar@prova.cat", "mar1"), await registra("maia@prova.cat", "mar2")];
  expect([nou.status, nou.on]).toEqual([303, "/app/entra?avis=confirma"]);
  expect([vell.status, vell.on]).toEqual([nou.status, nou.on]);
  const igual = async (f: (email: string) => Promise<unknown>) => expect(await f("mar@prova.cat")).toEqual(await f("maia@prova.cat"));
  await igual(async (e) => { const r = await entra(e, SECRETA); return [r.status, r.html.replaceAll(e, "")]; });
  // (i l'endpoint, igual)
  await igual(async (email) => {
    const r = await respon(new Request("http://localhost/app/api/auth/sign-in/email", { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost", "x-forwarded-for": `10.2.0.${++ip}` }, body: JSON.stringify({ email, password: SECRETA }) }), { timeout() {} });
    return [r.status, await r.text(), [...r.headers.keys()].sort()];
  });
  // el que s'ha escrit es queda, menys les contrasenyes
  const no = await registra("nora@prova.cat", "nora", { repeteix: "una-altra-cosa" });
  expect([no.status, avis(no)]).toEqual([400, "Les dues contrasenyes no coincideixen."]);
  for (const t of ['value="nora@prova.cat"', 'value="nora"', '<option value="e" selected>']) expect(no.html).toContain(t);
  expect(no.html).not.toContain(SECRETA);
  expect(db.query("SELECT 1 FROM user WHERE email = 'nora@prova.cat'").get()).toBeNull();
  // el parany: respon com si hagués anat bé, i no crea res
  expect((await registra("bot@prova.cat", "bot", { web: "x" })).on).toBe("/app/entra?avis=confirma");
  expect(db.query("SELECT 1 FROM user WHERE email = 'bot@prova.cat'").get()).toBeNull();
});

test("la contrasenya oblidada, i els enllaços d'abans", async () => {
  for (const email of ["maia@prova.cat", "ningu@prova.cat"]) expect((await demana("recupera", { email })).on).toBe("/app/entra?avis=recupera");
  // (a la base de dades el testimoni hi és xifrat: el de debò només és al correu)
  expect(db.query<{ n: number }, [string]>("SELECT COUNT(*) AS n FROM verification WHERE value = ?").get(maia.id)!.n).toBe(1);
  const { auth } = await import("./auth"), ctx = await auth.$context;
  await ctx.internalAdapter.createVerificationValue({ identifier: "reset-password:testimoni", value: maia.id, expiresAt: new Date(Date.now() + 60_000) });
  expect((await demana("?token=testimoni")).on).toBe("/app/contrasenya-nova?token=testimoni");
  expect((await demana("contrasenya-nova?token=testimoni")).html).toContain('name="token" value="testimoni"');
  expect(avis(await demana("contrasenya-nova", { token: "testimoni", nova: SECRETA + "1", repeteix: SECRETA }))).toBe("Les dues contrasenyes no coincideixen.");
  const si = await demana("contrasenya-nova", { token: "testimoni", nova: SECRETA, repeteix: SECRETA });
  expect(si.on).toBe("/app/entra?avis=canviada");
  expect((await entra("maia@prova.cat", SECRETA)).on).toBe("/app/");
  // un sol ús, i sense enllaç no hi ha res a fer
  expect((await demana("contrasenya-nova", { token: "testimoni", nova: SECRETA, repeteix: SECRETA })).on).toBe("/app/recupera?error=enllac");
  expect((await demana("contrasenya-nova?error=INVALID_TOKEN")).on).toBe("/app/recupera?error=enllac");
  expect((await demana("contrasenya-nova")).on).toBe("/app/recupera");
  expect((await demana("?error=TOKEN_EXPIRED")).on).toBe("/app/entra?error=enllac");
  expect(avis(await demana("entra?error=enllac"))).toBe("L'enllaç ha caducat o ja s'ha fet servir.");
  // el text de l'adreça no surt mai a la pàgina
  for (const k of ["error", "avis"]) for (const v of ["hola", "constructor", "__proto__"]) expect(avis(await demana(`entra?${k}=${v}`))).toBe("");
});

test("el registre tancat o amb invitació, i la demo tancada", async () => {
  const admin = await createUserWithTempPassword("cap@prova.cat", "cap", true);
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(admin.user.id);
  const { cookie } = await entra("cap@prova.cat", admin.password);
  const ordre = async (p: string, b: object) => (await respon(new Request("http://localhost/app/api/admin" + p, { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(b) }), { timeout() {} })).json() as any;
  const camps = (n: string) => ({ nom: n, usuari: n, genere: "altres", email: n + "@prova.cat", password: SECRETA, repeteix: SECRETA });
  await ordre("/signup", { valor: "invitacio" });
  expect((await demana("entra")).html).not.toContain('href="registre"');
  expect((await demana("registre")).html).not.toContain("<form");
  const { url } = await ordre("/invite", {}), codi = new URL(url).searchParams.get("invitacio")!;
  expect(new URL(url).pathname).toBe("/app/registre");
  expect((await demana("?invitacio=" + codi)).on).toBe("/app/registre?invitacio=" + codi);
  expect((await demana("registre?invitacio=" + codi)).html).toContain(`name="invitacio" value="${codi}"`);
  expect((await demana("registre", camps("pol"))).status).toBe(403);
  expect((await demana("registre", { ...camps("pol"), invitacio: codi })).on).toBe("/app/entra?avis=confirma");
  expect((await demana("registre", { ...camps("pia"), invitacio: codi })).status).toBe(403);
  await ordre("/signup", { valor: "tancat" });
  expect((await demana("registre")).html).toContain("ara no es poden crear comptes nous.");
  expect((await demana("entra")).html).toContain('href="demo"');
  await ordre("/switches", { clau: "demo", si: false });
  expect((await demana("entra")).html).not.toContain('href="demo"');
  await ordre("/switches", { clau: "demo", si: true });
  await ordre("/signup", { valor: "obert" });
});

test("sortir de la demo", async () => {
  await createUserWithTempPassword(DEMO_EMAIL, "Demo");
  const { cookie, on } = await demana("demo");
  expect(on).toBe("/app/");
  expect((await demana("", undefined, { cookie })).status).toBe(200);
  await respon(new Request("http://localhost/app/api/auth/sign-out", { method: "POST", headers: { cookie, "content-type": "application/json", origin: "http://localhost" }, body: "{}" }), { timeout() {} });
  expect((await demana("", undefined, { cookie })).on).toBe("/app/entra");
  expect((await demana("registre", undefined, { cookie })).status).toBe(200);
});
