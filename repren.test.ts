// bun test: continuar un plat que ja s'havia aturat. Passa a tenir una sessió per cada cop, amb la seva hora i el seu temps.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { db, createUserWithTempPassword } = await import("./auth");
const { OPERACIONS: O } = await import("./server");
const { activeSession, advance, planOf, reopen, stepsOf, takeBreak, nextBlock } = await import("./pomodoro");
const { sincronitza } = await import("./sincro");
const F = require("./public/fora-linia.js");
const MIN = 60_000, H = 60 * MIN, T0 = 1_700_000_000_000;
let n = 0;
const compte = async () => (await createUserWithTempPassword(`r${++n}@exemple.cat`)).user.id;
const plats = (id: string) => db.query<any, [string]>("SELECT * FROM timer WHERE userId = ? ORDER BY startedAt, id").all(id);
const sessio = (id: number) => db.query<any, [number]>("SELECT * FROM sessio WHERE id = ?").get(id);
const passos = (s: number) => stepsOf(s, T0 + 1000 * H).map((x) => [x.tipus, (x.startedAt - T0) / MIN, (x.endedAt - x.startedAt) / MIN]);

test("un cronòmetre continuat: una sessió per cop, amb el comentari i la valoració de tot el plat", async () => {
  const id = await compte();
  O.start(id, { food: "natxos", label: "x" }, T0);
  O.pause(id, false, T0 + 10 * MIN); O.pause(id, true, T0 + 15 * MIN);
  O.stop(id, undefined, T0 + 30 * MIN);   // 25 min
  const p = plats(id)[0];
  O.item(id, `/api/timers/${p.id}/comment`, { comment: "hola" }); O.item(id, `/api/timers/${p.id}/rating`, { rating: 4 });
  // continuar-lo un moment (menys de 10 segons) el deixa com era
  expect(reopen(id, "t" + p.id, T0 + H)).toBeNull();
  expect(O.stop(id, undefined, T0 + H + 5000).data).toEqual({ discarded: true });
  expect(plats(id)).toEqual([p.comment === "hola" ? p : { ...p, comment: "hola", rating: 4 }]);
  expect(db.query("SELECT * FROM sessio WHERE userId = ?").all(id)).toEqual([]);
  // de debò, dies després, i un altre cop
  expect(reopen(id, "t" + p.id, T0 + 72 * H)).toBeNull();
  const s = activeSession(id)!;
  expect(sessio(s)).toMatchObject({ blocks: 0, comment: "hola", rating: 4, label: "x" });
  expect(reopen(id, "s" + s, T0 + 72 * H)).toContain("Ja hi ha un plat");
  expect(O.item(id, `/api/sessions/${s}/edit`, { label: "z" })!.status).toBe(409);   // encara s'escalfa
  O.item(id, `/api/timers/${plats(id)[1].id}/comment`, { comment: "adeu" });
  O.stop(id, "y", T0 + 72 * H + 5 * MIN);
  expect(reopen(id, "t" + plats(id)[1].id, T0 + 80 * H)).toBeNull();
  O.stop(id, undefined, T0 + 80 * H + MIN);
  expect(passos(s)).toEqual([["bloc", 0, 25], ["bloc", 72 * 60, 5], ["bloc", 80 * 60, 1]]);
  expect(sessio(s)).toMatchObject({ comment: "adeu", rating: 4, label: "y" });
  expect(plats(id).map((x) => x.label)).toEqual(["y", "y", "y"]);
  expect(plats(id)[2].previMs).toBe(30 * MIN);
});

test("només els propis, i res que no existeixi", async () => {
  const [id, altre] = [await compte(), await compte()];
  O.start(id, {}, T0); O.stop(id, undefined, T0 + H);
  const clau = "t" + plats(id)[0].id;
  for (const c of [undefined, null, 3, "", "t", "t0", "t-1", clau + "x", "s" + clau.slice(1)]) expect(reopen(id, c, T0 + 2 * H)).toContain("No s'ha trobat");
  expect(reopen(altre, clau, T0 + 2 * H)).toContain("No s'ha trobat");
});

