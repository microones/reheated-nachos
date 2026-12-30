// bun test: els noms d'usuari (triar-lo, entrar-hi, afegir amics) i que el correu dels altres no surti enlloc.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { auth, db, createUserWithTempPassword } = await import("./auth");
await import("./server");
const { friendsApi, settingsApi } = await import("./social");

async function compte(nom: string) {
  const { user, password } = await createUserWithTempPassword(`${nom}@prova.cat`, `${nom} de Prova`);
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(user.id);
  const r = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const crida = (api: (req: Request, path: string) => Promise<Response>) => async (path: string, body?: object) => {
    const res = await api(new Request("http://localhost" + path, { headers: { cookie }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }), path);
    return { status: res.status, dades: (await res.json()) as any };
  };
  return { id: user.id, password, amics: crida(friendsApi), config: (body?: object) => crida((req) => settingsApi(req))("/api/account/settings", body) };
}

test("noms d'usuari", async () => {
  const [anna, bet, carla] = [await compte("anna"), await compte("bet"), await compte("carla")];
  // triar-lo: vàlid, en minúscules i únic
  expect((await anna.config()).dades.username).toBeNull();
  for (const dolent of ["ab", "a".repeat(21), "amb espai", "anna@prova.cat", "núria", "", null, 7]) expect((await anna.config({ username: dolent })).status).toBe(400);
  expect((await anna.config({ username: " @Anna_1 " })).dades.username).toBe("anna_1");
  expect((await anna.config({ username: "anna_1" })).status).toBe(200);
  expect((await bet.config({ username: "ANNA_1" })).status).toBe(409);
  await bet.config({ username: "la.bet" });
  await carla.config({ username: "carla", findable: false });
  // ni la base de dades en deixa dos d'iguals
  expect(() => db.query("UPDATE user SET username = 'anna_1' WHERE id = ?").run(bet.id)).toThrow();
  // desar una altra cosa no el toca
  expect((await anna.config({ name: "Anna Nova" })).dades).toMatchObject({ username: "anna_1", name: "Anna Nova" });

  // entrar amb el nom d'usuari, sense mirar majúscules
  const entra = (username: string, password: string) => auth.api.signInUsername({ body: { username, password }, asResponse: true });
  expect((await entra("Anna_1", anna.password)).status).toBe(200);
  expect((await entra("anna_1", "una-altra-contrasenya")).status).toBe(401);
  expect((await entra("ningu", anna.password)).status).toBe(401);

  // cercar pel nom d'usuari
  const cerca = async (name: string) => (await anna.amics("/api/friends/search", { name })).dades.map((p: any) => p.username);
  expect(await cerca("la.b")).toEqual(["la.bet"]);
  // amb @ o sense; amb @, només pel nom d'usuari
  for (const v of ["@la.b", "la.bet", "@La.Bet"]) expect(await cerca(v)).toEqual(["la.bet"]);
  expect(await cerca("bet")).toEqual(["la.bet"]);
  expect(await cerca("@bet")).toEqual([]);
  // qui no es deixa trobar: només amb el nom d'usuari exacte, i sense el nom ni la foto
  for (const v of ["carl", "@carl"]) expect(await cerca(v)).toEqual([]);
  for (const v of ["carla", "@carla"]) expect((await anna.amics("/api/friends/search", { name: v })).dades).toEqual(
    [{ id: carla.id, name: "@carla", username: null, nickname: null, avatar: null, relation: "cap", common: 0, hidden: true }]);
  expect((await anna.amics("/api/friends/search", { name: "@an" })).status).toBe(400);
  expect((await anna.amics("/api/friends/request", { email: "bet@prova.cat" })).status).toBe(400);
  expect((await anna.amics("/api/friends/request", { username: "ningu" })).status).toBe(404);
  expect((await anna.amics("/api/friends/request", { username: "anna_1" })).status).toBe(400);
  expect((await anna.amics("/api/friends/request", { username: "@Carla" })).dades).toEqual({ ok: true });
  const enviada = (await anna.amics("/api/friends")).dades.sent;
  expect(enviada).toEqual([{ id: expect.any(Number), name: "@carla", to: carla.id }]);   // el nom no, que no es deixa trobar
  const [rebuda] = (await carla.amics("/api/friends")).dades.received;
  expect(rebuda).toMatchObject({ name: "Anna Nova", username: "anna_1" });
  await carla.amics(`/api/friends/requests/${rebuda.id}/accept`, {});
  // si tots dos se l'envien, ja són amics
  await anna.amics("/api/friends/request", { id: bet.id });
  expect((await bet.amics("/api/friends/request", { username: "anna_1" })).dades.friend.id).toBe(anna.id);

  // el correu dels altres no surt a cap resposta
  const respostes = [await anna.amics("/api/friends"), await anna.amics(`/api/friends/${bet.id}`), await bet.amics(`/api/friends/${anna.id}/friends`),
    await bet.amics(`/api/friends/${carla.id}`), await bet.amics("/api/friends/search", { name: "anna" })];
  for (const r of respostes) { expect(r.status).toBe(200); expect(JSON.stringify(r.dades)).not.toContain("prova.cat"); }
  expect(respostes[0]!.dades.friends.map((f: any) => f.username).sort()).toEqual(["carla", "la.bet"]);
});

