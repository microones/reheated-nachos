// bun test: els plats fets sense connexió que es trepitgen amb un altre (solapats.ts).
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { db, createUserWithTempPassword } = await import("./auth");
const { OPERACIONS } = await import("./server");
const { sincronitza } = await import("./sincro");
const { escurca, solapat } = await import("./solapats");
const { stepsOf } = await import("./pomodoro");

const MIN = 60_000, T0 = 1_800_000_000_000;
let n = 0, u = 0;
const nouCompte = async () => (await createUserWithTempPassword(`p${++n}@exemple.cat`)).user.id;
const acc = (tipus: string, min: number, mes = {}) => ({ uid: "prova-" + String(++u).padStart(6, "0"), tipus, at: T0 + min * MIN, ...mes });
const envia = (id: string, accions: unknown[], min: number) => (sincronitza(id, { de: id, ara: T0 + min * MIN, accions }, OPERACIONS, T0 + min * MIN) as { data: any }).data;
const plats = (id: string) => db.query<any, [string]>("SELECT id, startedAt, endedAt, sessioId, previMs FROM timer WHERE userId = ? ORDER BY startedAt, id").all(id);
const minuts = (id: string) => plats(id).map((t) => [(t.startedAt - T0) / MIN, t.endedAt === null ? null : (t.endedAt - T0) / MIN]);
// un plat fet amb connexió, des d'un altre dispositiu
function ordinador(id: string, des: number, fins: number | null) {
  OPERACIONS.start(id, { food: "natxos", label: "ordinador" }, T0 + des * MIN);
  if (fins !== null) OPERACIONS.stop(id, undefined, T0 + fins * MIN);
}
const mobil = (des: number, fins: number, mes = {}) => { const s = acc("start", des, { food: "natxos", label: "mòbil", ...mes }); return [s, acc("stop", fins, { clau: "u" + s.uid })]; };

test("sense coincidències, o amb connexió, no es diu res", async () => {
  const id = await nouCompte();
  ordinador(id, 0, 10);
  expect(envia(id, mobil(10, 30), 60).solapats).toEqual([]);
  // amb connexió, encara que coincideixi (s'ha editat un altre plat)
  const b = await nouCompte(), [start, stop] = mobil(0, 20);
  envia(b, [start], 0);
  db.query("INSERT INTO timer (userId, startedAt, endedAt) VALUES (?, ?, ?)").run(b, T0 + 5 * MIN, T0 + 10 * MIN);
  expect(envia(b, [stop], 20).solapats).toEqual([]);
});

test("es trepitgen pel final, pel principi o del tot; una resposta perduda ho torna a dir", async () => {
  for (const [ordi, queda, resta] of [[[20, 50], 20, [[0, 20]]], [[-10, 5], 25, [[5, 30]]], [[-5, 40], 0, null]] as const) {
    const id = await nouCompte(), cua = mobil(0, 30);
    ordinador(id, ordi[0], ordi[1]);
    const r = envia(id, cua, 60);
    expect(r.solapats).toHaveLength(1);
    expect(r.solapats[0]).toMatchObject({ ms: (30 - queda) * MIN, queden: queda * MIN, plat: { label: "mòbil", ms: 30 * MIN }, altres: [{ label: "ordinador" }] });
    expect(envia(id, cua, 61).solapats).toEqual(r.solapats);
    const no = escurca(id, r.solapats[0].clau, T0 + 62 * MIN);
    if (!resta) { expect(no).not.toBeNull(); expect(plats(id)).toHaveLength(2); continue; }
    expect(no).toBeNull();
    expect(minuts(id)).toEqual([...resta.map((x) => [...x]), [ordi[0], ordi[1]]].sort((a, b) => a[0]! - b[0]!));
    expect(envia(id, cua, 63).solapats).toEqual([]);
  }
});

test("l'altre era al mig: el plat queda en dues parts, amb el comentari i la valoració", async () => {
  const id = await nouCompte(), [start, stop] = mobil(0, 60);
  ordinador(id, 20, 30);
  const r = envia(id, [start, stop, acc("item", 60, { ruta: `/api/timers/u${start!.uid}/comment`, cos: { comment: "hola" } })], 90);
  expect(r.solapats[0].queden).toBe(50 * MIN);
  expect(escurca(id, r.solapats[0].clau)).toBeNull();
  expect(minuts(id)).toEqual([[0, 20], [20, 30], [30, 60]]);
  const parts = plats(id).filter((t) => t.sessioId);
  expect(parts).toHaveLength(2);
  expect(db.query<any, [number]>("SELECT blocks, comment FROM sessio WHERE id = ?").get(parts[0].sessioId)).toEqual({ blocks: 0, comment: "hola" });
  expect(parts[1].previMs).toBe(20 * MIN);
});

