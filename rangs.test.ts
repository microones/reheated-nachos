// bun test: el que es desa a la configuració: els rangs del calendari triats a mà i l'aspecte.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { auth, db, createUserWithTempPassword } = await import("./auth");
await import("./server");
const { friendsApi, settingsApi } = await import("./social");

async function compte(nom: string) {
  const { user, password } = await createUserWithTempPassword(`${nom}@prova.cat`, nom);
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(user.id);
  const r = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const crida = async (path: string, body?: object) => {
    const req = new Request("http://localhost" + path, { headers: { cookie }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
    const res = await (path.startsWith("/api/friends") ? friendsApi(req, path) : settingsApi(req));
    return { status: res.status, dades: (await res.json()) as any };
  };
  return { id: user.id, crida, config: (body?: object) => crida("/api/account/settings", body) };
}

test("rangs del calendari", async () => {
  const [anna, bet] = [await compte("anna"), await compte("bet")];
  db.query("INSERT INTO friendship VALUES (?, ?, 1)").run(...([anna.id, bet.id].sort() as [string, string]));
  expect((await anna.config()).dades.heatRanges).toBeNull();
  for (const dolent of [[10, 20], [1, 2, 3, 4, 5, 6, 7, 8], [10, 20, 30, 30], [20, 10, 30], [10, 10, 30], [0, 10, 20], [1.5, 2, 3], [10, 20, 1441], ["1", "2", "3"], "10,20,30", 5]) expect((await anna.config({ heatRanges: dolent })).status).toBe(400);
  expect((await anna.config({ heatRanges: [15, 40, 90] })).dades.heatRanges).toEqual([15, 40, 90]);
  // fins a vuit colors (set talls)
  expect((await anna.config({ heatRanges: [10, 20, 30, 40, 50, 60, 70] })).dades.heatRanges).toEqual([10, 20, 30, 40, 50, 60, 70]);
  expect((await anna.config({ heatRanges: [15, 40, 90] })).status).toBe(200);
  expect((await anna.config({ name: "Anna" })).dades.heatRanges).toEqual([15, 40, 90]);   // desar una altra cosa no els toca
  // els amics els veuen al perfil, si es comparteixen les estadístiques
  const perfil = async () => (await bet.crida(`/api/friends/${anna.id}`)).dades.heatRanges;
  expect(await perfil()).toEqual([15, 40, 90]);
  await anna.config({ shareStats: false });
  expect(await perfil()).toBeNull();
  expect((await anna.config({ heatRanges: null })).dades.heatRanges).toBeNull();
});

test("l'aspecte: un color per a cada mode, i el mode, són del compte", async () => {
  const carla = await compte("carla");
  expect((await carla.config()).dades).toMatchObject({ theme: "#f0302a", themeDark: null, appearance: null });
  for (const dolent of [{ themeDark: "blau" }, { themeDark: "#FFF" }, { themeDark: null }, { appearance: "auto" }, { appearance: null }, { appearance: 1 }]) expect((await carla.config(dolent)).status).toBe(400);
  expect((await carla.config({ theme: "#12306b", themeDark: "#7fb3ff" })).dades).toMatchObject({ theme: "#12306b", themeDark: "#7fb3ff", appearance: null });
  expect((await carla.config({ appearance: "fosc" })).dades).toMatchObject({ theme: "#12306b", themeDark: "#7fb3ff", appearance: "fosc" });
  await carla.config({ name: "Carla" });   // desar una altra cosa no els toca
  expect((await carla.config()).dades).toMatchObject({ themeDark: "#7fb3ff", appearance: "fosc" });
  expect((await carla.config({ themeDark: "", appearance: "sistema" })).dades).toMatchObject({ themeDark: "", appearance: "sistema" });
});
