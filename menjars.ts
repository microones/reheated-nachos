// Els plats que es poden escalfar. Els de sempre tenen cadascun la seva manera de comptar (natxos, cronòmetre; tomàquet,
// pomodoro; crispetes, temporitzador). Els de temporada només es poden començar uns dies de l'any, i la manera es tria.
//
// Els dies els decideix sempre el rellotge del servidor, amb l'hora de Barcelona: el que digui el dispositiu (l'hora de les
// accions fetes sense connexió, per exemple) aquí no compta.
//
// Per afegir-ne un: una línia a TEMPORADES, els dibuixos (logos/temporada.py), una entrada a MENJARS (public/js/menjar.js) i
// el nom a NOMS (public/fora-linia.js i public/sw.js).
import { POMODORO_FOOD, POPCORN_FOOD } from "./pomodoro";

// "mm-dd", tots dos dies inclosos, cada any; pot passar de l'any (del 31 de desembre a l'1 de gener)
const TEMPORADES: Record<string, [des: string, fins: string][]> = {
  raim: [["12-31", "01-01"]],
  monster: [["01-07", "01-25"], ["06-01", "06-25"]],
};
export const FOODS = ["natxos", POMODORO_FOOD, POPCORN_FOOD, ...Object.keys(TEMPORADES)];
export const deTemporada = (food: string) => Object.hasOwn(TEMPORADES, food);

// només per provar-los fora de temporada (bun run dev): plats que hi són sempre, separats per comes
const SEMPRE = (process.env.TEMPORADA_PROVA ?? "").split(",");

const rellotge = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", month: "2-digit", day: "2-digit" });
const diaDe = (ms: number) => rellotge.format(ms);   // "mm-dd"
const dins = (dia: string, [des, fins]: [string, string]) => des <= fins ? dia >= des && dia <= fins : dia >= des || dia <= fins;

export function disponible(food: string, ara: number): boolean {
  if (!deTemporada(food)) return FOODS.includes(food);
  return SEMPRE.includes(food) || TEMPORADES[food]!.some((t) => dins(diaDe(ara), t));
}

// els de temporada que hi ha ara, i quants ms falten per a la mitjanit de Barcelona (quan la llista pot canviar)
export function temporada(ara: number): { plats: string[]; queden: number } {
  const HORA = 3_600_000, avui = diaDe(ara);
  let t = Math.floor(ara / HORA) * HORA + HORA;
  while (diaDe(t) === avui) t += HORA;
  return { plats: Object.keys(TEMPORADES).filter((f) => disponible(f, ara)), queden: t - ara };
}

// el plat de sempre que compta igual: el que es desa quan un de temporada arriba (sense connexió) fora de temporada
export const platSubstitut = (body: Record<string, unknown>) =>
  body.pomodoro !== undefined ? POMODORO_FOOD : body.minutes !== undefined ? POPCORN_FOOD : "natxos";
