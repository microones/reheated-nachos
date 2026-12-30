// El que fan servir tots els altres fitxers: el plat en marxa, els missatges, les dates, les icones i com es creen els elements

const $ = (id) => document.getElementById(id);
let enMarxa = null;     // cronòmetre actiu {id, label, food, startedAt, pausedAt, pausedMs}
// pomodoro en marxa (del servidor): { blocks, blockMs, breakMs, done, label, food, breakEndsAt }.
// Amb un bloc en marxa, enMarxa és el bloc; en un descans, enMarxa és null i breakEndsAt diu quan s'acaba
let pomodoro = null;
const enDescans = () => !enMarxa && !!pomodoro;
// el descans també segueix quan ha passat el seu temps, fins que es torna a escalfar
const descansPassat = () => enDescans() && Date.now() >= pomodoro.breakEndsAt;
// allargat: ja ha passat del temps que tenia i compta endavant fins que s'atura (overMs: el temps que tenia)
const allargat = () => !!enMarxa && enMarxa.overMs != null;
// quin plat hi ha en marxa, per dir-ho en cada acció (si mentrestant se n'ha començat un altre, no el toca)
const clauPlatActual = () => ForaLinia.clauDe({ running: enMarxa, pomodoro }) || undefined;
// la versió de l'app d'Android on s'obre la pàgina (0 = un navegador)
const APP = Number((/ReheatedNachosAndroid\/(\d+)/.exec(navigator.userAgent) || [])[1] || 0);
let tic = null;

const missatges = {
	INVALID_EMAIL_OR_PASSWORD: "L'usuari o la contrasenya no són correctes.",
	INVALID_USERNAME_OR_PASSWORD: "L'usuari o la contrasenya no són correctes.",
	INVALID_USERNAME: "L'usuari o la contrasenya no són correctes.",
	USERNAME_TOO_SHORT: "L'usuari o la contrasenya no són correctes.",
	USERNAME_TOO_LONG: "L'usuari o la contrasenya no són correctes.",
	COMPTE_SUSPES: "Aquest compte està suspès.",
	EMAIL_NOT_VERIFIED: "Encara no has confirmat el correu: t'hi hem tornat a enviar l'enllaç.",
	INVALID_TOKEN: "L'enllaç ha caducat o ja s'ha fet servir.",
	INVALID_EMAIL: "El correu no és vàlid.",
	USER_ALREADY_EXISTS: "Ja hi ha un compte amb aquest correu.",
	USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "Ja hi ha un compte amb aquest correu.",
	PASSWORD_TOO_SHORT: "La contrasenya ha de tenir almenys 8 caràcters.",
	PASSWORD_TOO_LONG: "La contrasenya és massa llarga.",
};

function error(msg) { $("error").textContent = msg || ""; $("error").classList.remove("gris"); }
// missatge informatiu (en gris) al mateix lloc que els errors
function avis(msg) { error(msg); $("error").classList.add("gris"); }