test("un pomodoro: el bloc tallat pel mig segueix sent un sol bloc; un d'altre compte no es toca", async () => {
  const id = await nouCompte(), s = acc("start", 0, { food: "pomodoro", label: "mòbil", pomodoro: { blocks: 2, minutes: 25, breakMinutes: 5 } }), clau = "u" + s.uid;
  ordinador(id, 5, 10);
  ordinador(id, 31, 70);
  const r = envia(id, [s, acc("break", 25, { clau }), acc("block", 30, { clau }), acc("stop", 55, { clau })], 90);
  expect(r.solapats).toHaveLength(1);
  expect(r.solapats[0]).toMatchObject({ queden: 21 * MIN, plat: { ms: 50 * MIN } });
  expect(r.solapats[0].altres).toHaveLength(2);
  expect(escurca(await nouCompte(), r.solapats[0].clau)).not.toBeNull();
  expect(escurca(id, r.solapats[0].clau)).toBeNull();
  const fil = stepsOf(Number(r.solapats[0].clau.slice(1)), T0 + 90 * MIN);
  expect(fil.map((p) => [p.tipus, (p.startedAt - T0) / MIN, (p.endedAt - T0) / MIN, p.segueix])).toEqual([["bloc", 0, 5, 0], ["bloc", 10, 25, 1], ["descans", 25, 30, 0], ["bloc", 30, 31, 0]]);
});

test("amb el que encara s'escalfa a l'ordinador: compta fins ara", async () => {
  const id = await nouCompte();
  ordinador(id, 10, null);
  const r = envia(id, mobil(0, 30), 40);
  expect(r.solapats[0]).toMatchObject({ queden: 10 * MIN, altres: [{ label: "ordinador", endedAt: null }] });
  expect(escurca(id, r.solapats[0].clau, T0 + 41 * MIN)).toBeNull();
  expect(minuts(id)).toEqual([[0, 10], [10, null]]);
});

test("també es pot escurçar l'altre: només el tros que coincideix amb el de sense connexió", async () => {
  const id = await nouCompte();
  ordinador(id, 20, 50);
  ordinador(id, 55, 56);
  const { clau, altres } = envia(id, mobil(0, 30), 60).solapats[0];
  expect(altres).toEqual([expect.objectContaining({ clau: expect.stringMatching(/^t/), queden: 20 * MIN, label: "ordinador" })]);
  expect(solapat(id, clau, T0 + 61 * MIN)?.altres).toHaveLength(1);
  expect(escurca(id, altres[0].clau, T0 + 61 * MIN, "t999999")).not.toBeNull();
  expect(escurca(id, altres[0].clau, T0 + 61 * MIN, clau)).toBeNull();
  expect(minuts(id)).toEqual([[0, 30], [30, 50], [55, 56]]);
  expect(solapat(id, clau, T0 + 62 * MIN)).toBeNull();
  // del tot dins de l'altre: no en quedaria res. I el que encara s'escalfa no es toca
  const b = await nouCompte();
  ordinador(b, 5, 10);
  ordinador(b, 20, null);
  expect(envia(b, mobil(0, 30), 40).solapats[0].altres.map((a: any) => [!!a.clau, a.queden])).toEqual([[true, 0], [false, 0]]);
});

