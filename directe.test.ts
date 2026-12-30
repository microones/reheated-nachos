// bun test: els avisos en directe (directe.ts), amb el servidor de debò.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
const PORT = process.env.PORT = String(20_000 + Math.floor(Math.random() * 20_000));
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { auth, db, createUserWithTempPassword } = await import("./auth");
await import("./server");
const { quantsCanals } = await import("./directe");
const { avisaAmics } = await import("./social");
const URL_APP = `http://127.0.0.1:${PORT}/app`;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function compte(nom: string) {
  const { user, password } = await createUserWithTempPassword(`${nom}@prova.cat`, nom);
  db.query("UPDATE user SET mustChangePassword = 0 WHERE id = ?").run(user.id);
  const r = await auth.api.signInEmail({ body: { email: user.email, password }, asResponse: true });
  const cookie = r.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const crida = async (path: string, body?: object) => {
    const res = await fetch(URL_APP + path, { headers: { cookie }, ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
    return { status: res.status, dades: (await res.json()) as any };
  };
  // una pàgina oberta: el que li ha arribat
  const obre = async () => {
    const tall = new AbortController(), rebut: string[] = [], dades: Record<string, string> = {};
    const res = await fetch(URL_APP + "/api/events", { headers: { cookie }, signal: tall.signal });
    expect(res.status).toBe(200);
    (async () => {
      let tros = "";
      for await (const b of res.body!.pipeThrough(new TextDecoderStream() as any) as any) {
        const parts = (tros + b).split("\n\n");
        tros = parts.pop()!;
        for (const p of parts) { const [, que, d] = p.match(/^event: (\w+)\ndata: (.*)$/)!; rebut.push(que!); dades[que!] = d!; }
      }
    })().catch(() => {});
    await espera(50);
    return { dades, tanca: () => tall.abort(), nous: async () => { await espera(600); return rebut.splice(0).sort(); }, res };
  };
  return { id: user.id, cookie, crida, obre };
}
const amics = (a: { id: string }, b: { id: string }) => db.query("INSERT INTO friendship VALUES (?, ?, 1)").run(...([a.id, b.id].sort() as [string, string]));

test("avisos en directe", async () => {
  const [anna, bet, carla] = [await compte("anna"), await compte("bet"), await compte("carla")];
  amics(anna, bet);
  expect((await fetch(URL_APP + "/api/events")).status).toBe(401);
  const [mobil, ordinador, deBet, deCarla] = [await anna.obre(), await anna.obre(), await bet.obre(), await carla.obre()];
  expect(mobil.res.headers.get("x-accel-buffering")).toBe("no");
  for (const p of [mobil, ordinador, deBet, deCarla]) expect(await p.nous()).toEqual(["hola"]);

  // començar i aturar arriba a tots els dispositius i als amics; a ningú més
  const tots = async () => Promise.all([mobil.nous(), ordinador.nous(), deBet.nous(), deCarla.nous()]);
  await anna.crida("/api/timers/start", { label: "secret", food: "natxos" });
  expect(await tots()).toEqual([["plats"], ["plats"], ["amics"], []]);
  expect((await anna.crida("/api/timers")).dades.versio).toBe(mobil.dades.plats);
  expect((await bet.crida("/api/friends")).dades.versio).toBe(deBet.dades.amics);
  expect(JSON.stringify(deBet.dades)).not.toContain("secret");   // mai cap dada
  // un canvi que els amics no veuen (el comentari), només als dispositius propis
  const { running } = (await anna.crida("/api/timers")).dades;
  expect(await tots()).toEqual([[], [], [], []]);   // demanar dades no avisa ningú
  await anna.crida(`/api/timers/${running.id}/comment`, { comment: "hola" });
  await anna.crida("/api/timers/pause", {});
  expect(await tots()).toEqual([["plats"], ["plats"], ["amics"], []]);
  await anna.crida(`/api/timers/stop`, {});
  expect(await tots()).toEqual([["plats"], ["plats"], ["amics"], []]);
  expect((await anna.crida("/api/timers/stop", {})).status).toBe(409);
  expect(await tots()).toEqual([[], [], [], []]);   // una acció que falla no avisa

  // qui no comparteix què escalfa no es delata
  await anna.crida("/api/account/settings", { shareLive: false, shareStats: false });
  expect(await tots()).toEqual([["amics", "compte"], ["amics", "compte"], ["amics"], []]);
  await anna.crida("/api/timers/start", { food: "natxos" });
  await anna.crida("/api/timers/stop", {});
  expect(await tots()).toEqual([["plats"], ["plats"], [], []]);
  await anna.crida("/api/account/settings", { shareLive: true });
  await tots();

  // un dibuixet i una sol·licitud
  await anna.crida("/api/timers/start", { food: "natxos" });
  await tots();
  await bet.crida(`/api/friends/${anna.id}/drawing`, { icon: "flama" });
  expect(await tots()).toEqual([["amics"], ["amics"], ["amics"], []]);
  await carla.crida("/api/friends/request", { id: anna.id });
  expect(await tots()).toEqual([["amics"], ["amics"], [], ["amics"]]);
  await anna.crida("/api/timers/stop", {});
  await tots();

  // el descans dura fins que es demana el bloc següent
  await anna.crida("/api/timers/start", { food: "pomodoro", pomodoro: { blocks: 2, minutes: 25, breakMinutes: 5 } });
  await tots();
  db.query("DELETE FROM timer WHERE userId = ? AND endedAt IS NULL").run(anna.id);
  db.query("UPDATE pomodoro SET done = 1, breakEndsAt = ? WHERE userId = ?").run(Date.now() - 1000, anna.id);
  avisaAmics(anna.id);
  expect(await deBet.nous()).toEqual(["amics"]);
  expect((await bet.crida("/api/friends")).dades.friends[0].live).toBeNull();
  expect((await anna.crida("/api/timers/block", {})).status).toBe(200);
  expect(await deBet.nous()).toEqual(["amics"]);
  expect((await bet.crida("/api/friends")).dades.friends[0].live).not.toBeNull();
  expect((await anna.crida("/api/timers/block", {})).status).toBe(409);

  // en tancar la pàgina no en queda res, i n'hi ha un màxim per compte
  mobil.tanca(); ordinador.tanca();
  await espera(200);
  expect(quantsCanals(anna.id)).toBe(0);
  const moltes = await Promise.all(Array.from({ length: 12 }, () => anna.obre()));
  expect((await fetch(URL_APP + "/api/events", { headers: { cookie: anna.cookie } })).status).toBe(429);
  for (const p of moltes) p.tanca();
  deBet.tanca(); deCarla.tanca();
}, 60_000);

test("la connexió aguanta sense enviar res, i també la que fa nginx (HTTP/1.0)", async () => {
  const dolors = await compte("dolors");
  let rebut = "", tancat = false;
  const s = await Bun.connect({ hostname: "127.0.0.1", port: Number(PORT), socket: { data(_, d) { rebut += d.toString(); }, close() { tancat = true; }, open(x) {
    x.write(`GET /app/api/events HTTP/1.0\r\nHost: localhost\r\nConnection: close\r\nCookie: ${dolors.cookie}\r\n\r\n`); } } });
  await espera(500);
  expect(rebut).toContain("event: hola");
  await espera(28_000);   // més que el límit de Bun (10 s) i que un batec (25 s)
  expect(rebut).toContain("event: batec");
  expect(tancat).toBe(false);
  s.end();
  await espera(200);
  expect(quantsCanals(dolors.id)).toBe(0);
}, 40_000);
