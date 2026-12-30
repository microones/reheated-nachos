// bun test: els dibuixets que s'envien als amics que escalfen un plat.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { auth, db, createUserWithTempPassword } = await import("./auth");
const { deleteAccount } = await import("./server");
const { friendsApi, settingsApi } = await import("./social");
const { endSeries, nextBlock, startSeries, takeBreak } = await import("./pomodoro");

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
  return { id: user.id, crida, envia: async (a: string, icon: unknown, message?: unknown) => (await crida(`/api/friends/${a}/drawing`, { icon, message })).status,
    rebuts: async () => (await crida("/api/friends")).dades.drawings as { id: number; name: string; gender: string | null; icon: string; message: string; sentAt: number }[] };
}
const amics = (a: string, b: string) => db.query("INSERT INTO friendship VALUES (?, ?, 1)").run(...([a, b].sort() as [string, string]));
const escalfa = (id: string) => db.query("INSERT INTO timer (userId, startedAt, food) VALUES (?, ?, 'natxos')").run(id, Date.now() - 60_000);
const faUnaHora = () => db.query("UPDATE drawing SET sentAt = sentAt - 3600001").run();

test("dibuixets", async () => {
  const [anna, bet, carla] = [await compte("anna"), await compte("bet"), await compte("carla")];
  amics(anna.id, bet.id); amics(bet.id, carla.id);

  // només a amics que escalfen (i que ho comparteixen), i només els dibuixos que hi ha
  expect(await anna.envia(bet.id, "flama")).toBe(409);
  escalfa(bet.id); escalfa(carla.id); escalfa(anna.id);
  expect(await anna.envia(carla.id, "flama")).toBe(404);
  expect(await anna.envia(anna.id, "flama")).toBe(404);
  for (const dolent of ["gat-malvat", "../index", "", null, 3]) expect(await anna.envia(bet.id, dolent)).toBe(400);
  expect(await anna.envia(bet.id, "flama", { a: 1 })).toBe(400);
  expect(await anna.envia(bet.id, "flama", "x".repeat(20_001))).toBe(400);
  await bet.crida("/api/account/settings", { shareLive: false });
  expect(await anna.envia(bet.id, "flama")).toBe(409);
  await bet.crida("/api/account/settings", { shareLive: true });

  // amb el mode no molestar no se n'hi poden enviar, i els amics ho veuen; desar una altra cosa no el treu
  expect((await bet.crida("/api/account/settings", { dnd: true })).dades.dnd).toBe(true);
  expect((await bet.crida("/api/account/settings", { name: "bet" })).dades.dnd).toBe(true);
  expect((await bet.crida("/api/friends")).dades.dnd).toBe(true);
  expect((await anna.crida("/api/friends")).dades).toMatchObject({ dnd: false, friends: [{ id: bet.id, dnd: true }] });
  expect(await anna.envia(bet.id, "flama")).toBe(409);
  await bet.crida("/api/account/settings", { dnd: false });
  expect((await bet.crida("/api/friends")).dades.dnd).toBe(false);
  // només val per al plat en marxa: en acabar-lo es desactiva sol, i el següent comença sense
  await bet.crida("/api/account/settings", { dnd: true });
  db.query("UPDATE timer SET endedAt = ? WHERE userId = ? AND endedAt IS NULL").run(Date.now(), bet.id);
  expect((await anna.crida("/api/friends")).dades.friends[0].dnd).toBe(false);
  expect((await bet.crida("/api/account/settings", { dnd: true })).dades.dnd).toBe(false);   // sense cap plat, no s'activa
  // al tomàquet, aguanta el descans i el bloc següent, fins que s'acaba la sessió
  const ara = Date.now(), MINUT = 60_000;
  startSeries(bet.id, { blocks: 2, blockMs: 5 * MINUT, breakMs: MINUT }, "", "pomodoro", ara - 5 * MINUT);
  expect((await bet.crida("/api/account/settings", { dnd: true })).dades.dnd).toBe(true);
  takeBreak(bet.id, ara);
  expect(db.query("SELECT id FROM timer WHERE userId = ? AND endedAt IS NULL").get(bet.id)).toBeNull();
  expect((await anna.crida("/api/friends")).dades.friends[0].dnd).toBe(true);
  nextBlock(bet.id, ara + MINUT);
  expect((await anna.crida("/api/friends")).dades.friends[0].dnd).toBe(true);
  db.query("UPDATE timer SET endedAt = ? WHERE userId = ? AND endedAt IS NULL").run(ara + 2 * MINUT, bet.id);
  endSeries(bet.id);
  escalfa(bet.id);
  expect((await anna.crida("/api/friends")).dades.friends[0].dnd).toBe(false);

  // quan ha acabat el darrer plat (per endreçar els actius), només si comparteix les estadístiques
  expect((await anna.crida("/api/friends")).dades.friends[0].lastAt).toBe(ara + 2 * MINUT);
  await bet.crida("/api/account/settings", { shareStats: false });
  expect((await anna.crida("/api/friends")).dades.friends[0].lastAt).toBeNull();
  await bet.crida("/api/account/settings", { shareStats: true });

  // el missatge arriba tal com és (la pàgina el posa com a text), sense caràcters de control ni que girin el text
  const html = "<img src=x onerror=alert(1)>\n'); DROP TABLE drawing;--";
  expect(await anna.envia(bet.id, "cor-verd", `  ${html}\u0000\u202e  `)).toBe(200);
  expect(await bet.rebuts()).toEqual([{ id: expect.any(Number), name: "anna", gender: null, icon: "cor-verd", message: html, sentAt: expect.any(Number) }]);

  // un per hora a cada amic, encara que ja l'hagi vist; els altres no hi compten
  expect(await anna.envia(bet.id, "flama")).toBe(409);
  expect((await anna.crida("/api/friends")).dades.friends[0].drawingWait).toBeGreaterThan(3_590_000);
  expect(await carla.envia(bet.id, "gat-bracos")).toBe(200);
  await bet.crida(`/api/friends/${anna.id}/nickname`, { nickname: "Anneta" });
  expect((await bet.rebuts()).map((d) => [d.name, d.icon, !!d.message])).toEqual([["carla", "gat-bracos", false], ["Anneta", "cor-verd", true]]);
  const [, primer] = await bet.rebuts();
  expect((await anna.crida(`/api/friends/drawings/${primer!.id}/seen`, {})).status).toBe(404);   // només qui el rep
  expect((await bet.crida(`/api/friends/drawings/${primer!.id}/seen`, {})).status).toBe(200);
  expect(await bet.rebuts()).toHaveLength(1);
  // tancat, es queda a l'historial, fins que s'esborra (llavors el missatge ja no hi és, però encara compta per a l'hora)
  const historial = async () => (await bet.crida("/api/friends/drawings")).dades as { drawings: { id: number; name: string; message: string }[]; more: boolean };
  expect((await historial()).drawings.map((d) => [d.name, d.message])).toEqual([["carla", ""], ["Anneta", html]]);
  expect((await anna.crida("/api/friends/drawings")).dades).toEqual({ drawings: [], more: false });   // només qui el rep
  expect((await anna.crida(`/api/friends/drawings/${primer!.id}/delete`, {})).status).toBe(404);
  expect((await bet.crida(`/api/friends/drawings/${primer!.id}/delete`, {})).status).toBe(200);
  expect((await bet.crida(`/api/friends/drawings/${primer!.id}/delete`, {})).status).toBe(404);
  expect((await historial()).drawings.map((d) => d.name)).toEqual(["carla"]);
  expect(db.query("SELECT message FROM drawing WHERE id = ?").get(primer!.id)).toEqual({ message: "" });
  expect(await anna.envia(bet.id, "flama")).toBe(409);
  faUnaHora();
  expect(await anna.envia(bet.id, "flama", "x".repeat(20_000))).toBe(200);
  expect(db.query("SELECT id FROM drawing WHERE id = ?").get(primer!.id)).toBeNull();   // l'esborrat ja no cal

  // obrir-los sols en un pop-up: apagat per defecte, i desar una altra cosa no ho toca
  const popup = async () => (await bet.crida("/api/friends")).dades.drawingPopup;
  expect(await popup()).toBe(false);
  expect((await bet.crida("/api/account/settings", { drawingPopup: true })).dades.drawingPopup).toBe(true);
  expect((await bet.crida("/api/account/settings", { name: "bet", drawingPopup: "no" })).dades.drawingPopup).toBe(true);
  expect(await popup()).toBe(true);
  expect(await bet.rebuts()).toHaveLength(2);

  // en deixar de ser amics, o en eliminar el compte, desapareixen
  await bet.crida(`/api/friends/${anna.id}/remove`, {});
  expect((await bet.rebuts()).map((d) => d.name)).toEqual(["carla"]);
  deleteAccount(carla.id);
  expect(await bet.rebuts()).toEqual([]);
});
