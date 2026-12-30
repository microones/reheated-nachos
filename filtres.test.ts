// bun test: els filtres desats (filtres.ts), i excloure etiquetes
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { auth, db, createUserWithTempPassword, DEMO_EMAIL } = await import("./auth");
const { deleteAccount, respon } = await import("./server");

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

test("desar, canviar i esborrar filtres", async () => {
  const [anna, bet] = [await compte("anna@prova.cat"), await compte("bet@prova.cat")];
  const tesi = { data: ["setmana"], etiqueta: ["tesi", ""], exclou: ["peli"], plat: ["natxos"], temps: ["10~", "~5"], estrelles: ["cap", "5"], comentari: "si", text: "100%" };
  const r = await anna.api("/api/filters", { nom: "  la   tesi ", dades: tesi, altra: 1 });
  expect(r).toEqual({ status: 201, dades: [{ id: r.dades[0].id, nom: "la tesi", dades: tesi }] });
  const id = r.dades[0].id;

  // el que no val no es desa
  for (const mal of [{}, { dades: tesi }, { nom: " ", dades: tesi }, { nom: "x".repeat(41), dades: tesi }, { nom: "a" }, { nom: "a", dades: {} }, { nom: "a", dades: [] }, { nom: "a", dades: { etiqueta: "tesi" } }, { nom: "a", dades: { etiqueta: [3] } }, { nom: "a", dades: { etiqueta: Array(51).fill("x") } }, { nom: "a", dades: { exclou: Array(51).fill("x") } }, { nom: "a", dades: { plat: Array(11).fill("natxos") } },
    { nom: "a", dades: { data: ["ahir"] } }, { nom: "a", dades: { data: ["setmana", "mes"] } }, { nom: "a", dades: { data: ["~"] } }, { nom: "a", dades: { data: ["2026-02-30~"] } }, { nom: "a", dades: { data: ["2026-02-03~2026-02-01"] } }, { nom: "a", dades: { data: ["2026-02-03~2026-02-04~"] } },
    { nom: "a", dades: { plat: ["pizza"] } }, { nom: "a", dades: { plat: [""] } }, { nom: "a", dades: { temps: ["5~1"] } }, { nom: "a", dades: { estrelles: ["6"] } }, { nom: "a", dades: { comentari: "potser" } }, { nom: "a", dades: { text: "x".repeat(101) } }, { nom: "a", dades: { altra: ["x"] } }])
    expect([JSON.stringify(mal).slice(0, 80), (await anna.api("/api/filters", mal)).status]).toEqual([JSON.stringify(mal).slice(0, 80), 400]);
  expect((await anna.api("/api/filters", { nom: "La Tesi", dades: { plat: ["natxos"] } })).status).toBe(409);
  expect((await anna.api("/api/filters")).dades).toHaveLength(1);

  // es pot canviar, amb el mateix nom o amb un altre
  const nou = { data: ["2026-01-01~2026-02-01", "2026-03-01~"], exclou: [""] };
  expect(await anna.api("/api/filters/" + id, { nom: "la tesi", dades: nou })).toEqual({ status: 200, dades: [{ id, nom: "la tesi", dades: nou }] });
  // els dels altres, ni es veuen ni es toquen
  expect((await bet.api("/api/filters")).dades).toEqual([]);
  expect((await bet.api("/api/filters/" + id, { nom: "meu", dades: nou })).status).toBe(404);
  expect((await bet.api("/api/filters/" + id + "/delete", {})).status).toBe(404);
  expect((await anna.api("/api/filters")).dades[0].nom).toBe("la tesi");

  // com a molt, vint
  for (let i = 0; i < 19; i++) expect((await anna.api("/api/filters", { nom: "f" + i, dades: { text: "x" } })).status).toBe(201);
  expect((await anna.api("/api/filters", { nom: "un més", dades: { text: "x" } })).status).toBe(400);
  expect((await anna.api("/api/filters/" + id + "/delete", {})).dades).toHaveLength(19);
  await deleteAccount(anna.id);
  expect(db.query("SELECT COUNT(*) AS n FROM filtre").get()).toEqual({ n: 0 });

  const demo = await compte(DEMO_EMAIL);
  expect((await demo.api("/api/filters", { nom: "a", dades: { text: "x" } })).status).toBe(403);
});

test("excloure etiquetes", async () => {
  const { id, api } = await compte("carla@prova.cat");
  for (const [i, l] of ["tesi", "peli", "", "Peli"].entries()) db.query("INSERT INTO timer (userId, label, food, startedAt, endedAt) VALUES (?, ?, 'natxos', ?, ?)").run(id, l, i * 1e6, i * 1e6 + 6e5);
  const etiquetes = async (q: string) => { const r = await api("/api/timers?limit=0&dir=asc&" + q); return r.dades.recent.map((t: any) => t.label); };
  expect(await etiquetes("exclou=peli")).toEqual(["tesi", "", "Peli"]);
  expect(await etiquetes("exclou=peli&exclou=")).toEqual(["tesi", "Peli"]);
  expect(await etiquetes("etiqueta=tesi&etiqueta=peli&exclou=peli")).toEqual(["tesi"]);
  expect((await api("/api/timers/all?exclou=tesi")).dades).toHaveLength(3);
  expect((await api("/api/timers?exclou=" + "x".repeat(101))).status).toBe(400);
  expect((await api("/api/timers?" + "exclou=a&".repeat(201))).status).toBe(400);
});

test("diverses etiquetes alhora", async () => {
  const { id, api } = await compte("diana@prova.cat");
  for (const [i, l] of ["física", "mates", "", "Física", "piano"].entries()) db.query("INSERT INTO timer (userId, label, food, startedAt, endedAt) VALUES (?, ?, 'natxos', ?, ?)").run(id, l, i * 1e6, i * 1e6 + 6e5);
  const etiquetes = async (...l: string[]) => { const p = new URLSearchParams(l.map((x): [string, string] => ["etiqueta", x])), r = await api("/api/timers?limit=0&dir=asc&" + p), tots = await api("/api/timers/all?" + p); expect(tots.dades).toHaveLength(r.dades.recent.length); return r.dades.recent.map((t: any) => t.label); };
  expect(await etiquetes("física", "mates")).toEqual(["física", "mates"]);
  expect(await etiquetes("mates", "")).toEqual(["mates", ""]);
  // es comparen exactes: la pàgina envia totes les variants
  expect(await etiquetes("física", "Física", "")).toEqual(["física", "", "Física"]);
  expect(await etiquetes("res")).toEqual([]);
  expect(await etiquetes(...Array.from({ length: 199 }, (_, i) => "e" + i), "piano")).toEqual(["piano"]);
  expect(await api("/api/timers?" + "etiqueta=a&".repeat(201))).toEqual({ status: 400, dades: { error: "Massa etiquetes alhora" } });
  // les altres, com sempre
  expect((await api("/api/timers?" + "plat=natxos&".repeat(11))).status).toBe(400);

  const moltes = Array.from({ length: 49 }, (_, i) => "e" + i), r = await api("/api/filters", { nom: "moltes", dades: { etiqueta: [...moltes, ""], exclou: ["piano"] } });
  expect(r).toEqual({ status: 201, dades: [{ id: r.dades[0].id, nom: "moltes", dades: { etiqueta: [...moltes, ""], exclou: ["piano"] } }] });
});
