// bun test: la sincronització i el mode sense internet, amb una base de dades a la memòria.
// La prova principal compara el que calcula el dispositiu (public/fora-linia.js) amb el que desa el servidor.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { db, createUserWithTempPassword } = await import("./auth");
const { OPERACIONS } = await import("./server");
const { sincronitza, MAX_AGE } = await import("./sincro");
const { advance, planOf } = await import("./pomodoro");
const F = require("./public/fora-linia.js");

const MIN = 60_000, T0 = 1_800_000_000_000;
let n = 0;
const nouCompte = async () => (await createUserWithTempPassword(`p${++n}@exemple.cat`)).user.id;
let u = 0;
const acc = (tipus: string, at: number, mes = {}) => ({ uid: "prova-" + String(++u).padStart(6, "0"), tipus, at, ...mes });
const envia = (id: string, accions: unknown[], now: number, ara = now) => sincronitza(id, { de: id, ara, accions }, OPERACIONS, now) as { status: number; data: any };
const plats = (id: string) => db.query<any, [string]>("SELECT id, label, food, startedAt, endedAt, pausedAt, pausedMs, targetMs, overMs, sessioId FROM timer WHERE userId = ? ORDER BY startedAt, id").all(id);
const estat = (id: string, now: number) => { advance(id, now); return { running: plats(id).find((t) => t.endedAt === null) ?? null, pomodoro: planOf(id) ?? null }; };

test("un plat fet sense connexió es desa amb les pauses, una sola vegada", async () => {
  const id = await nouCompte(), s = acc("start", T0, { food: "natxos", label: "x" }), clau = "u" + s.uid;
  const cua = [s, acc("pause", T0 + 10 * MIN, { clau }), acc("resume", T0 + 15 * MIN, { clau }), acc("stop", T0 + 30 * MIN, { clau })];
  const r = envia(id, cua, T0 + 90 * MIN);
  expect(r.data.resultats.every((x: any) => x.ok)).toBe(true);
  expect(envia(id, cua, T0 + 91 * MIN).data.resultats.every((x: any) => x.repetida)).toBe(true);
  expect(plats(id)).toHaveLength(1);
  expect(plats(id)[0].endedAt - plats(id)[0].startedAt).toBe(25 * MIN);
  expect(plats(id)[0].label).toBe("x");
});

test("una resposta perduda a mig camí: la tanda següent repeteix les d'abans i n'afegeix", async () => {
  const id = await nouCompte(), s = acc("start", T0, { food: "natxos" }), clau = "u" + s.uid;
  envia(id, [s], T0 + 100);
  envia(id, [s, acc("stop", T0 + 5 * MIN, { clau })], T0 + 6 * MIN);
  expect(plats(id).map((t) => t.endedAt - t.startedAt)).toEqual([5 * MIN]);
});

test("rellotge del mòbil dues hores avançat o endarrerit: les hores es corregeixen", async () => {
  for (const error of [2 * 60 * MIN, -2 * 60 * MIN]) {
    const id = await nouCompte(), s = acc("start", T0 + error, { food: "natxos" });
    envia(id, [s, acc("stop", T0 + 20 * MIN + error, { clau: "u" + s.uid })], T0 + 30 * MIN, T0 + 30 * MIN + error);
    expect(plats(id)[0]).toMatchObject({ startedAt: T0, endedAt: T0 + 20 * MIN });
  }
});

test("res del futur ni massa vell, i un altre compte no s'hi barreja", async () => {
  const id = await nouCompte(), s = acc("start", T0 + 60 * MIN, { food: "natxos" });
  envia(id, [s], T0);
  expect(plats(id)[0].startedAt).toBe(T0);
  const b = await nouCompte();
  expect(envia(b, [acc("start", T0 - MAX_AGE - 1, { food: "natxos" })], T0).data.resultats[0].ok).toBe(false);
  expect(sincronitza(b, { de: id, ara: T0, accions: [] }, OPERACIONS, T0).status).toBe(409);
  expect(envia(b, [{ uid: "curt", tipus: "start", at: 1 }], T0).status).toBe(400);
});

test("dos plats alhora: el del servidor continua i el del mòbil es desa sencer", async () => {
  for (const altre of [{ food: "natxos", label: "ordinador" }, { food: "pomodoro", label: "ordinador", pomodoro: { blocks: 3, minutes: 60, breakMinutes: 5 } }]) {
    const id = await nouCompte();
    envia(id, [acc("start", T0 + 5 * MIN, altre)], T0 + 5 * MIN);
    const abans = estat(id, T0 + 6 * MIN);
    const r = envia(id, [acc("start", T0, { food: "natxos", label: "mobil" })], T0 + 30 * MIN);
    expect(r.data.desats).toBe(1);
    const e = estat(id, T0 + 30 * MIN);
    expect(e.running).toEqual(abans.running);
    expect(e.pomodoro).toEqual(abans.pomodoro);
    const mobil = plats(id).find((t) => t.label === "mobil");
    expect(mobil.endedAt - mobil.startedAt).toBe(30 * MIN);
  }
});

