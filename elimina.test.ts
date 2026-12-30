// bun test: en eliminar un compte no queda enlloc res que digui de qui era, i les dades dels altres no es toquen.
import { expect, test } from "bun:test";
process.env.DB_PATH = ":memory:";
process.env.PORT = "0";
process.env.BETTER_AUTH_SECRET = "nomes-per-a-les-proves-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost";
const { db, createUserWithTempPassword } = await import("./auth");
const { deleteAccount, OPERACIONS } = await import("./server");
const { sincronitza } = await import("./sincro");

const files = (table: string) => db.query<Record<string, unknown>, []>(`SELECT * FROM "${table}"`).all();
const taules = () => db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map((t) => t.name);

test("eliminar un compte", async () => {
  const nou = async (n: string) => (await createUserWithTempPassword(`${n}@prova.cat`)).user.id;
  const [a, b, c] = [await nou("anna-vella"), await nou("bet"), await nou("carla")] as [string, string, string];
  // l'anna canvia dues vegades de correu, i l'adreça del mig ara és de la carla
  db.query("UPDATE user SET email = 'mig@prova.cat' WHERE id = ?").run(a);
  db.query("UPDATE user SET email = 'anna@prova.cat' WHERE id = ?").run(a);
  db.query("UPDATE user SET email = 'mig@prova.cat' WHERE id = ?").run(c);
  const t = Date.now();
  for (const id of [a, b]) {
    const plat = (uid: string, food: object, at: number) => [{ uid, tipus: "start", at, label: "e" + id, ...food }, { uid: uid + "-fi", tipus: "stop", at: at + 600_000 }];
    sincronitza(id, { de: id, ara: t, accions: [...plat("natxos-1", { food: "natxos" }, t - 5_000_000), ...plat("pomodoro-1", { food: "pomodoro", pomodoro: { blocks: 2, minutes: 5, breakMinutes: 1 } }, t - 3_000_000),
      { uid: "en-marxa-1", tipus: "start", at: t - 1000, food: "crispetes", minutes: 5 }] }, OPERACIONS, t);
    db.query("INSERT INTO avatar VALUES (?, x'00', 'image/png', 1)").run(id);
    db.query("INSERT INTO settings (userId) VALUES (?)").run(id);
    db.query("INSERT INTO recipe (userId, food, createdAt) VALUES (?, 'natxos', 1)").run(id);
    db.query("INSERT INTO activity VALUES (?, '2026-12-22')").run(id);
    db.query("INSERT INTO session (id, userId, token, expiresAt, createdAt, updatedAt, ipAddress) VALUES (?1, ?1, ?1, 1, 1, 1, '1.2.3.4')").run(id);
    db.query("INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?1 || 'v', 'x', ?1, 1, 1, 1)").run(id);
  }
  db.query("INSERT INTO friendship VALUES (?, ?, 1), (?, ?, 1)").run(...[a, b].sort() as [string, string], ...[b, c].sort() as [string, string]);
  db.query("INSERT INTO friend_nickname VALUES (?1, ?2, 'x', 1), (?2, ?1, 'y', 1)").run(a, b);
  db.query("INSERT INTO friend_request (fromId, toEmail, createdAt, viaId) VALUES (?1, 'anna@prova.cat', 1, NULL), (?1, 'mig@prova.cat', 1, NULL), (?1, 'algu@prova.cat', 1, ?2), (?2, 'algu@prova.cat', 1, NULL)").run(b, a);
  for (const e of ["anna-vella", "anna", "mig", "bet"]) db.query("INSERT INTO mail_log (at, kind, toEmail, ip, sent) VALUES (1, 'verificacio', ?, '1.2.3.4', 1)").run(e + "@prova.cat");
  // el contingut d'un correu, enviat a una adreça que no és la del compte
  db.query("INSERT INTO mail_log (at, kind, toEmail, ip, sent, fromEmail, userId, subject, html, text, response) VALUES (2, 'canvi', 'nova@prova.cat', '1.2.3.4', 1, 'app@prova.cat', ?, 's', 'Hola, anna', 'Hola, anna', 'ok anna')").run(a);
  const dels = (id: string) => taules().map((n) => [n, files(n).filter((f) => Object.values(f).includes(id))]);
  const bet = JSON.stringify(dels(b).filter(([n]) => n !== "friendship" && n !== "friend_nickname" && n !== "friend_request"));

  deleteAccount(a);

  for (const n of taules()) for (const f of files(n)) for (const v of Object.values(f)) expect([n, typeof v === "string" && (v.includes(a) || v.includes("anna"))]).toEqual([n, false]);
  expect(JSON.stringify(dels(b).filter(([n]) => n !== "friendship" && n !== "friend_nickname" && n !== "friend_request"))).toBe(bet);
  // els correus enviats encara es compten; la sol·licitud i el registre de la carla hi són
  expect(files("mail_log")).toHaveLength(5);
  expect(files("mail_log").at(-1)).toMatchObject({ toEmail: "", ip: "", html: null, text: null, sent: 1 });
  expect(files("mail_log").filter((f) => f.toEmail === "mig@prova.cat")).toHaveLength(1);
  expect(files("friend_request").map((f) => f.toEmail).sort()).toEqual(["algu@prova.cat", "mig@prova.cat"]);
  expect(files("friendship")).toHaveLength(1);
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
});
