// Live updates: every open page keeps one connection (Server-Sent Events, GET /api/events) and the server tells it when
// something has changed, instead of every page asking every few seconds. An idle connection costs a few bytes every
// BEAT_MS and no database query.
// The events never carry data, only what has changed ("plats": my dishes; "amics": what the friends page shows;
// "compte": my settings and favourites) and its version; the page then asks for it as always, with the same checks.
// The versions are only in memory: after a restart they are all different, and the pages ask for everything once.
import { auth, DEMO_EMAIL } from "./auth";
import { versioWeb } from "./web";

export type Que = "plats" | "amics" | "compte";
const BEAT_MS = 25_000;                 // under the 60 s after which nginx closes a silent connection
const MAX_AGE_MS = 60 * 60_000;         // then it is closed and the page opens another one, which checks the session again
const MAX_PER_USER = 12;
const GROUP_MS: Record<Que, number> = { plats: 50, amics: 400, compte: 400 };   // several changes in a row, one event

const START = Date.now().toString(36);
// the page that is being served: whoever has an older one open will load it again when it doesn't bother
const WEB = versioWeb();

const versions = new Map<string, number>();
export const versio = (userId: string, que: Que) => `${START}.${versions.get(`${que} ${userId}`) ?? 0}`;

type Canal = { c: ReadableStreamDefaultController<Uint8Array>; since: number; ua: string | null; api: boolean };   // (api: a program with a key)
const canals = new Map<string, Set<Canal>>();
const text = new TextEncoder();
export const quantsCanals = (userId: string) => canals.get(userId)?.size ?? 0;

function treu(userId: string, canal: Canal) {
  const seus = canals.get(userId);
  seus?.delete(canal);
  if (seus && !seus.size) canals.delete(userId);
}
function tanca(userId: string, canal: Canal) {
  treu(userId, canal);
  try { canal.c.close(); } catch { /* already closed */ }
}
function envia(userId: string, canal: Canal, event: string, data: string) {
  // (a page that doesn't read what it is sent: closed, so that it doesn't pile up)
  if ((canal.c.desiredSize ?? 0) < -50) return tanca(userId, canal);
  try { canal.c.enqueue(text.encode(`event: ${event}\ndata: ${data}\n\n`)); } catch { treu(userId, canal); }
}

const pending = new Set<string>();
export function canvia(userId: string, que: Que) {
  const k = `${que} ${userId}`;
  versions.set(k, (versions.get(k) ?? 0) + 1);
  if (pending.has(k) || !canals.has(userId)) return;
  pending.add(k);
  setTimeout(() => {
    pending.delete(k);
    for (const canal of [...(canals.get(userId) ?? [])]) envia(userId, canal, que, versio(userId, que));
  }, GROUP_MS[que]);
}
// something that everybody sees the same (the seasons)
export function canviaTothom(que: Que) { for (const userId of [...canals.keys()]) canvia(userId, que); }
// how many people have it open now, and in how many pages
export const quiHiHa = () => ({ persones: canals.size, pagines: [...canals.values()].reduce((n, c) => n + c.size, 0) });
// who they are, for the admin panel: where from, how many pages and since when (the oldest one still open)
export const connectades = () => [...canals].map(([uid, seus]) => ({ uid, pagines: seus.size, at: Math.min(...[...seus].map((c) => c.since)), uas: [...seus].map((c) => (c.api ? "API" : c.ua)) }));
export function tancaTots() { for (const userId of [...canals.keys()]) tancaCanals(userId); }
export function tancaCanals(userId: string) { for (const canal of [...(canals.get(userId) ?? [])]) tanca(userId, canal); }

setInterval(() => {
  const now = Date.now();
  for (const [userId, seus] of [...canals]) for (const canal of [...seus]) {
    if (now - canal.since > MAX_AGE_MS) tanca(userId, canal); else envia(userId, canal, "batec", "");
  }
}, BEAT_MS).unref();

export async function eventsApi(req: Request): Promise<Response> {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return Response.json({ error: "No has iniciat sessió" }, { status: 401 });
  const u = session.user as typeof session.user & { mustChangePassword?: boolean };
  // (the demo is shared by every visitor: each one would make all the others ask again)
  if (u.mustChangePassword || u.email === DEMO_EMAIL) return Response.json({ error: "No disponible" }, { status: 403 });
  if (quantsCanals(u.id) >= MAX_PER_USER) return Response.json({ error: "Massa pàgines obertes" }, { status: 429 });
  return flux(req, u.id);
}
// the open connection of somebody (already checked): a page, or a program with a key (api.ts)
export function flux(req: Request, userId: string, api = false): Response {
  let canal: Canal;
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      canal = { c, since: Date.now(), ua: req.headers.get("user-agent"), api };
      if (!canals.has(userId)) canals.set(userId, new Set());
      canals.get(userId)!.add(canal);
      envia(userId, canal, "hola", JSON.stringify({ plats: versio(userId, "plats"), amics: versio(userId, "amics"), compte: versio(userId, "compte"), web: WEB }));
    },
    cancel() { treu(userId, canal); },
  });
  req.signal.addEventListener("abort", () => treu(userId, canal));
  // (X-Accel-Buffering: nginx has to send each event at once; nothing to change in its configuration)
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
