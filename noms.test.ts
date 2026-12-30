// bun test: els articles i els apòstrofs dels noms (public/js/noms.js)
import { expect, test } from "bun:test";
const N = require("./public/js/noms.js");

test("amb article, segons el gènere", () => {
  const f = ["la Maia", "l'Anna Prova", "l'Úrsula", "la Irene", "la Isabel", "la Inés", "la Ines", "l'Iris", "l'Imma", "l'Hilda", "l'Helena", "la Hannah", "la Iolanda", "la Yolanda", "la Yvonne", "la Ivet", "la Itziar", "l'Ona", "l'Àfrica", "la Queralt", "l'Índia", "l'Ingrid", "la Iria"];
  const m = ["el Pau", "l'Adrià", "l'Ivan", "l'Ignasi", "l'Hug", "l'Hèctor", "el Hassan", "el Harry", "el Iago", "l'Iu", "l'Ian", "l'Oriol", "l'Unai", "el Yerai", "el 1r de la classe", "el 🙂"];
  const nom = (t: string) => t.replace(/^(l'|la |el )/, "");
  expect(f.map((t) => N.amb(nom(t), "f"))).toEqual(f);
  expect(m.map((t) => N.amb(nom(t), "m"))).toEqual(m);
});
test("li i le: ni s'apostrofen ni es contrauen", () => {
  for (const [g, art] of [["i", "li"], ["e", "le"]]) for (const n of ["Mar", "Anna", "Irene", "Hug", "Hassan", "Iolanda"])
    expect([N.amb(n, g), N.de(n, g), N.a(n, g)]).toEqual([`${art} ${n}`, `de ${art} ${n}`, `a ${art} ${n}`]);
  // un sobrenom que ja en porta, amb qualsevol tractament
  for (const g of ["f", "m", "i", "e", "altres", null]) for (const n of ["li Nana", "le Nana"]) expect([N.amb(n, g), N.de(n, g), N.a(n, g)]).toEqual([n, "de " + n, "a " + n]);
  expect([N.de("la Nana", "i"), N.de("el Nano", "e"), N.a("l'Anna", "i")]).toEqual(["de la Nana", "del Nano", "a l'Anna"]);
  // amb majúscula és un nom
  expect([N.amb("Li Wei", "i"), N.de("Li Wei", "e"), N.amb("Li Wei", "f"), N.de("Li Wei", "m"), N.a("Le Thi", "f"), N.de("Li Wei", "altres"), N.amb("Li", "i"), N.amb("Lia", "f"), N.amb("Leo", "m")])
    .toEqual(["li Li Wei", "de le Li Wei", "la Li Wei", "del Li Wei", "a la Le Thi", "de Li Wei", "li Li", "la Lia", "el Leo"]);
  expect(N.de("@mar", "i")).toBe("de @mar");
});
test("de i a, amb contraccions; sense gènere, sense article", () => {
  expect([["Maia", "f"], ["Pau", "m"], ["Adrià", "m"], ["Anna", "f"], ["Irene", "f"]].map(([n, g]) => N.de(n, g))).toEqual(["de la Maia", "del Pau", "de l'Adrià", "de l'Anna", "de la Irene"]);
  expect([["Maia", "f"], ["Pau", "m"], ["Adrià", "m"]].map(([n, g]) => N.a(n, g))).toEqual(["a la Maia", "al Pau", "a l'Adrià"]);
  for (const g of [null, undefined, "altres"]) {
    expect(["Maia", "Adrià", "Irene", "Hassan", "Iago", "@anna"].map((n) => N.de(n, g))).toEqual(["de Maia", "d'Adrià", "d'Irene", "de Hassan", "de Iago", "de @anna"]);
    expect([N.a("Adrià", g), N.amb("Adrià", g)]).toEqual(["a Adrià", "Adrià"]);
  }
  // un nom que ja porta article (el que tu li poses a un amic)
  expect([N.amb("la Maia", "f"), N.de("la Maia", "f"), N.de("el Pau", "m"), N.a("el Pau", null), N.amb("Elna", "f"), N.amb("Laia", "f"), N.amb("Enric", "m"), N.de("l'Anna", "f")]).toEqual(["la Maia", "de la Maia", "del Pau", "al Pau", "l'Elna", "la Laia", "l'Enric", "de l'Anna"]);
});
