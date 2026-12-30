// bun test: els plats de temporada. Quins dies hi són ho decideix el rellotge del servidor, mai el del dispositiu.
import { expect, setSystemTime, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
process.env.TEMPORADA_PROVA = "";
const { db, createUserWithTempPassword } = await import("./auth");
const { OPERACIONS } = await import("./server");
const { sincronitza } = await import("./sincro");
const { desaPlat, desaTemporada, disponible, esborraTemporada, posaTemporada, temporada, temporades } = await import("./menjars");
const MIN = 60_000, ms = (s: string) => Date.parse(s);

test("els dies, amb l'hora de Barcelona i tots dos inclosos", () => {
  const casos: [string, string, boolean][] = [
    ["raim", "2026-12-30T23:59:59+01:00", false], ["raim", "2026-12-31T00:00:00+01:00", true],
    ["raim", "2027-01-01T23:59:59+01:00", true], ["raim", "2027-01-02T00:00:00+01:00", false],
    ["monster", "2027-01-06T23:59:59+01:00", false], ["monster", "2027-01-07T00:00:00+01:00", true],
    ["monster", "2027-01-25T23:59:59+01:00", true], ["monster", "2027-01-26T00:00:00+01:00", false],
    ["monster", "2027-06-01T00:00:00+02:00", true], ["monster", "2027-06-26T00:00:00+02:00", false],
    ["natxos", "2027-08-01T00:00:00Z", true], ["constructor", "2027-01-01T00:00:00Z", false],
  ];
  for (const [plat, quan, hiEs] of casos) expect([plat, quan, disponible(plat, ms(quan))]).toEqual([plat, quan, hiEs]);
  expect(temporada(ms("2027-01-01T22:00:00+01:00"))).toEqual({ plats: ["raim"], queden: 120 * MIN, noms: { raim: "cap d'any", monster: "exàmens finals" }, formes: expect.objectContaining({ natxos: { femeni: false, plural: true }, crispetes: { femeni: true, plural: true }, raim: { femeni: false, plural: false } }), llocs: { natxos: "prestatges", pomodoro: "prestatges", crispetes: "prestatges", raim: "prestatges", monster: "porta" }, amagats: [] });
  expect(temporada(ms("2027-03-28T00:00:00+01:00")).queden).toBe(23 * 60 * MIN);   // canvi d'hora
});

let n = 0;
const compte = async () => (await createUserWithTempPassword(`t${++n}@exemple.cat`)).user.id;
const plats = (id: string) => db.query<any, [string]>("SELECT food, startedAt, endedAt, targetMs, sessioId FROM timer WHERE userId = ?").all(id);
const PLA = { blocks: 2, minutes: 25, breakMinutes: 5 };

test("es pot escalfar de les tres maneres, només en temporada", async () => {
  const dins = ms("2026-12-31T12:00:00+01:00"), fora = ms("2027-02-01T12:00:00+01:00");
  try {
    for (const [mode, status] of [[{}, 201], [{ minutes: 10 }, 201], [{ pomodoro: PLA }, 201], [{ minutes: 10, pomodoro: PLA }, 400], [{ minutes: 0 }, 400], [{ pomodoro: {} }, 400]] as const) {
      const id = await compte();
      setSystemTime(dins);
      expect(OPERACIONS.start(id, { food: "raim", ...mode }, dins).status).toBe(status);
      expect(plats(id).length).toBe(status === 201 ? 1 : 0);
      if (status === 201) expect(plats(id)[0]).toMatchObject({ food: "raim", targetMs: "minutes" in mode ? 10 * MIN : null });
      expect(!!plats(id)[0]?.sessioId).toBe(status === 201 && "pomodoro" in mode);
      setSystemTime(fora);
      // (encara que es digui que va començar quan tocava)
      expect(OPERACIONS.start(await compte(), { food: "raim", ...mode }, dins).status).toBe(400);
      setSystemTime();
    }
    // els de sempre segueixen igual
    for (const [cos, status] of [[{ food: "natxos", minutes: 5 }, 400], [{ food: "natxos", pomodoro: PLA }, 400], [{ food: "pomodoro" }, 400], [{ food: "crispetes" }, 400], [{ food: "crispetes", minutes: 5 }, 201], [{}, 201]] as const)
      expect(OPERACIONS.start(await compte(), cos, Date.now()).status).toBe(status);
  } finally { setSystemTime(); }
});

test("sense connexió: l'hora del dispositiu no fa que sigui temporada, però el temps no es perd", async () => {
  const now = ms("2027-02-01T12:00:00+01:00"), at = ms("2026-12-31T12:00:00+01:00");
  for (const [mode, plat] of [[{}, "natxos"], [{ minutes: 10 }, "crispetes"], [{ pomodoro: PLA }, "pomodoro"]] as const) {
    const id = await compte(), uid = "prova-temporada";
    const accions = [{ uid, tipus: "start", at, food: "raim", ...mode }, { uid: uid + "2", tipus: "stop", at: at + 20 * MIN, clau: "u" + uid }];
    const r = sincronitza(id, { de: id, ara: now, accions }, OPERACIONS, now).data as any;
    expect(r.resultats.map((x: any) => x.ok)).toEqual([true, true]);
    expect(r.resultats[0].data.canviat).toBe("raim");
    expect(plats(id)).toHaveLength(1);
    expect(plats(id)[0].food).toBe(plat);
    expect(plats(id)[0].endedAt - plats(id)[0].startedAt).toBe(20 * MIN);
    // un rellotge del dispositiu posat a Cap d'Any, tampoc
    const altre = await compte();
    sincronitza(altre, { de: altre, ara: at, accions: [{ uid, tipus: "start", at, food: "raim", ...mode }] }, OPERACIONS, now);
    expect(plats(altre)[0].food).toBe(plat);
  }
  // i en temporada, es desa tal qual
  const id = await compte(), avui = at + 60 * MIN;
  const r = sincronitza(id, { de: id, ara: avui, accions: [{ uid: "prova-temporada", tipus: "start", at, food: "raim" }] }, OPERACIONS, avui).data as any;
  expect(r.resultats[0].data.canviat).toBeUndefined();
  expect(plats(id)[0].food).toBe("raim");
});

// (l'última: canvia les temporades)
test("les temporades es canvien des del panell d'admin", () => {
  const [cap, finals] = temporades();
  expect(cap).toMatchObject({ nom: "cap d'any", plats: ["raim"], dies: [{ des: "12-31", fins: "01-01" }] });
  for (const mal of [{}, { nom: "" }, { nom: "x" }, { nom: "x", dies: [] }, { nom: "x", dies: [{ des: "02-30", fins: "03-01" }] }, { nom: "x", dies: [{ des: "13-01", fins: "03-01" }] }, { nom: "x", dies: [{ des: "03-01" }] }, { nom: "exàmens finals", dies: cap!.dies }])
    expect(typeof desaTemporada(cap!.id, mal)).toBe("string");
  expect(desaTemporada(99, { nom: "x", dies: cap!.dies })).not.toBeNull();
  expect(temporades()[0]).toEqual(cap!);
  expect(desaTemporada(cap!.id, { nom: " nadal ", dies: [{ des: "12-20", fins: "01-06" }] })).toBeNull();
  expect(temporada(ms("2026-12-24T12:00:00+01:00"))).toMatchObject({ plats: ["raim"], noms: { raim: "nadal" } });
  expect(disponible("raim", ms("2027-01-07T12:00:00+01:00"))).toBe(false);
  // una temporada amb plats no es pot esborrar; sense, sí
  expect(esborraTemporada(finals!.id)).not.toBeNull();
  expect(posaTemporada("monster", cap!.id)).toBeNull();
  expect(posaTemporada("natxos", cap!.id)).not.toBeNull();
  expect(esborraTemporada(finals!.id)).toBeNull();
  expect(temporades().map((t) => [t.nom, t.plats])).toEqual([["nadal", ["monster", "raim"]]]);
  expect(() => db.query("INSERT INTO temporada_plat (food, temporadaId) VALUES ('torro', 99)").run()).toThrow();
});

test("un cop desbloquejat, es pot escalfar tot l'any", async () => {
  const dins = ms("2026-12-31T12:00:00+01:00"), fora = ms("2027-02-01T12:00:00+01:00"), [id, altre] = [await compte(), await compte()];
  try {
    setSystemTime(dins);
    expect(OPERACIONS.start(id, { food: "raim" }, dins - 60_000).status).toBe(201);
    OPERACIONS.stop(id, undefined, dins);
    setSystemTime(fora);
    expect(OPERACIONS.start(altre, { food: "raim" }, fora).status).toBe(400);
    expect(OPERACIONS.start(id, { food: "monster" }, fora).status).toBe(400);
    // també si es fa sense connexió: no es canvia per un de sempre
    const r = sincronitza(id, { de: id, ara: fora, accions: [{ uid: "raim-fora-1", tipus: "start", at: fora - 30_000, food: "raim" }] }, OPERACIONS, fora);
    expect(r.status).toBe(200);
    expect(plats(id).map((p) => p.food)).toEqual(["raim", "raim"]);
    OPERACIONS.stop(id, undefined, fora);
    // amagat des del panell, no el pot començar ningú
    desaPlat("raim", { femeni: false, plural: false, amagat: true });
    expect(temporada(fora).amagats).toEqual(["raim"]);
    expect(OPERACIONS.start(id, { food: "raim" }, fora).status).toBe(400);
  } finally { desaPlat("raim", { femeni: false, plural: false, amagat: false }); setSystemTime(); }
});
