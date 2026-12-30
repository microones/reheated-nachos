// La pàgina, l'estil i el codi (web.ts): tots els fitxers hi són, de la mateixa versió.
//   bun test web.test.ts
import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { codi, pagina, versioWeb } from "./web";

const demana = (ruta: string, headers = {}) => new Request("http://localhost/app/" + ruta, { headers });
const html = await pagina(demana("")).text();
const fitxers = [...html.matchAll(/(?:src|href)="([\w/-]+\.(?:js|css))\?v=(\w+)"/g)].map((m) => ({ nom: m[1]!, v: m[2]! }));

test("la pàgina demana l'estil i tot el codi, de la mateixa versió", () => {
  const noms = fitxers.map((f) => f.nom);
  expect(noms.filter((n) => n.startsWith("js/")).sort()).toEqual(readdirSync(new URL("./public/js", import.meta.url)).map((n) => "js/" + n).sort());
  expect(noms).toContain("estil.css");
  expect(noms).toContain("fora-linia.js");
  expect(noms.at(-1)).toBe("js/inici.js");
  expect(new Set(fitxers.map((f) => f.v))).toEqual(new Set([versioWeb()]));
});

test("es desa per sempre amb la versió; la d'una altra versió no hi és, ni res que no sigui de la pàgina", async () => {
  for (const { nom, v } of fitxers) {
    const r = codi(demana(`${nom}?v=${v}`), nom)!;
    expect(r.headers.get("cache-control")).toContain("immutable");
    expect(await r.text()).toBe(readFileSync(new URL(`./public/${nom}`, import.meta.url), "utf8"));
  }
  expect(codi(demana("js/base.js?v=0"), "js/base.js")!.status).toBe(404);
  expect(codi(demana("js/base.js"), "js/base.js")!.headers.get("cache-control")).toBe("no-cache");
  for (const nom of ["index.html", "sw.js", "../server.ts", "js/../../.env"]) expect(codi(demana(nom), nom)).toBeNull();
});

test("comprimit, si el navegador ho admet", async () => {
  const r = codi(demana("estil.css", { "accept-encoding": "gzip, br" }), "estil.css")!;
  expect(r.headers.get("content-encoding")).toBe("gzip");
  expect(new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(await r.arrayBuffer())))).toBe(await codi(demana("estil.css"), "estil.css")!.text());
});

// els fitxers comparteixen les variables: el mateix nom a dos llocs no deixaria carregar el segon
test("cap nom repetit entre fitxers", () => {
  const vistos = new Map<string, string>();
  for (const { nom } of fitxers.filter((f) => f.nom.endsWith(".js"))) {
    const text = readFileSync(new URL(`./public/${nom}`, import.meta.url), "utf8");
    new Function(text);   // (que s'entengui)
    for (const m of text.matchAll(/^(?:const|let|class|(?:async )?function) ([\w$]+)/gm)) {
      expect(`${m[1]}: ${vistos.get(m[1]!) ?? nom}`).toBe(`${m[1]}: ${nom}`);
      vistos.set(m[1]!, nom);
    }
  }
});