// ---- les hores canviades a mà ----
async function ambSessio() {
  const { user, password } = await createUserWithTempPassword(`h${++n}@exemple.cat`);
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(user.id);
  const { auth } = await import("./auth"), { respon } = await import("./server");
  const r = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const crida = async (path: string, body?: object) => {
    const res = await respon(new Request("http://localhost/app" + path, { headers: { cookie }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) }), { timeout() {} });
    return { status: res.status, dades: (await res.json()) as any };
  };
  return { id: user.id, prova: (b: object) => crida("/api/timers/overlap", b), resol: (b: object) => crida("/api/timers/resolve", b) };
}
test("hores a mà: desar, escurçar o esborrar, tot o res", async () => {
  const T = Date.now() - 900 * MIN;
  const nou = async () => {
    const c = await ambSessio();
    const posa = (des: number, fins: number, sessio: number | null = null) => db.query<{ id: number }, [string, number, number, number | null]>("INSERT INTO timer (userId, startedAt, endedAt, sessioId) VALUES (?, ?, ?, ?) RETURNING id").get(c.id, T + des * MIN, T + fins * MIN, sessio)!.id;
    const edita = (id: number, des: number, fins: number) => ({ ruta: `/api/timers/${id}/edit`, cos: { label: "a", startedAt: T + des * MIN, endedAt: T + fins * MIN } });
    return { ...c, posa, edita, a: posa(0, 60), b: posa(100, 160), veu: () => plats(c.id).map((t) => [(t.startedAt - T) / MIN, (t.endedAt - T) / MIN]) };
  };
  let c = await nou();
  expect((await c.prova(c.edita(c.a, 10, 70))).dades).toBeNull();
  const s = (await c.prova(c.edita(c.a, 80, 140))).dades;
  expect(s).toMatchObject({ clau: "t" + c.a, motiu: "hores", plat: { ms: 60 * MIN, blocks: null }, altres: [{ clau: "t" + c.b, coincideixen: 40 * MIN, quedenPlat: 20 * MIN, queden: 20 * MIN }] });
  expect(c.veu()).toEqual([[0, 60], [100, 160]]);   // no ha desat res
  // el que no val es diu igual que en desar
  expect((await c.prova(c.edita(c.a, 890, 1000))).status).toBe(409);
  expect((await c.prova({ ruta: "/api/timers/1/delete", cos: {} })).status).toBe(409);
  // si un pas falla, tampoc no es desen les hores
  expect((await c.resol({ edita: c.edita(c.a, 80, 140), passos: [{ clau: "t999999", respecte: "t" + c.a }] })).status).toBe(409);
  expect(c.veu()).toEqual([[0, 60], [100, 160]]);
  // tots dos sencers; després, coincidir menys (o igual) ja no es pregunta, i més, sí
  expect((await c.resol({ edita: c.edita(c.a, 80, 140), passos: [] })).status).toBe(200);
  expect(c.veu()).toEqual([[80, 140], [100, 160]]);
  expect((await c.prova(c.edita(c.a, 70, 130))).dades).toBeNull();
  expect((await c.prova(c.edita(c.a, 90, 150))).dades.altres[0].coincideixen).toBe(50 * MIN);
  // s'escurça l'altre, o el que s'edita; o s'esborra l'altre
  await c.resol({ edita: c.edita(c.a, 70, 130), passos: [{ clau: "t" + c.b, respecte: "t" + c.a }] });
  expect(c.veu()).toEqual([[70, 130], [130, 160]]);
  c = await nou();
  await c.resol({ edita: c.edita(c.a, 80, 140), passos: [{ clau: "t" + c.a, respecte: "t" + c.b }] });
  expect(c.veu()).toEqual([[80, 100], [100, 160]]);
  c = await nou();
  await c.resol({ edita: c.edita(c.a, 80, 140), passos: [{ esborra: "t" + c.b }] });
  expect(c.veu()).toEqual([[80, 140]]);
  // d'un altre compte, res
  const altre = await nou();
  expect((await altre.resol({ passos: [{ esborra: "t" + c.a }] })).status).toBe(409);
  expect(c.veu()).toEqual([[80, 140]]);
});

test("un pomodoro es dibuixa amb els descansos; editat sense connexió, es diu en sincronitzar", async () => {
  const id = await nouCompte(), s = acc("start", 0, { food: "pomodoro", label: "mòbil", pomodoro: { blocks: 2, minutes: 25, breakMinutes: 5 } }), clau = "u" + s.uid;
  envia(id, [s, acc("break", 25, { clau }), acc("block", 30, { clau }), acc("stop", 55, { clau })], 55);
  ordinador(id, 60, 80);
  const b = plats(id).at(-1).id, edita = (min: number, des: number, fins: number, label = "x") => acc("item", min, { ruta: `/api/timers/${b}/edit`, cos: { label, startedAt: T0 + des * MIN, endedAt: T0 + fins * MIN } });
  expect(envia(id, [edita(90, 60, 80, "només l'etiqueta")], 120).solapats).toEqual([]);
  const r = envia(id, [edita(100, 20, 40)], 121).solapats;
  expect(r).toHaveLength(1);
  expect(r[0]).toMatchObject({ clau: "t" + b, motiu: "hores", altres: [{ blocks: 2, coincideixen: 15 * MIN, ms: 50 * MIN }] });
  expect(r[0].altres[0].trossos.map((t: any) => [t.tipus, (t.startedAt - T0) / MIN, (t.endedAt - T0) / MIN])).toEqual([["bloc", 0, 25], ["descans", 25, 30], ["bloc", 30, 55]]);
  // amb connexió ja s'ha preguntat abans de desar
  expect(envia(id, [edita(130, 10, 40)], 130).solapats).toEqual([]);
});