test("començar amb connexió quan ja n'hi ha un: error, i res no canvia", async () => {
  const id = await nouCompte();
  envia(id, [acc("start", T0, { food: "natxos" })], T0);
  expect(envia(id, [acc("start", T0 + MIN, { food: "natxos" })], T0 + MIN).data.resultats[0].ok).toBe(false);
  expect(plats(id)).toHaveLength(1);
});

test("aturat a l'ordinador mentre el mòbil no tenia connexió: el que arriba del mòbil no toca el plat nou", async () => {
  const id = await nouCompte(), a = acc("start", T0, { food: "natxos" });
  envia(id, [a], T0);
  envia(id, [acc("stop", T0 + 10 * MIN)], T0 + 10 * MIN);
  envia(id, [acc("start", T0 + 11 * MIN, { food: "natxos", label: "nou" })], T0 + 11 * MIN);
  const r = envia(id, [acc("stop", T0 + 12 * MIN, { clau: "u" + a.uid })], T0 + 20 * MIN);
  expect(r.data.resultats[0].ok).toBe(false);
  expect(estat(id, T0 + 20 * MIN).running.label).toBe("nou");
});

test("valorar i comentar un plat que encara era només al mòbil", async () => {
  const id = await nouCompte(), s = acc("start", T0, { food: "natxos" });
  const r = envia(id, [s, acc("stop", T0 + 5 * MIN, { clau: "u" + s.uid }), acc("item", T0 + 6 * MIN, { ruta: `/api/timers/u${s.uid}/rating`, cos: { rating: 4 } })], T0 + 7 * MIN);
  expect(r.data.resultats[2].data.rating).toBe(4);
});

// el dispositiu i el servidor han d'arribar sempre al mateix, facin el que facin i arribi quan arribi
test("mil sèries d'accions a l'atzar: el mòbil i el servidor coincideixen", async () => {
  let llavor = 7;
  const atzar = (k: number) => (llavor = (llavor * 1103515245 + 12345) % 2147483648) % k;
  const id = await nouCompte();
  let t = T0;
  for (let volta = 0; volta < 1000; volta++) {
    db.exec("DELETE FROM pomodoro; DELETE FROM timer; DELETE FROM sessio;");
    t += 10_000 * MIN;
    const menes = [{ food: "natxos" }, { food: "crispetes", minutes: 1 + atzar(20) }, { food: "pomodoro", pomodoro: { blocks: 1 + atzar(4), minutes: 1 + atzar(15), breakMinutes: atzar(6) } }];
    const s = acc("start", t, { ...menes[atzar(3)], label: "a" });
    // la meitat de les vegades el plat ja es va començar amb connexió, i mentrestant algú el mira (el servidor avança)
    const enLinia = atzar(2) === 0;
    if (enLinia) envia(id, [s], t);
    const base = enLinia ? estat(id, t) : { running: null, pomodoro: null };
    const cua: any[] = enLinia ? [] : [s];
    let ara = t;
    for (let k = 0; k < 6; k++) {
      ara += 5_000 + atzar(12 * MIN);
      const e = F.repeteix(base, cua, ara), clau = F.clauDe(e);
      if (!clau) break;
      const poden = e.running ? [e.running.pausedAt ? "resume" : "pause", "stop", "label", ...(e.running.overMs != null && e.pomodoro && e.pomodoro.done + 1 < e.pomodoro.blocks ? ["break", "break"] : [])]
        : ["block", "block", "stop", "label"];
      const tipus = poden[atzar(poden.length)]!;
      cua.push(acc(tipus, ara, { clau, ...(tipus === "label" ? { label: "l" + k } : {}) }));
    }
    ara += atzar(20 * MIN);
    if (enLinia && atzar(2)) advance(id, t + atzar(ara - t));
    const local = F.repeteix(base, cua, ara);
    const r = envia(id, cua, ara);
    const real = estat(id, ara);
    const net = (e: any) => ({ marxa: e.running && [e.running.label, e.running.startedAt, e.running.pausedAt, e.running.pausedMs, e.running.overMs], serie: e.pomodoro && [e.pomodoro.done, e.pomodoro.breakEndsAt] });
    const info = JSON.stringify({ volta, enLinia, s, cua: cua.map((a) => [a.tipus, (a.at - t) / 1000]), ara: (ara - t) / 1000, r: r.data.resultats.map((x: any) => x.error ?? 1) });
    expect([info, net(local)]).toEqual([info, net(real)]);
    const temps = (l: any[]) => l.map((f) => [f.startedAt, f.endedAt]).sort((a, b) => a[0] - b[0]);
    // els blocs que ja eren al servidor i el dispositiu torna a comptar surten iguals
    expect([info, temps(local.fets.filter((f: any) => !f.descans))]).toEqual([info, temps(plats(id).filter((p) => p.endedAt !== null))]);
    // i els descansos també (el que encara dura, al servidor porta el final que havia de tenir). Si no en queda cap bloc, no hi ha sessió
    const dura = local.pomodoro?.breakEndsAt;
    const descansos = db.query<any, []>("SELECT startedAt, endedAt FROM descans WHERE sessioId IN (SELECT id FROM sessio)").all();
    if (descansos.length || plats(id).length) expect([info, temps(local.fets.filter((f: any) => f.descans).map((f: any) => ({ ...f, endedAt: f.endedAt ?? dura })))]).toEqual([info, temps(descansos)]);
  }
});

