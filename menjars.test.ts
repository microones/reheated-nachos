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
const { disponible, temporada } = await import("./menjars");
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
  expect(temporada(ms("2027-01-01T22:00:00+01:00"))).toEqual({ plats: ["raim"], queden: 120 * MIN });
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