test("el nom d'usuari es tria en registrar-se, i no diu si el correu ja tenia compte", async () => {
  const { respon } = await import("./server");
  let ip = 0;
  const crida = async (path: string, body: object, una = `10.0.0.${++ip}`) => {
    const r = await respon(new Request("http://localhost/app" + path, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": una, origin: "http://localhost" }, body: JSON.stringify(body) }), { timeout() {} });
    return { status: r.status, dades: (await r.json().catch(() => null)) as any };
  };
  const registra = (email: string, username?: string, mes = {}) => crida("/api/auth/sign-up/email", { name: "Nou", email, password: "una-contrasenya", ...(username === undefined ? {} : { username }), ...mes });
  const usuari = (email: string) => db.query<any, [string]>("SELECT id, username, emailVerified FROM user WHERE email = ?").get(email);
  const vella = await compte("vella");

  for (const dolent of ["ab", "amb espai", "núria"]) expect((await registra("dolent@prova.cat", dolent)).status).toBe(400);
  expect((await registra("dolent@prova.cat", "Anna_1")).status).toBe(409);   // (la del test d'abans)
  // si el registre falla per una altra cosa, el nom queda lliure
  expect((await registra("dolent@prova.cat", "dora", { password: "curta" })).status).toBe(400);
  expect(usuari("dolent@prova.cat")).toBeNull();

  // un correu nou i un que ja té compte: el mateix, també en tornar a provar el nom o en voler-hi entrar
  const [nou, vell] = [await registra("dora@prova.cat", " @Dora "), await registra("vella@prova.cat", "dora2")];
  expect([nou.status, vell.status]).toEqual([200, 200]);
  expect(Object.keys(nou.dades).sort()).toEqual(Object.keys(vell.dades).sort());
  for (const n of ["dora", "dora2"]) {
    expect((await registra(n + "@altra.cat", n)).status).toBe(409);
    expect((await crida("/api/auth/sign-in/username", { username: n, password: "una-contrasenya" })).status).toBe(403);
  }
  // fins que no es confirma el correu, el compte no el té; i el que ja existia no el rep mai
  expect(usuari("dora@prova.cat")).toMatchObject({ username: null, emailVerified: 0 });
  db.query("UPDATE user SET emailVerified = 1 WHERE email = 'dora@prova.cat'").run();
  await auth.api.signInEmail({ body: { email: "dora@prova.cat", password: "una-contrasenya" } });
  expect(usuari("dora@prova.cat").username).toBe("dora");
  await auth.api.signInEmail({ body: { email: "vella@prova.cat", password: vella.password } });
  expect(usuari("vella@prova.cat").username).toBeNull();
  // reservat vol dir que tampoc no el pot triar ningú altre, fins que caduca
  const eli = await compte("eli");
  expect((await eli.config({ username: "dora2" })).status).toBe(409);
  db.query("UPDATE usuari_reservat SET fins = 1").run();
  expect((await eli.config({ username: "dora2" })).dades.username).toBe("dora2");
  // una pàgina d'abans no l'envia: es demanarà en obrir l'app
  expect((await registra("fina@prova.cat")).status).toBe(200);
  // no se'n poden provar sense parar
  const estats = [];
  for (let i = 0; i < 41; i++) estats.push((await crida("/api/auth/sign-up/email", { username: "anna_1" }, "10.9.9.9")).status);
  expect(estats.slice(0, 40).every((s) => s === 409) && estats[40] === 429).toBe(true);
});

test("el mode nit, i la benvinguda un sol cop", async () => {
  const nou = await compte("gina");
  expect((await nou.config()).dades).toMatchObject({ appearance: null, appearanceDark: null, welcomed: false });
  for (const [k, v] of [["appearance", "gris"], ["appearanceDark", "clar"], ["appearanceDark", null]] as const) expect((await nou.config({ [k]: v })).status).toBe(400);
  expect((await nou.config({ appearance: "nit" })).dades).toMatchObject({ appearance: "nit", appearanceDark: null, welcomed: false });
  expect((await nou.config({ appearance: "sistema", appearanceDark: "nit", welcomed: true })).dades).toMatchObject({ appearance: "sistema", appearanceDark: "nit", welcomed: true });
  // desar una altra cosa no ho toca
  expect((await nou.config({ theme: "#112233" })).dades).toMatchObject({ appearanceDark: "nit", welcomed: true });
});

test("el gènere: es tria en registrar-se o a la configuració, i només el veuen els amics", async () => {
  const { respon } = await import("./server");
  const crida = async (body: object, ip: string) => (await respon(new Request("http://localhost/app/api/auth/sign-up/email", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": ip, origin: "http://localhost" }, body: JSON.stringify({ name: "Nou", password: "una-contrasenya", ...body }) }), { timeout() {} })).status;
  const genere = (email: string) => db.query<{ gender: string | null }, [string]>("SELECT gender FROM user WHERE email = ?").get(email)?.gender;
  const [maia, pau, eva] = [await compte("maia"), await compte("pau"), await compte("eva")];
  expect(await crida({ email: "g1@prova.cat", username: "genere1", gender: "x" }, "10.7.0.1")).toBe(400);
  expect(genere("g1@prova.cat")).toBeUndefined();
  expect(await crida({ email: "g1@prova.cat", username: "genere1", gender: "f" }, "10.7.0.1")).toBe(200);
  expect(genere("g1@prova.cat")).toBe("f");
  // una pàgina d'abans no l'envia; i registrar-se amb el correu d'un altre no li canvia
  expect(await crida({ email: "g2@prova.cat", username: "genere2" }, "10.7.0.2")).toBe(200);
  expect(genere("g2@prova.cat")).toBeNull();
  expect(await crida({ email: "maia@prova.cat", username: "genere3", gender: "m" }, "10.7.0.3")).toBe(200);
  expect(genere("maia@prova.cat")).toBeNull();

  expect((await maia.config()).dades.gender).toBeNull();
  for (const g of ["", "x", null, 1]) expect((await maia.config({ gender: g })).status).toBe(400);
  expect((await maia.config({ gender: "f" })).dades.gender).toBe("f");
  expect((await maia.config({ name: "Maia" })).dades).toMatchObject({ name: "Maia", gender: "f" });
  // tots els tractaments; "altres" també és una tria, i canviar una altra cosa no el toca
  for (const g of ["i", "e", "m", "altres"]) {
    expect((await maia.config({ gender: g })).dades.gender).toBe(g);
    expect((await maia.config({ name: "Maia" })).dades.gender).toBe(g);
  }
  expect((await maia.config({ gender: "x" })).dades.error).toBe("Tria com vols que parlem de tu: ella, ell, elli, elle o només el teu nom.");
  expect((await maia.config({ gender: "i" })).dades.gender).toBe("i");
  await maia.config({ username: "maia" });
  await pau.config({ username: "pau" });
  await maia.amics("/api/friends/request", { username: "pau" });
  expect((await pau.amics("/api/friends/request", { username: "maia" })).dades.friend).toEqual({ id: maia.id, name: "Maia", gender: "i" });
  expect((await pau.amics("/api/friends")).dades.friends[0].gender).toBe("i");
  expect((await pau.amics(`/api/friends/${maia.id}`)).dades.gender).toBe("i");
  expect((await eva.amics("/api/friends/search", { name: "maia" })).dades[0]).not.toHaveProperty("gender");
  expect((await eva.amics(`/api/friends/${maia.id}`)).dades).not.toHaveProperty("gender");
});