test("el guió de la notificació: el bloc arriba al seu temps, sona i segueix; el descans, també", () => {
  const s = acc("start", T0, { food: "pomodoro", label: "x", pomodoro: { blocks: 2, minutes: 25, breakMinutes: 5 } }), clau = "u" + s.uid;
  const fases = (cua: any[], ara: number) => F.guio(F.repeteix({}, cua, ara), ara).map((f: any) => [f.des - T0, f.so, f.rellotge, f.botons.map((b: any) => b.text).join(" ")]);
  expect(fases([s], T0 + MIN)).toEqual([[MIN, null, "avall", "pausa atura"], [25 * MIN, "acabat", "amunt", "pausa descans atura"]]);
  expect(fases([s, acc("break", T0 + 27 * MIN, { clau })], T0 + 27 * MIN)).toEqual([[27 * MIN, null, "avall", "atura"], [32 * MIN, "ding", "amunt", "escalfa atura"]]);
  expect(fases([s, acc("break", T0 + 27 * MIN, { clau })], T0 + 40 * MIN)).toEqual([[40 * MIN, null, "amunt", "escalfa atura"]]);
  expect(fases([s, acc("break", T0 + 27 * MIN, { clau }), acc("block", T0 + 40 * MIN, { clau })], T0 + 40 * MIN)).toEqual([[40 * MIN, null, "avall", "pausa atura"], [65 * MIN, "acabat", "amunt", "pausa atura"]]);
});

test("la notificació: el títol és l'etiqueta, i la barra té un tros per bloc i per descans", () => {
  const s = acc("start", T0, { food: "pomodoro", label: "física", pomodoro: { blocks: 2, minutes: 25, breakMinutes: 5 } }), clau = "u" + s.uid;
  const fases = (cua: any[], ara: number) => F.guio(F.repeteix({}, cua, ara), ara).map((f: any) => [f.titol, f.text, f.barra && f.barra.fet / MIN, f.barra?.corre]);
  const T = [25 * MIN, 5 * MIN, 25 * MIN];
  expect(F.guio(F.repeteix({}, [s], T0 + MIN), T0 + MIN)[0].barra.trossos).toEqual(T);
  expect(fases([s], T0 + 10 * MIN)).toEqual([["física", "tomàquet | bloc 1 de 2", 10, true], ["física", "tomàquet | bloc 1 de 2 | temps de més", 25, false]]);
  expect(fases([s, acc("pause", T0 + 10 * MIN, { clau })], T0 + 12 * MIN)).toEqual([["física", "en pausa | queden 15:00 | bloc 1 de 2", 10, false]]);
  expect(fases([s, acc("break", T0 + 27 * MIN, { clau })], T0 + 28 * MIN)).toEqual([["descans", "després, bloc 2 de 2 | física", 26, true], ["descans", "després, bloc 2 de 2 | temps de més | física", 30, false]]);
  expect(fases([s, acc("break", T0 + 27 * MIN, { clau }), acc("block", T0 + 40 * MIN, { clau })], T0 + 40 * MIN)).toEqual([["física", "tomàquet | bloc 2 de 2", 30, true], ["física", "tomàquet | bloc 2 de 2 | temps de més", 55, false]]);
  const n = acc("start", T0, { food: "natxos" });
  expect(fases([n], T0 + MIN)).toEqual([["natxos", "escalfant", null, undefined]]);
  expect(fases([n, acc("pause", T0 + 3 * MIN, { clau: "u" + n.uid })], T0 + 4 * MIN)).toEqual([["natxos", "en pausa | 3:00", null, undefined]]);
  // amb el rellotge del mòbil 3 segons endarrerit, la barra comença a zero (l'app no accepta un guió amb una de negativa)
  for (const cua of [[s], [acc("start", T0, { food: "crispetes", minutes: 5 })]]) expect(F.guio(F.repeteix({}, cua, T0), T0 - 3000)[0].barra.fet).toBe(0);
  const c = F.guio(F.repeteix({}, [acc("start", T0, { food: "crispetes", minutes: 5 })], T0 + MIN), T0 + MIN)[0];
  expect([c.barra, c.botons[0].congelat.text]).toEqual([{ trossos: [5 * MIN], fet: MIN, corre: true }, "en pausa | queden {t}"]);
});