test("les crispetes segueixen el compte enrere", async () => {
  const id = await compte();
  O.start(id, { food: "crispetes", minutes: 30 }, T0); O.stop(id, undefined, T0 + 10 * MIN);
  expect(reopen(id, "t" + plats(id)[0].id, T0 + H)).toBeNull();
  advance(id, T0 + H + 19 * MIN); expect(plats(id)[1].overMs).toBeNull();
  advance(id, T0 + H + 20 * MIN); expect(plats(id)[1].overMs).toBe(30 * MIN);
  O.stop(id, undefined, T0 + H + 25 * MIN);
  expect(plats(id).map((t) => t.endedAt - t.startedAt)).toEqual([10 * MIN, 25 * MIN]);
});

const PLA = { blocks: 3, minutes: 25, breakMinutes: 5 };
test("pomodoro aturat a mig bloc, al descans (que encara dura o ja no) i a l'últim bloc", async () => {
  const id = await compte(); O.start(id, { food: "pomodoro", pomodoro: PLA, label: "p" }, T0);
  const s = planOf(id)!.sessioId, clau = "s" + s;
  // a mig bloc: segueix el mateix bloc, en una altra sessió
  O.stop(id, undefined, T0 + 10 * MIN);
  expect(reopen(id, clau, T0 + H)).toBeNull();
  expect(planOf(id)).toMatchObject({ blocks: 3, blockMs: 25 * MIN, done: 0, breakEndsAt: null, sessioId: s, label: "p" });
  advance(id, T0 + H + 14 * MIN); expect(takeBreak(id, T0 + H + 14 * MIN)).toBe(false);
  const d = T0 + H + 15 * MIN;
  advance(id, d); expect(takeBreak(id, d)).toBe(true);
  // al descans, i encara en queda
  O.stop(id, undefined, d + MIN);
  expect(reopen(id, clau, d + 2 * MIN)).toBeNull();
  expect(planOf(id)).toMatchObject({ done: 1, breakEndsAt: d + 5 * MIN });
  // al descans, i ja s'hauria acabat: el bloc següent
  O.stop(id, undefined, d + 3 * MIN);
  expect(reopen(id, clau, d + H)).toBeNull();
  expect(planOf(id)).toMatchObject({ done: 1, breakEndsAt: null });
  // l'últim bloc, ja amb temps de més
  advance(id, d + H + 25 * MIN); takeBreak(id, d + H + 25 * MIN); expect(nextBlock(id, d + H + 32 * MIN)).toBe(true); advance(id, d + 2 * H);
  O.stop(id, undefined, d + 2 * H);
  expect(reopen(id, clau, d + 3 * H)).toBeNull();
  expect(planOf(id)).toMatchObject({ done: 2, breakEndsAt: null });
  expect(plats(id).at(-1)).toMatchObject({ previMs: 28 * MIN, overMs: 25 * MIN });
  O.stop(id, undefined, d + 3 * H + MIN);
  expect(stepsOf(s, d + 4 * H).map((x) => [x.tipus, (x.endedAt - x.startedAt) / MIN, x.segueix])).toEqual(
    [["bloc", 10, 0], ["bloc", 15, 1], ["descans", 3, 0], ["bloc", 25, 0], ["descans", 7, 0], ["bloc", 28, 0], ["bloc", 1, 1]]);
});

