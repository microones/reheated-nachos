// El que ha passat, per al panell d'admin: què han fet els admins, els errors del servidor i quant triga a contestar.
// Aquí no s'hi desa cap nom ni cap correu: només els id, que s'esborren amb el compte.
import { db } from "./auth";
const Noms = require("./public/js/noms.js") as Record<"amb" | "de" | "a", (nom: string, genere: string | null) => string>;

db.exec(`
  CREATE TABLE IF NOT EXISTS admin_log (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    at      INTEGER NOT NULL,
    adminId TEXT REFERENCES user(id) ON DELETE SET NULL,
    userId  TEXT REFERENCES user(id) ON DELETE SET NULL,   -- a qui, si és sobre algú
    text    TEXT    NOT NULL,                              -- "ha canviat el límit...". {u}: el nom d'aquest algú
    CHECK (text <> '')
  );
  CREATE TABLE IF NOT EXISTS error_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, text TEXT NOT NULL);
`);
const MAX_ERRORS = 200;
const q = {
  apunta: db.query<null, [number, string, string | null, string]>("INSERT INTO admin_log (at, adminId, userId, text) VALUES (?, ?, ?, ?)"),
  registre: db.query<{ at: number; admin: string | null; gAdmin: string | null; usuari: string | null; gUsuari: string | null; text: string }, []>(`SELECT l.at, a.name AS admin, a.gender AS gAdmin, u.name AS usuari, u.gender AS gUsuari, l.text
    FROM admin_log l LEFT JOIN user a ON a.id = l.adminId LEFT JOIN user u ON u.id = l.userId ORDER BY l.id DESC LIMIT 200`),
  error: db.query<null, [number, string]>("INSERT INTO error_log (at, text) VALUES (?, ?)"),
  poda: db.query<null, [number]>("DELETE FROM error_log WHERE id <= (SELECT MAX(id) FROM error_log) - ?"),
  errors: db.query<{ at: number; text: string }, []>("SELECT at, text FROM error_log ORDER BY id DESC LIMIT 50"),
  neteja: db.query<null, []>("DELETE FROM error_log"),
};
export const apunta = (adminId: string, text: string, userId: string | null = null) => { q.apunta.run(Date.now(), adminId, userId, text); };
export const registreAdmin = () => q.registre.all().map((l) => ({ at: l.at, admin: l.admin && Noms.amb(l.admin, l.gAdmin), text: l.usuari === null ? l.text.replace("de {u}", "d'algú que ja no hi és").replace("{u}", "algú que ja no hi és") : l.text.replace(/\b(de|a) \{u\}/, (_, p: "de" | "a") => Noms[p](l.usuari!, l.gUsuari)).replace("{u}", () => Noms.amb(l.usuari!, l.gUsuari)) }));
export const errors = () => q.errors.all();
export const netejaErrors = () => { q.neteja.run(); };

// els errors continuen sortint al registre del servidor; a més, es desen (sense els correus que hi pugui haver)
export const senseCorreus = (t: string) => t.replace(/[^\s@<>"'(]+@([^\s@<>"',;:)]+)/g, "***@$1");
const original = console.error;
console.error = (...a: unknown[]) => {
  original(...a);
  try {
    q.error.run(Date.now(), senseCorreus(a.map((x) => (x instanceof Error ? x.stack || x.message : typeof x === "string" ? x : Bun.inspect(x))).join(" ")).slice(0, 2000));
    q.poda.run(MAX_ERRORS);
  } catch { /* (la base de dades és el que falla) */ }
};

// el que han trigat les últimes peticions
const triga: number[] = [];
let on = 0;
export function mesura(ms: number) { triga[on++ % 500] = ms; }
export const mitjana = () => (triga.length ? triga.reduce((s, x) => s + x, 0) / triga.length : null);