// ---- temps i dates ----
const duracio = (ms) => {
	const s = Math.floor(ms / 1000);
	return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
};
const dataLlarga = (ms) => new Date(ms).toLocaleString("ca", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
// "avui 10:34", "ahir 10:34", "dj. 10:34" (els darrers dies) o "12/12 10:34"
const quanEs = (ms) => { const h = horaDibuixet(ms); return h.includes("/") ? data(ms) : h.includes(" ") ? h : "avui " + h; };
// temps curt: "45s", "23m", "1h 05m"
const curta = (ms) => {
	const sec = Math.round(ms / 1000);
	if (sec < 60) return sec + "s";
	const min = Math.floor(sec / 60);
	return min < 60 ? min + "m" : Math.floor(min / 60) + "h " + String(min % 60).padStart(2, "0") + "m";
};
// data curta: "25/11 14:03", i amb l'any ("25/11/25 14:03") si no és d'enguany
const data = (ms) => {
	const d = new Date(ms), dos = (n) => String(n).padStart(2, "0");
	const any = d.getFullYear() === new Date().getFullYear() ? "" : "/" + dos(d.getFullYear() % 100);
	return d.getDate() + "/" + dos(d.getMonth() + 1) + any + " " + dos(d.getHours()) + ":" + dos(d.getMinutes());
};

let soc = null;   // usuari de la sessió

// ---- icones i elements ----
// icones senzilles, de línia
const svg = (d) => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="square" aria-hidden="true">' + d + '</svg>';
// bafarada buida (sense comentari) o amb ratlles (en té)
const COMENTARI = svg('<path d="M2.5 3h11v8H7.5l-3 2.5V11h-2z"/>');
const COMENTARI_PLE = svg('<path d="M2.5 3h11v8H7.5l-3 2.5V11h-2z"/><path d="M5 5.8h6M5 8.2h4"/>');
const ESTRELLA_D = '<path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z"/>';
const ESTRELLA = svg(ESTRELLA_D);
const ESTRELLA_PLENA = svg(ESTRELLA_D.replace("<path", '<path fill="currentColor"'));
const GOMA = svg('<path d="M5.6 13.4L2.2 10 9 3.2l4.3 4.3-5.9 5.9zM5.4 6.8l4.3 4.3M6 13.4h7.5"/>');
const LLAPIS = svg('<path d="M11 2.5l2.5 2.5L5.5 13H3v-2.5z"/><path d="M9.5 4l2.5 2.5"/>');
// sense connexió: un wifi fet amb quadrats, ratllat
const SENSE_WIFI = svg('<path d="M1.5 7V3.5h13V7M4.5 10.5V7.5h7v3"/><path d="M6.8 11h2.4v2.4H6.8z" fill="currentColor" stroke="none"/><path d="M1 1l14 14" stroke="var(--fons)" stroke-width="3.6"/><path d="M1.5 1.5l13 13"/>');
// ...al costat del text "sense connexió"
const iconaSenseWifi = () => el("span", { className: "amb-wifi", ariaHidden: "true", innerHTML: SENSE_WIFI });
const PLAY = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 1.5v11l9-5.5z" fill="currentColor"/></svg>';
// un play dins d'un rellotge que torna enrere
const REPREN = svg('<path d="M3 5.2A5.8 5.8 0 1 1 2.2 8.6"/><path d="M2.6 1.9v3.5h3.5"/><path d="M6.7 5.9v4.6l3.8-2.3z" fill="currentColor" stroke="none"/>');
const PAUSA = '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="2.5" y="2" width="3.2" height="10" fill="currentColor"/><rect x="8.3" y="2" width="3.2" height="10" fill="currentColor"/></svg>';
const STOP = '<svg viewBox="0 0 14 14" aria-hidden="true"><rect x="2" y="2" width="10" height="10" fill="currentColor"/></svg>';
const SI = svg('<path d="M2.5 8.5l3.5 3.5 7.5-8"/>');
const NO = svg('<path d="M3.5 3.5l9 9M12.5 3.5l-9 9"/>');
const MES = svg('<path d="M8 2.5v11M2.5 8h11"/>');
// l'altaveu de l'opció del so, amb ones o creuat
const SO_ENCES = svg('<path d="M2 6h2.5L8 3v10L4.5 10H2z"/><path d="M10.5 5.5c.9 1.4.9 3.6 0 5M12.5 3.5c1.9 2.5 1.9 6.5 0 9"/>');
const SO_APAGAT = svg('<path d="M2 6h2.5L8 3v10L4.5 10H2z"/><path d="M10.5 6l4 4M14.5 6l-4 4"/>');
const CLAU = svg('<path d="M1.5 5.5h5v5h-5zM6.5 8h8M11.5 8v2.5M14.5 8v2"/>');
const DESCANS = svg('<path d="M3 6h8v4.2a2.8 2.8 0 0 1-2.8 2.8H5.8A2.8 2.8 0 0 1 3 10.2zM11 7h1.2a1.5 1.5 0 0 1 0 3H11M5.7 2v2M8.3 2v2"/>');
const BROSSA = svg('<path d="M2.5 4.5h11M6 4.5V2.5h4v2M4 4.5l.8 9h6.4l.8-9M6.7 7v4.5M9.3 7v4.5"/>');

const el = (tag, props = {}, ...fills) => { const e = Object.assign(document.createElement(tag), props); e.append(...fills); return e; };
const td = (cls, ...fills) => el("td", cls ? { className: cls } : {}, ...fills);
const boto = (text, onclick) => el("button", { type: "button", className: "enllac", textContent: text, onclick });
const icona = (html, title, onclick) => el("button", { type: "button", className: "icona", innerHTML: html, title, ariaLabel: title, onclick });
const botoValoracio = (fila, t) => {
	const b = icona(contingutValoracio(t.rating), t.rating ? "valoració: " + t.rating + " de 5" : "valora", () => obreEstrelles(b, fila, t));
	b.classList.add("boto-valoracio");
	return b;
};

// datetime-local vol l'hora local en format AAAA-MM-DDTHH:MM
const perInput = (ms) => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
// un temps en dos camps, hores i minuts (.hores-minuts): en minuts, o NaN si és buit o no val. "85" minuts passen a ser 1 h i 25 min
const llegeixHM = (caixa) => {
	const c = [...caixa.querySelectorAll("input")], [h, m] = c.map((x) => Number(x.value));
	return c.some((x) => x.value) && c.every((x) => !x.validity.badInput) && [h, m].every((n) => Number.isInteger(n) && n >= 0) ? h * 60 + m : NaN;
};
function posaHM(caixa, min) {
	const [h, m] = caixa.querySelectorAll("input");
	h.value = min >= 60 ? Math.floor(min / 60) : "";
	m.value = min % 60 || min < 60 ? min % 60 : "";
}
const arreglaHM = (caixa) => { const min = llegeixHM(caixa); if (Number.isInteger(min) && Number(caixa.querySelectorAll("input")[1].value) >= 60) posaHM(caixa, min); };
// "1:02:03", "02:03" o "3" (minuts) -> mil·lisegons
function llegeixDurada(text) {
	const p = text.trim().split(":");
	if (!p.every((x) => /^\d+$/.test(x)) || p.length > 3) return null;
	const n = p.map(Number);
	const s = p.length === 3 ? n[0] * 3600 + n[1] * 60 + n[2] : p.length === 2 ? n[0] * 60 + n[1] : n[0] * 60;
	return s * 1000;
}