test("editar l'inici i el temps de blocs i descansos, sense incoherències", async () => {
  const id = await compte(); O.start(id, { food: "pomodoro", pomodoro: PLA }, T0);
  const s = planOf(id)!.sessioId;
  advance(id, T0 + 25 * MIN); takeBreak(id, T0 + 25 * MIN); nextBlock(id, T0 + 30 * MIN); O.stop(id, undefined, T0 + 50 * MIN);
  const [b1, d1, b2] = stepsOf(s), now = T0 + 2 * H;
  const edita = (cos: object) => O.item(id, `/api/sessions/${s}/edit`, { label: "e", ...cos }, now)!;
  const abans = passos(s);
  for (const [cos, text] of [
    [{ blocks: [{ id: b1!.id, ms: 26 * MIN }] }, "\"descans 1\" comença abans que acabi \"bloc 1\""],
    [{ descansos: [{ id: d1!.id, ms: 6 * MIN }] }, "\"bloc 2\" comença abans que acabi \"descans 1\""],
    [{ blocks: [{ id: b2!.id, startedAt: T0 + 29 * MIN }] }, "\"bloc 2\" comença abans"],
    [{ blocks: [{ id: b2!.id, startedAt: T0 - H }] }, "comença abans"],
    [{ blocks: [{ id: b2!.id, ms: 3 * H }] }, "acaba en el futur"],
    [{ blocks: [{ id: b2!.id, ms: 0 }] }, "temps no és vàlid"], [{ blocks: [{ id: b2!.id, ms: 1.5 }] }, "temps no és vàlid"], [{ descansos: [{ id: d1!.id, ms: -1 }] }, "temps no és vàlid"],
    [{ blocks: [{ id: b2!.id, startedAt: "avui" }] }, "inici no és vàlida"], [{ blocks: [{ id: b2!.id, startedAt: null }] }, "inici no és vàlida"],
    [{ blocks: [{ id: 999999, ms: MIN }] }, "No s'ha trobat"], [{ blocks: [{ id: b1!.id }, { id: b1!.id }] }, "No s'ha trobat"], [{ blocks: "x" }, "no vàlides"], [{ descansos: [null] }, "no vàlides"],
  ] as const) {
    const r = edita(cos);
    expect([r.status, (r.data as any).error]).toEqual([400, expect.stringContaining(text)]);
    expect(passos(s)).toEqual(abans);
  }
  // allargar el descans movent el bloc de després
  expect(edita({ descansos: [{ id: d1!.id, ms: 10 * MIN }], blocks: [{ id: b2!.id, startedAt: T0 + 35 * MIN, ms: 40 * MIN }] }).status).toBe(200);
  expect(passos(s)).toEqual([["bloc", 0, 25], ["descans", 25, 10], ["bloc", 35, 40]]);
  // les sessions d'un altre, no
  expect(O.item(await compte(), `/api/sessions/${s}/edit`, { label: "" }, now)!.status).toBe(404);
  // un plat sol tampoc no pot acabar en el futur
  O.start(id, {}, T0 + 60 * MIN); O.stop(id, undefined, T0 + 70 * MIN);
  const p = plats(id).at(-1);
  expect(O.item(id, `/api/timers/${p.id}/edit`, { label: "", startedAt: T0, endedAt: now + H }, now)!.status).toBe(400);
  expect(O.item(id, `/api/timers/${p.id}/edit`, { label: "", startedAt: T0 + 60 * MIN, endedAt: now }, now)!.status).toBe(200);
});

test("continuat i aturat sense connexió: el dispositiu i el servidor compten igual", async () => {
  const id = await compte();
  O.start(id, { food: "crispetes", minutes: 30 }, T0); O.stop(id, undefined, T0 + 10 * MIN);
  const recent = { id: plats(id)[0].id };
  reopen(id, "t" + recent.id, T0 + H);
  const r = plats(id)[1], s = r.sessioId, clau = "t" + r.id;
  const running = { ...r, pausedMs: r.pausedMs - r.previMs };   // com el dona api/timers
  const item = { id: s, sessio: 1, blocks: 0, label: "", food: "crispetes", startedAt: T0, endedAt: T0 + 10 * MIN, ms: 10 * MIN, fil: [{ id: recent.id, tipus: "bloc", startedAt: T0, endedAt: T0 + 10 * MIN }] };
  const dades = { running, pomodoro: null, recent: [item], last: item, total: 1, totalMs: 10 * MIN };
  const e = F.aplica(dades, [], [], T0 + H + 20 * MIN);
  expect(e.dades.running.overMs).toBe(30 * MIN);
  const cua = [{ uid: "repren-aturat", tipus: "stop", at: T0 + H + 25 * MIN, clau }];
  const l = F.aplica(dades, [], cua, T0 + 2 * H).dades;
  expect([l.recent.length, l.recent[0].ms, l.recent[0].startedAt, l.totalMs, l.running]).toEqual([1, 35 * MIN, T0 + H, 35 * MIN, null]);
  advance(id, T0 + 2 * H);
  sincronitza(id, { de: id, ara: T0 + 2 * H, accions: cua }, O, T0 + 2 * H);
  expect(passos(s)).toEqual([["bloc", 0, 10], ["bloc", 60, 25]]);
});
