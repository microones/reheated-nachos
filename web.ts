// The page (public/index.html) and its style and code: the files that index.html names. All of them are served with the
// same version in the address (?v=...), a hash of their content, so a page never mixes files of two versions, and the
// browser keeps them until there is a new one. To add a file: its <script> in index.html, nothing else.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";

type Fitxer = { text: Uint8Array<ArrayBuffer>; gzip: Uint8Array<ArrayBuffer>; type: string };
type Web = { versio: string; mida: string; fitxers: Map<string, Fitxer> };

const PAGINA = "index.html";
const TIPUS: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript" };
const lloc = (nom: string) => new URL(`./public/${nom}`, import.meta.url);
const llegeix = (nom: string) => readFileSync(lloc(nom), "utf8");
// (only plain names, in public/ or public/js/)
const CODI = /(<script src|<link rel="stylesheet" href)="((?:js\/)?[\w-]+\.(?:js|css))"/g;
const marca = (noms: Iterable<string>) => [...noms].map((n) => { const s = statSync(lloc(n)); return `${n} ${s.mtimeMs} ${s.size}`; }).join("\n");

let ara: Web | null = null;
// read once, and again only if a file has changed (while developing, reloading the page is enough)
function web(): Web {
  if (ara && marca(ara.fitxers.keys()) === ara.mida) return ara;
  const html = llegeix(PAGINA);
  const noms = [...html.matchAll(CODI)].map((m) => m[2]!);
  const mida = marca([PAGINA, ...noms]);
  const textos = new Map([[PAGINA, html], ...noms.map((n) => [n, llegeix(n)] as const)]);
  const versio = createHash("sha256").update([...textos].flat().join("\0")).digest("hex").slice(0, 12);
  textos.set(PAGINA, html.replace(CODI, `$1="$2?v=${versio}"`));
  const fitxers = new Map([...textos].map(([nom, text]) => {
    const bytes = new TextEncoder().encode(text);
    return [nom, { text: bytes, gzip: Bun.gzipSync(bytes), type: `${TIPUS[nom.split(".").pop()!]}; charset=utf-8` }] as const;
  }));
  return (ara = { versio, mida, fitxers });
}

export const versioWeb = () => web().versio;

function resposta(req: Request, f: Fitxer, cache: string): Response {
  const gzip = /\bgzip\b/.test(req.headers.get("accept-encoding") ?? "");
  return new Response(gzip ? f.gzip : f.text, {
    headers: { "content-type": f.type, "cache-control": cache, vary: "accept-encoding", ...(gzip && { "content-encoding": "gzip" }) },
  });
}

// no-cache: the browser always checks for a newer page (otherwise phones keep showing old versions)
export const pagina = (req: Request) => resposta(req, web().fitxers.get(PAGINA)!, "no-cache");

// the style or the code (null if it isn't one of the page's files)
export function codi(req: Request, nom: string): Response | null {
  const { fitxers, versio } = web();
  const f = nom === PAGINA ? undefined : fitxers.get(nom);
  if (!f) return null;
  const v = new URL(req.url).searchParams.get("v");
  // a page from another version: better nothing than mixed (index.html loads again)
  if (v !== null && v !== versio) return new Response("Versió vella", { status: 404, headers: { "cache-control": "no-store" } });
  return resposta(req, f, v ? "public, max-age=31536000, immutable" : "no-cache");
}

// the sign-in pages (entrada.ts) use the same style, and the same first script (light or dark, touch buttons, how much fits)
export function vestit() {
  const { versio, fitxers } = web(), html = new TextDecoder().decode(fitxers.get(PAGINA)!.text);
  return { versio, mode: /<script>[\s\S]*?<\/script>/.exec(html)![0] };
}
