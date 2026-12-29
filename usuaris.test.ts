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
  return { id: user.id, password, amics: crida(friendsApi), config: (body?: object) => crida(settingsApi)("/api/account/settings", body) };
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
