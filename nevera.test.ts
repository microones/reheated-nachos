// bun test: la nevera del rebost. Qui la mira només veu plats desbloquejats, cadascun a la seva zona, i tants cops com es vulgui.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { auth, db, createUserWithTempPassword } = await import("./auth");
const { deleteAccount, respon } = await import("./server");
const { desaPlat, plats } = await import("./menjars");

async function compte(nom: string) {
  const { user, password } = await createUserWithTempPassword(`${nom}@prova.cat`, nom);
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(user.id);
  const r = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const api = async (path: string, body?: object) => {
    const res = await respon(new Request("http://localhost/app" + path, { headers: { cookie, "content-type": "application/json" }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }), { timeout() {} });
    return { status: res.status, dades: (await res.json()) as any };
  };
  return { id: user.id, api, te: (...f: string[]) => { for (const x of f) db.query("INSERT INTO unlocked_food VALUES (?, ?, 1000)").run(user.id, x); },
    nevera: async () => (await api("/api/timers")).dades.nevera };
}
const sis = (...f: (string | null)[]) => [...f, ...Array(6 - f.length).fill(null)];
const N = (prestatges: (string | null)[] = [], porta: (string | null)[] = [], congelador: (string | null)[] = []) => ({ prestatges: sis(...prestatges), porta: sis(...porta), congelador: sis(...congelador) });

test("la nevera", async () => {
  const [anna, bet] = [await compte("anna"), await compte("bet")];
  // mentre no es toca, és buida: tot és al calaix
  expect(await anna.nevera()).toEqual(N());
  anna.te("natxos", "monster");
  expect(await anna.nevera()).toEqual(N());

  // només els desbloquejats, a la seva zona i amb els llocs que hi ha
  const bona = N([null, "natxos"]);
  for (const mal of [{}, { ...bona, porta: undefined }, { ...bona, prestatges: ["natxos"] }, { ...bona, prestatges: [...sis("natxos"), null] }, { ...bona, prestatges: "natxos" }, N(["crispetes"]), N([], ["natxos"]), N(["monster"]), N(["constructor"]), { ...bona, porta: sis(3 as any) }, { ...bona, porta: sis({} as any) }])
    expect((await anna.api("/api/timers/fridge", mal)).status).toBe(400);
  expect(await anna.nevera()).toEqual(N());
  expect(await anna.api("/api/timers/fridge", { ...bona, altra: ["x"] })).toEqual({ status: 200, dades: { nevera: bona } });

  // un mateix plat, tants cops com es vulgui
  const plena = N(Array(6).fill("natxos"), ["monster", null, "monster"]);
  expect(await anna.api("/api/timers/fridge", plena)).toEqual({ status: 200, dades: { nevera: plena } });
  expect(await anna.nevera()).toEqual(plena);
  await anna.api("/api/timers/fridge", bona);

  // un cop tocada, els nous també van al calaix
  anna.te("crispetes");
  expect(await anna.nevera()).toEqual(bona);

  // els amics la veuen si es comparteix el rebost
  const reduit = (await bet.api("/api/friends/" + anna.id)).dades;   // (de qui no és amic, només el nom i la foto)
  expect([reduit.friend, "nevera" in reduit, "rebost" in reduit]).toEqual([false, false, false]);
  db.query("INSERT INTO friendship VALUES (?, ?, 1)").run(...([anna.id, bet.id].sort() as [string, string]));
  expect((await bet.api("/api/friends/" + anna.id)).dades.nevera).toEqual(bona);
  await anna.api("/api/account/settings", { shareRebost: false });
  expect((await bet.api("/api/friends/" + anna.id)).dades).toMatchObject({ rebost: null, nevera: null });

  // si des del panell es canvia on va un plat, torna al calaix
  const p = { femeni: false, plural: true, amagat: false };
  expect(desaPlat("natxos", { ...p, lloc: "terrassa" })).toBeString();
  expect(desaPlat("natxos", { ...p, lloc: "congelador" })).toBeNull();
  expect(plats().natxos!.lloc).toBe("congelador");
  expect(desaPlat("natxos", p)).toBeNull();   // (sense dir-ho, es queda com era)
  expect(plats().natxos!.lloc).toBe("congelador");
  expect(await anna.nevera()).toEqual(N());
  expect((await anna.api("/api/timers/fridge", N([], [], ["natxos"]))).status).toBe(200);

  await deleteAccount(anna.id);
  expect(db.query("SELECT COUNT(*) AS n FROM nevera").get()).toEqual({ n: 0 });
});

test("el meu rebost: la capçalera va al costat només en pantalles horitzontals baixes", async () => {
  const codi = await Bun.file(import.meta.dir + "/public/js/rebost.js").text();
  const forma = new Function(/const formaRebost = .*/.exec(codi)![0] + "\nreturn formaRebost;")() as (ample: number, alt: number, em: number) => { estreta: boolean; senseLogo: boolean } | null;
  for (const [w, h] of [[320, 460], [390, 664], [768, 950], [1024, 694], [1366, 650], [1920, 950], [420, 400]]) expect(forma(w, h, 16)).toBeNull();
  expect(forma(640, 280, 16)).toEqual({ estreta: true, senseLogo: false });
  expect(forma(844, 330, 16)).toEqual({ estreta: false, senseLogo: false });
  expect(forma(1300, 420, 16)).toEqual({ estreta: false, senseLogo: false });
  // amb la lletra al 200 %, el logo ja no hi cap
  expect(forma(640, 280, 32)).toEqual({ estreta: true, senseLogo: true });
});
