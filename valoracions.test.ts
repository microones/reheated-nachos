// bun test: les valoracions a les gràfiques (només les pròpies) i les estadístiques avançades
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { auth, db, createUserWithTempPassword } = await import("./auth");
const { respon } = await import("./server");

async function compte(correu: string) {
  const { user, password } = await createUserWithTempPassword(correu, "Prova");
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(user.id);
  const r = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  return { id: user.id, api: async (path: string, body?: object) => {
    const res = await respon(new Request("http://localhost/app" + path, { headers: { cookie, "content-type": "application/json" }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }), { timeout() {} });
    return { status: res.status, dades: (await res.json()) as any };
  } };
}

test("valoracions i estadístiques avançades", async () => {
  const [anna, bet] = [await compte("anna@prova.cat"), await compte("bet@prova.cat")];
  // un plat sol, un sense valorar i una sessió de dos blocs
  const plat = db.query<{ id: number }, [string, string, number, number, number | null]>("INSERT INTO timer (userId, label, food, startedAt, endedAt, sessioId) VALUES (?, ?, 'natxos', ?, ?, ?) RETURNING id");
  const sol = plat.get(anna.id, "sol", 1e6, 2e6, null)!.id;
  plat.get(anna.id, "res", 3e6, 4e6, null);
  const s = db.query<{ id: number }, [string]>("INSERT INTO sessio (userId, label, food, blocks, blockMs, breakMs) VALUES (?, 'sessió', 'pomodoro', 2, 1e6, 0) RETURNING id").get(anna.id)!.id;
  plat.get(anna.id, "sessió", 5e6, 6e6, s); plat.get(anna.id, "sessió", 7e6, 8e6, s);
  expect((await anna.api(`/api/timers/${sol}/rating`, { rating: 4 })).status).toBe(200);
  expect((await anna.api(`/api/sessions/${s}/rating`, { rating: 5 })).status).toBe(200);
  const tots = async (q = "") => (await anna.api("/api/timers/all" + q)).dades.map((t: any) => [t.label, t.rating]);
  expect(await tots()).toEqual([["sol", 4], ["res", null], ["sessió", 5], ["sessió", 5]]);
  expect(await tots("?estrelles=5")).toEqual([["sessió", 5], ["sessió", 5]]);

  // les avançades: cap fins que s'afegeixen, i no toquen les altres
  expect((await anna.api("/api/account/settings")).dades).toMatchObject({ hiddenCharts: ["plats", "etiquetes"], advancedCharts: [] });
  expect((await anna.api("/api/account/settings", { advancedCharts: ["evolucio", "mitjanes"] })).dades).toMatchObject({ hiddenCharts: ["plats", "etiquetes"], advancedCharts: ["mitjanes", "evolucio"] });
  expect((await anna.api("/api/account/settings", { hiddenCharts: ["valoracions"] })).dades).toMatchObject({ hiddenCharts: ["valoracions"], advancedCharts: ["mitjanes", "evolucio"] });
  for (const mal of [["temps"], "mitjanes", [1]]) expect((await anna.api("/api/account/settings", { advancedCharts: mal })).status).toBe(400);
  expect((await anna.api("/api/account/settings", { hiddenCharts: ["mitjanes"] })).status).toBe(400);
  expect((await anna.api("/api/account/settings", { advancedCharts: [] })).dades.advancedCharts).toEqual([]);

  // els amics no en saben res
  await anna.api("/api/account/settings", { advancedCharts: ["mitjanes"] });
  db.query("INSERT INTO friendship (userA, userB, createdAt) VALUES (?, ?, 1)").run(...[anna.id, bet.id].sort() as [string, string]);
  const r = await bet.api("/api/friends/" + anna.id);
  expect(r.dades.timers).toHaveLength(4);
  expect(JSON.stringify(r.dades)).not.toMatch(/rating|advancedCharts|mitjanes/);
});
