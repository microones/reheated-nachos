// Els filtres de "tots els plats" que cadascú es desa, amb un nom. Només els veu qui els ha desat.
// Un filtre es desa tal com es tria a la pàgina, no com una consulta: "aquesta setmana" sempre vol dir la d'ara.
import { db } from "./auth";
import { canvia } from "./directe";

db.exec(`
  CREATE TABLE IF NOT EXISTS filtre (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    userId    TEXT    NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    nom       TEXT    NOT NULL,
    dades     TEXT    NOT NULL,       -- JSON: Dades
    createdAt INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS filtre_user ON filtre (userId, createdAt);
`);
export const MAX_FILTRES = 20, MAX_NOM = 40;
// quants valors pot tenir cada camp (com a la pàgina: MAX_CAMPS i MAX_ETIQUETES, a filtres.js)
const maxValors = (k: string) => (k === "etiqueta" || k === "exclou" ? 50 : 10);
const PERIODES = ["avui", "setmana", "mes", "any"];
// els que poden tenir diversos valors, i els que en tenen un de sol. `data`: un de PERIODES, o "<des de>~<fins a>" (aaaa-mm-dd)
const LLISTES = ["data", "etiqueta", "exclou", "plat", "temps", "estrelles"] as const, SOLS = ["comentari", "text"] as const;
type Dades = Partial<Record<(typeof LLISTES)[number], string[]> & Record<(typeof SOLS)[number], string>>;
type Fila = { id: number; nom: string; dades: string };

const q = {
  de: db.query<Fila, [string]>("SELECT id, nom, dades FROM filtre WHERE userId = ? ORDER BY createdAt, id"),
  posa: db.query<{ id: number }, [string, string, string, number]>("INSERT INTO filtre (userId, nom, dades, createdAt) VALUES (?, ?, ?, ?) RETURNING id"),
  canvia: db.query<null, [string, string, number, string]>("UPDATE filtre SET nom = ?, dades = ? WHERE id = ? AND userId = ?"),
  treu: db.query<null, [number, string]>("DELETE FROM filtre WHERE id = ? AND userId = ?"),
};
const filtresDe = (userId: string) => q.de.all(userId).map((f) => ({ id: f.id, nom: f.nom, dades: JSON.parse(f.dades) as Dades }));

const esDia = (v: string) => { const d = new Date(v + "T00:00:00Z"); return /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v); };
function dataVal(v: string, sola: boolean): boolean {
  if (PERIODES.includes(v)) return sola;
  const [des, fins, ...mes] = v.split("~");
  return des !== undefined && fins !== undefined && !mes.length && !!(des || fins) && (!des || esDia(des)) && (!fins || esDia(fins)) && !(des && fins && des > fins);
}
// el que falla, o el filtre net. comprova: el que ja valida els filtres en fer-los servir (timerFilter, a server.ts)
function llegeix(body: Record<string, unknown>, comprova: (p: URLSearchParams) => string | null): string | { nom: string; dades: Dades } {
  const nom = typeof body.nom === "string" ? body.nom.replace(/\s+/g, " ").trim() : "";
  if (!nom) return "Posa un nom al filtre";
  if (nom.length > MAX_NOM) return `El nom pot tenir com a molt ${MAX_NOM} caràcters`;
  const d = body.dades as Record<string, unknown>, dades: Dades = {}, p = new URLSearchParams();
  if (!d || typeof d !== "object" || Array.isArray(d)) return "El filtre no és vàlid";
  for (const k of LLISTES) {
    const l = d[k];
    if (l === undefined) continue;
    if (!Array.isArray(l) || l.length > maxValors(k) || l.some((v) => typeof v !== "string")) return "El filtre no és vàlid";
    if (k === "data" && l.some((v) => !dataVal(v, l.length === 1))) return "Període no vàlid";
    if (l.length) dades[k] = [...new Set(l as string[])];
    if (k !== "data") for (const v of l as string[]) { if (!v && k !== "etiqueta" && k !== "exclou") return "El filtre no és vàlid"; p.append(k, v); }
  }
  for (const k of SOLS) {
    const v = d[k];
    if (v === undefined || v === "") continue;
    if (typeof v !== "string") return "El filtre no és vàlid";
    dades[k] = v;
    p.set(k, v);
  }
  if (!Object.keys(dades).length) return "Tria algun filtre abans de desar-lo";
  return comprova(p) ?? { nom, dades };
}

const json = (dades: unknown, status = 200) => Response.json(dades, { status });
// GET /api/filters: els desats. POST /api/filters { nom, dades }: en desa un; /api/filters/<id>, el canvia; /api/filters/<id>/delete, l'esborra.
// Tots retornen la llista sencera
export function filtresApi(req: Request, path: string, userId: string, body: Record<string, unknown>, comprova: (p: URLSearchParams) => string | null): Response {
  if (req.method === "GET" && path === "/api/filters") return json(filtresDe(userId));
  const m = /^\/api\/filters(?:\/(\d{1,15})(\/delete)?)?$/.exec(path);
  if (req.method !== "POST" || !m) return json({ error: "No trobat" }, 404);
  const id = m[1] ? Number(m[1]) : null, desats = filtresDe(userId);
  if (id !== null && !desats.some((f) => f.id === id)) return json({ error: "Aquest filtre ja no hi és" }, 404);
  if (m[2]) q.treu.run(id!, userId);
  else {
    const f = llegeix(body, comprova);
    if (typeof f === "string") return json({ error: f }, 400);
    if (desats.some((x) => x.id !== id && x.nom.toLowerCase() === f.nom.toLowerCase())) return json({ error: "Ja tens un filtre amb aquest nom" }, 409);
    if (id !== null) q.canvia.run(f.nom, JSON.stringify(f.dades), id, userId);
    else {
      if (desats.length >= MAX_FILTRES) return json({ error: `Com a molt ${MAX_FILTRES} filtres desats` }, 400);
      q.posa.get(userId, f.nom, JSON.stringify(f.dades), Date.now());
    }
  }
  canvia(userId, "compte");
  return json(filtresDe(userId), id === null ? 201 : 200);
}