test("corregir sense connexió el temps d'un bloc: el dispositiu i el servidor el sumen igual", async () => {
  const id = await nouCompte(), s = acc("start", T0, { food: "pomodoro", pomodoro: { blocks: 1, minutes: 25, breakMinutes: 0 } });
  envia(id, [s, acc("stop", T0 + 30 * MIN, { clau: "u" + s.uid })], T0 + 30 * MIN);
  const b = plats(id)[0], ruta = `/api/sessions/${b.sessioId}/edit`;
  const t = { id: b.sessioId, sessio: 1, label: "", food: "pomodoro", startedAt: T0, endedAt: b.endedAt, ms: 30 * MIN, fil: [{ id: b.id, tipus: "bloc", startedAt: T0, endedAt: b.endedAt }] };
  const canvi = acc("item", T0 + 40 * MIN, { ruta, cos: { label: "nou", blocks: [{ id: b.id, ms: 20 * MIN }] } });
  const r = F.aplica({ running: null, pomodoro: null, recent: [t], last: t, total: 1, totalMs: 30 * MIN }, [{ id: b.id, sessioId: b.sessioId, label: "", startedAt: T0, endedAt: b.endedAt }], [canvi], T0 + 40 * MIN);
  expect([r.dades.recent[0].ms, r.dades.recent[0].label, r.dades.last.ms, r.dades.totalMs, r.tots[0].endedAt - T0]).toEqual([20 * MIN, "nou", 20 * MIN, 20 * MIN, 20 * MIN]);
  const servidor = envia(id, [canvi], T0 + 41 * MIN).data.resultats[0].data;
  expect([servidor.ms, servidor.label]).toEqual([20 * MIN, "nou"]);
});

test("les crispetes arriben al seu temps, sonen i segueixen fins que s'aturen", async () => {
  const id = await nouCompte(), s = acc("start", T0, { food: "crispetes", minutes: 5 }), clau = "u" + s.uid;
  envia(id, [s], T0);
  expect(estat(id, T0 + 4 * MIN).running.overMs).toBe(null);
  expect(estat(id, T0 + 60 * MIN).running.overMs).toBe(5 * MIN);
  const f = F.guio(F.repeteix({}, [s], T0 + MIN), T0 + MIN).map((x: any) => [x.des - T0, x.so, x.rellotge, x.base - T0, x.botons.map((b: any) => b.text).join(" ")]);
  expect(f).toEqual([[MIN, null, "avall", 5 * MIN, "pausa atura"], [5 * MIN, "acabat", "amunt", 5 * MIN, "pausa atura"]]);
  // (go-on: d'una pàgina d'abans; no fa res ni atura la tanda)
  expect(envia(id, [acc("go-on", T0 + 61 * MIN, { clau }), acc("stop", T0 + 62 * MIN, { clau })], T0 + 62 * MIN).data.resultats.map((x: any) => x.ok)).toEqual([true, true]);
  expect(plats(id).map((t) => t.endedAt - t.startedAt)).toEqual([62 * MIN]);
});

test("en pausa sense connexió abans d'hora, i el servidor ja hi comptava temps de més", async () => {
  const id = await nouCompte(), s = acc("start", T0, { food: "crispetes", minutes: 5 }), clau = "u" + s.uid;
  envia(id, [s], T0);
  estat(id, T0 + 10 * MIN);
  envia(id, [acc("pause", T0 + 3 * MIN, { clau })], T0 + 11 * MIN);
  expect(estat(id, T0 + 12 * MIN).running).toMatchObject({ pausedAt: T0 + 3 * MIN, overMs: null });
});
