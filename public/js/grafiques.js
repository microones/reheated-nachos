// Les gràfiques: les barres, el calendari de l'any i els formatgets

// ---- gràfiques d'estadístiques (SVG fet a mà) ----
const SVGNS = "http://www.w3.org/2000/svg";
const sv = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
// vermell = el que es mira; gris clar = la resta; ratlleta negra = el període anterior
let COLOR_ACTUAL = "#f0302a";   // el color del tema
// colors de les gràfiques que no són del tema: depenen del mode (clar o fosc), aplicaTema els posa
let COLOR_RESTA = "#d9d9d9", COLOR_ANTERIOR = "#000000", COLOR_GRAELLA = "#e8e8e8", COLOR_FONS = "#ffffff", COLOR_BUIT = "#ebebeb", COLOR_RESSALT = "#f4f4f4";
// mapa de calor: buit i quatre vermells, del més clar al més fosc (validats: un sol to, esglaons visibles)
// (amb un altre tema, els mateixos esglaons fets amb el seu color: vegeu aplicaTema)
let CALOR = ["#ebebeb", "#f2918c", "#f0302a", "#a91d18", "#5e0d0a"];
// els talls del mapa de calor surten dels dies de cadascú (com a GitHub): els quatre tons es reparteixen els
// dies amb plats en quatre parts, de menys a més temps. Així qui fa estones curtes també té dies intensos.
function llindarsDe(minuts) {
	const v = [...minuts].sort((a, b) => a - b);
	if (!v.length) return [];
	const talls = [0.25, 0.5, 0.75].map((q) => { const i = (v.length - 1) * q, a = v[Math.floor(i)]; return a + (v[Math.ceil(i)] - a) * (i % 1); });
	// rodons, per a la llegenda: de 5 en 5 minuts o, si el més alt és de 2 hores o més, de mitja en mitja hora
	// (cap avall: així el dia que més sempre té el to més fort)
	const hores = talls[2] >= 120;
	return talls.map((x) => { const pas = hores ? 30 : x < 10 ? 1 : 5; return Math.max(pas, Math.floor(x / pas) * pas); });
}
// els que s'han triat a mà (en minuts), o null per als de defecte; es desen al compte i es recorden aquí
let rangsCalor = null;
try { rangsCalor = JSON.parse(localStorage.getItem("rangs-calor")); } catch {}
function recordaRangs(rangs) {
	if (JSON.stringify(rangs || null) === JSON.stringify(rangsCalor)) return;
	rangsCalor = rangs || null;
	if (rangsCalor) localStorage.setItem("rangs-calor", JSON.stringify(rangsCalor)); else localStorage.removeItem("rangs-calor");
	if (veuGrafiques()) mostraEstadistiques();
}
let llindarsPintats = [];
// els colors per a n tons (sense el buit): els quatre de sempre o, si s'han triat més rangs, repartits en una escala
// més ampla: en mode clar comença gairebé blanca, i en mode fosc hi acaba (allà, com més clar, més temps)
const MIN_COLORS = 4, MAX_COLORS = 8;
function tonsCalor(n) {
	const quatre = CALOR.slice(1);
	if (n <= 4) return quatre;
	const fosc = esFosc(), canals = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
	// tan a prop del blanc com es pugui, mentre no es confongui amb els dies buits (amb un tema gris o negre, menys)
	const lluny = (c) => Math.max(...canals(c).map((x, i) => Math.abs(x - canals(COLOR_BUIT)[i]))) >= 18;
	const clar = [0.65, 0.5, 0.35, 0.2].map((t) => barreja(quatre[0], "#ffffff", t)).find(lluny) || quatre[0];
	const escala = fosc ? [...quatre, ...(claror(quatre[3]) < 0.9 ? [barreja(quatre[3], "#ffffff", 0.6)] : [])] : [clar, ...quatre], trams = escala.length - 1;
	return Array.from({ length: n }, (_, i) => {
		const p = i * trams / (n - 1), k = Math.min(trams - 1, Math.floor(p));
		return barreja(escala[k], escala[k + 1], p - k);
	});
}
function obreRangs() {
	pintaRangs(rangsCalor || (llindarsPintats.length ? llindarsPintats : [15, 30, 60]));
	$("fila-restableix").hidden = !rangsCalor;
	$("rangs").showModal();
}
// una fila per color; els que passen de quatre es poden treure
// (cada tall s'escriu en hores i minuts; aquí, en minuts, o NaN si és buit)
const valorsRangs = () => [...document.querySelectorAll("#files-rangs label")].map(llegeixHM);
function pintaRangs(talls) {
	const n = talls.length + 1, tons = tonsCalor(n), darrer = el("span");
	const mostra = (i) => el("i", { style: "background:" + tons[i] });
	const pintaDarrer = () => { const v = valorsRangs().at(-1); darrer.textContent = (Number.isInteger(v) ? hmCurt(v) : "—") + " o més"; };
	const camp = (max, i, que) => el("input", { type: "number", min: 0, max, step: 1, inputMode: "numeric", placeholder: "0", ariaLabel: "tall " + (i + 1) + ", " + que, oninput: pintaDarrer });
	$("files-rangs").replaceChildren(...talls.map((v, i) => {
		const h = camp(24, i, "hores"), m = camp(59, i, "minuts");
		const tall = el("span", { className: "tall" }, h, "h", m, "min");
		if (Number.isInteger(v)) posaHM(tall, v);
		tall.onchange = () => arreglaHM(tall);
		return el("div", { className: "fila-rang" }, el("label", {}, mostra(i), "menys de", tall),
			...(n > MIN_COLORS ? [icona(NO, "treu aquest color", () => pintaRangs(valorsRangs().filter((_, k) => k !== i)))] : []));
	}), el("div", { className: "fila-rang" }, el("span", { className: "darrer-rang" }, mostra(n - 1), darrer)));
	pintaDarrer();
	$("error-rangs").textContent = "";
	$("afegeix-rang").hidden = n >= MAX_COLORS;
}
// un color més, al final: el tall nou, a la mateixa distància que hi ha entre els dos darrers
$("afegeix-rang").onclick = () => {
	const v = valorsRangs(), [x, y] = v.slice(-2), nou = y + Math.max(5, y - x);
	pintaRangs([...v, nou <= 1440 ? nou : NaN]);
	[...$("files-rangs").querySelectorAll("input")].at(-1).select();
};
async function desaRangs(rangs) {
	const botons = $("rangs").querySelectorAll("button");
	$("error-rangs").textContent = "";
	for (const b of botons) b.disabled = true;
	try {
		recordaRangs((await api("api/account/settings", { heatRanges: rangs })).heatRanges);
		$("rangs").close();
	} catch (err) { $("error-rangs").textContent = err.message; }
	finally { for (const b of botons) b.disabled = false; }
}
$("form-rangs").onsubmit = (e) => {
	e.preventDefault();
	const v = valorsRangs();
	if (!v.every((n, i) => Number.isInteger(n) && n >= 1 && n <= 1440 && (!i || n > v[i - 1]))) return void ($("error-rangs").textContent = "han de ser temps sencers, de menys a més i com a molt de 24 h.");
	desaRangs(v);
};
$("restableix-rangs").onclick = () => desaRangs(null);
$("rangs").onclick = (e) => { if (e.target === $("rangs")) $("rangs").close(); };
const nivellCalor = (min, llindars) => min <= 0 ? 0 : 1 + llindars.filter((l) => min >= l).length;
// "sempre" no té període anterior amb què comparar
const NOMS_ANTERIOR = { dia: "el dia anterior", setmana: "la setmana anterior", mes: "el mes anterior", any: "l'any anterior", sempre: null };
const NOMS_ACTUAL = { dia: "aquest dia", setmana: "aquesta setmana", mes: "aquest mes", any: "aquest any", sempre: "tot" };
// temps curt per a eixos i bafarades: "45 min", "2 h", "1 h 05 min"
const hmCurt = (min) => { min = Math.round(min); return min < 60 ? min + " min" : Math.floor(min / 60) + " h" + (min % 60 ? " " + String(min % 60).padStart(2, "0") + " min" : ""); };

// franges del període: hores (dia), dies (setmana i mes) o mesos (any)
function franges(ini, fi) {
	const r = [];
	const y = ini.getFullYear(), m = ini.getMonth(), d = ini.getDate();
	if (vista === "dia") for (let h = 0; h < 24; h++) r.push([new Date(y, m, d, h), new Date(y, m, d, h + 1)]);
	else if (vista === "any") for (let i = 0; i < 12; i++) r.push([new Date(y, i, 1), new Date(y, i + 1, 1)]);
	else if (vista === "sempre" && sempreAnual(ini, fi)) for (let a = y; a < fi.getFullYear() + (fi.getMonth() ? 1 : 0); a++) r.push([new Date(a, 0, 1), new Date(a + 1, 0, 1)]);
	else if (vista === "sempre") for (let x = new Date(y, m, 1); x < fi; x = new Date(x.getFullYear(), x.getMonth() + 1, 1)) r.push([x, new Date(x.getFullYear(), x.getMonth() + 1, 1)]);
	else for (let x = new Date(ini); x < fi; x = new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1)) r.push([x, new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1)]);
	return r;
}
// minuts de cada franja: [totes les etiquetes, només la triada]. Per hores, cada sessió es
// reparteix entre les hores que ocupa; per dies i mesos compta on comença, com la taula
const msFranja = (t, a, b) => vista === "dia"
	? Math.max(0, Math.min(t.endedAt, b.getTime()) - Math.max(t.startedAt, a.getTime()))
	: t.startedAt >= a.getTime() && t.startedAt < b.getTime() ? t.endedAt - t.startedAt : 0;
// les etiquetes d'una franja, de més a menys temps: [[nom, minuts], ...] (les que no en tenen no hi són)
function etiquetesFranja(a, b) {
	const per = new Map();
	for (const t of cronos()) {
		const ms = msFranja(t, a, b), k = clauEtiqueta(t);
		// (sense etiqueta, només si s'ha triat)
		if (ms && compta(t) && (k || triades.size)) per.set(k, [t.label.trim() || "sense etiqueta", (per.get(k)?.[1] ?? 0) + ms / 60000, k]);
	}
	return [...per.values()].sort((x, y) => y[1] - x[1]);
}
// una barra a trossos: [[color, minuts], ...] en l'ordre del formatget (les juntes a "altres", un sol tros). Només les triades, si n'hi ha
function trossosFranja([a, b], colors) {
	const per = new Map([...colors.values()].map((c) => [c, 0]));
	for (const t of cronos()) {
		const ms = msFranja(t, a, b), c = colors.get(clauEtiqueta(t)) ?? colorAltres();
		if (ms && compta(t)) per.set(c, (per.get(c) ?? 0) + ms / 60000);
	}
	return [...per].filter((x) => x[1] > 0);
}
function minutsPerFranja(fr) {
	return fr.map(([a, b]) => {
		let tot = 0, sel = 0;
		for (const t of cronos()) {
			const ms = msFranja(t, a, b);
			tot += ms;
			if (compta(t)) sel += ms;
		}
		return [tot / 60000, sel / 60000];
	});
}
const msEntre = (a, b) => cronos().reduce((s, t) => s + (compta(t) && t.startedAt >= a && t.startedAt < b ? t.endedAt - t.startedAt : 0), 0);
function nomFranja(a) {
	if (vista === "dia") return String(a.getHours()).padStart(2, "0") + ":00–" + String(a.getHours() + 1).padStart(2, "0") + ":00";
	if (vista === "any") return a.toLocaleDateString("ca", { month: "long", year: "numeric" });
	if (vista === "sempre") return franjaAnual ? String(a.getFullYear()) : a.toLocaleDateString("ca", { month: "long", year: "numeric" });
	return a.toLocaleDateString("ca", { weekday: "long", day: "numeric", month: "short" });
}
let franjaAnual = false;   // a "sempre": si cada barra és un any (si no, un mes)
const MESOS = ["gen", "feb", "març", "abr", "maig", "juny", "jul", "ag", "set", "oct", "nov", "des"];
function etiquetaX(a, i) {
	if (vista === "dia") return i % 6 === 0 ? String(i) + " h" : "";
	if (vista === "setmana") return ["dl", "dt", "dc", "dj", "dv", "ds", "dg"][i];
	if (vista === "mes") return [0, 7, 14, 21, 28].includes(i) ? String(i + 1) : "";
	// "sempre": els anys; o els mesos, amb l'any al gener (i al primer)
	if (vista === "sempre") return franjaAnual ? String(a.getFullYear()) : a.getMonth() === 0 || i === 0 ? MESOS[a.getMonth()] + " " + String(a.getFullYear()).slice(2) : MESOS[a.getMonth()];
	return MESOS[i];
}
// pas "rodó" de l'eix: com a molt `linies` línies
function pasEix(max, linies = 4) {
	for (const p of [5, 10, 15, 30, 60, 120, 180, 240, 360, 600, 1200, 1800, 3000, 6000, 12000, 30000]) if (max / p <= linies) return p;
	return Math.ceil(max / linies);
}
// barra rectangular, sense arrodonir, com la resta de l'app
const barra = (x, y, w, h, color) => sv("rect", { x, y, width: w, height: h, fill: color });

// bafarada compartida per les gràfiques; el text sempre amb textContent
function mostraBafarada(caixa, x, y, linies) {
	let b = caixa.querySelector(".bafarada");
	if (!b) { b = el("div", { className: "bafarada", role: "status" }); caixa.append(b); }
	b.replaceChildren(...linies.map(([text, cls]) => el("div", cls ? { className: cls } : {}, ...[text].flat())));
	b.hidden = false;
	// a sobre de la gràfica (fora del dibuix), alineada amb el que s'assenyala: així no tapa res de la gràfica
	const w = caixa.clientWidth, bw = b.offsetWidth;
	b.style.left = Math.max(0, Math.min(w - bw, x - bw / 2)) + "px";
	b.style.top = -(b.offsetHeight + 6) + "px";
}
// les línies de les etiquetes ([nom, minuts, clau], de més a menys temps), amb el seu color, i "la resta" (de les triades, si n'hi ha)
function liniesEtiquetes(vistes, tot, colors) {
	const quadre = (k) => { const c = colors.get(k) ?? colorAltres(); return el("i", { style: `background:${c};border-color:${voraDe(c)}` }); };
	const fila = (nom, min, k) => [el("span", {}, ...(k !== undefined ? [quadre(k)] : []), nom), el("span", {}, hmCurt(min))];
	const resta = tot - vistes.reduce((s, x) => s + x[1], 0);
	return [...vistes.map(([nom, min, k]) => [fila(nom, min, k), "etiqueta-bafarada"]),
		...(vistes.length && resta >= 0.5 ? [[fila(triades.size ? "les altres triades" : "la resta", resta), "etiqueta-bafarada gris"]] : [])];
}
const amagaBafarada = (caixa) => { const b = caixa.querySelector(".bafarada"); if (b) b.hidden = true; };

// com surt la bafarada d'una gràfica:
// - amb el ratolí, en passar per sobre (i se'n va en sortir);
// - amb un clic o un toc, es queda fixada fins que es toca el mateix, un altre punt o fora de la gràfica.
//   Al mòbil és l'única manera: mantenir el dit apretat fa coses del navegador (seleccionar text, menús).
// `de(target)` diu quin element de la gràfica s'assenyala (o null); `mostra(element)` el mostra; `amaga()` ho treu tot
function bafaradesDe(svg, contenidor, de, mostra, amaga) {
	let fixat = null;
	const torna = () => fixat != null ? mostra(fixat) : amaga();
	svg.addEventListener("pointermove", (e) => {
		if (e.pointerType !== "mouse") return;
		const x = de(e.target);
		x != null ? mostra(x) : torna();
	});
	svg.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") torna(); });
	svg.addEventListener("click", (e) => {
		// (null = res; un 0 sí que és un element: la primera porció d'un formatge)
		const x = de(e.target);
		if (x == null || x === fixat) { fixat = null; return amaga(); }
		fixat = x;
		mostra(x);
	});
	// tocar fora de la gràfica la treu
	contenidor.classList.add("amb-bafarada");
	contenidor.desfixa = () => { fixat = null; amaga(); };
}
document.addEventListener("click", (e) => {
	for (const c of document.querySelectorAll(".amb-bafarada")) if (!c.contains(e.target)) c.desfixa();
});
const clau = (color, text, ratlla) => el("span", { className: "clau" }, el("i", { className: ratlla ? "ratlla" : "", style: "background:" + color }), text);

// el període triat: una barra per franja, desglossada per etiquetes (cadascuna amb el color del formatget, i la
// que té més temps a baix). Amb etiquetes triades, la seva part a baix (si n'hi ha una de sola, en vermell) i la resta en gris a sobre; el període anterior, una ratlleta negra a la seva altura
function pintaComparacio(ini, fi, nom, nomTriada, colors) {
	const desglossa = triades.size !== 1 && colors.size > 0;
	// "aquesta setmana" només si és l'actual; si no, el nom del període ("2025", "novembre del 2025"...)
	const nomActual = despl === 0 ? NOMS_ACTUAL[vista] : nom;
	const anterior = periode(despl - 1);   // null a "sempre"
	const nomAnt = NOMS_ANTERIOR[vista];
	franjaAnual = vista === "sempre" && sempreAnual(ini, fi);
	const fr = franges(ini, fi), frAnt = anterior ? franges(anterior[0], anterior[1]) : [];
	const act = minutsPerFranja(fr), ant = minutsPerFranja(frAnt).map((x) => x[1]);
	const n = fr.length;
	const caixa = $("grafica-periode");
	// baixa a l'ordinador, perquè no ocupi mitja pantalla; una mica més alta al mòbil, que és estret
	// els marges creixen amb la lletra (al mòbil, amb la lletra del sistema més gran, els eixos també ho són);
	// a la dreta se'n deixa una mica perquè l'última etiqueta no surti de la caixa
	const esc = Math.max(1, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16);
	const W = Math.max(200, Math.floor(caixa.getBoundingClientRect().width) || 600), H = W > 500 ? 72 : 110;
	const esq = Math.round(46 * esc), dret = Math.round(8 * esc), dalt = 8, baixEix = Math.round(22 * esc);
	const pw = W - esq - dret, sw = pw / n;
	const max = Math.max(...act.map((x) => x[0]), ...ant.slice(0, n), 1);
	const pas = pasEix(max, H < 100 ? 2 : 3), sostre = Math.ceil(max / pas) * pas;
	const yDe = (min) => dalt + H - (min / sostre) * H;
	const qui = nomTriada ? nomTriada + ", " : "";
	// viewBox: si mai fos més ample que la caixa, s'encongeix en lloc de sobresortir
	const svg = sv("svg", { width: W, height: dalt + H + baixEix, viewBox: `0 0 ${W} ${dalt + H + baixEix}`, class: "barres", role: "img", "aria-label": "temps (" + qui + nomActual + ")" + (nomAnt ? " comparat amb " + nomAnt : "") });
	for (let v = 0; v <= sostre; v += pas) {
		svg.append(sv("line", { x1: esq, x2: W - dret, y1: yDe(v), y2: yDe(v), stroke: COLOR_GRAELLA, "stroke-width": 1 }));
		const t = sv("text", { x: esq - 6, y: yDe(v) + 4, "text-anchor": "end", class: "eix" }); t.textContent = v ? hmCurt(v) : "0"; svg.append(t);
	}
	const fons = sv("rect", { y: dalt, height: H, fill: COLOR_RESSALT, visibility: "hidden" });
	svg.append(fons);
	const wb = Math.max(3, Math.min(sw * 0.62, 24));
	fr.forEach(([a], i) => {
		const cx = esq + sw * i + sw / 2, x = cx - wb / 2;
		const [tot, sel] = act[i];
		// la resta (gris) a sobre de la part triada (vermell), amb 2px de blanc entremig
		if (tot - sel > 0) {
			const yTop = yDe(tot), yBase = sel > 0 ? yDe(sel) - 2 : dalt + H;
			if (yBase - yTop > 0.5) svg.append(barra(x, yTop, wb, yBase - yTop, COLOR_RESTA));
		}
		if (desglossa) {
			let y = dalt + H;
			for (const [color, min] of trossosFranja(fr[i], colors)) {
				const h = (min / sostre) * H, buit = h > 3 ? 1 : 0;   // un píxel de fons entre tros i tros
				y -= h;
				const tros = barra(x, y + buit, wb, h - buit, color);
				if (voraDe(color) !== color && h - buit > 2 && wb > 4) for (const [k, v] of Object.entries({ x: x + 0.5, y: y + buit + 0.5, width: wb - 1, height: h - buit - 1, stroke: voraDe(color) })) tros.setAttribute(k, v);
				svg.append(tros);
			}
		} else if (sel > 0) svg.append(barra(x, yDe(sel), wb, dalt + H - yDe(sel), COLOR_ACTUAL));
		// si no hi caben tots els mesos (mòbil), un de cada dos
		// si no hi caben totes les etiquetes, només una de cada `salt`
		const salt = vista === "any" && sw < 30 ? 2 : vista === "sempre" ? Math.max(1, Math.ceil(44 * esc / sw)) : 1;
		const lx = vista === "sempre" && !franjaAnual ? (i % salt === 0 ? etiquetaX(a, i) : "") : i % salt ? "" : etiquetaX(a, i);
		if (lx) { const t = sv("text", { x: cx, y: dalt + H + Math.round(16 * esc), "text-anchor": "middle", class: "eix" }); t.textContent = lx; svg.append(t); }
	});
	// ratlletes del període anterior, per sobre de les barres
	fr.forEach((_, i) => {
		if (!frAnt[i] || !(ant[i] > 0)) return;
		const cx = esq + sw * i + sw / 2, w = Math.min(wb + 8, sw - 1);
		svg.append(sv("line", { x1: cx - w / 2, x2: cx + w / 2, y1: yDe(ant[i]), y2: yDe(ant[i]), stroke: COLOR_ANTERIOR, "stroke-width": 2, "stroke-linecap": "round" }));
	});
	// zona sensible: tota la franja, no només la barra; també amb el teclat
	fr.forEach(([a, b], i) => {
		const [tot, sel] = act[i];
		// de què és el temps de la barra: les tres etiquetes amb més temps (amb una de sola triada, ja se sap)
		const top = triades.size === 1 || (mirant && !mirant.shareLabels) ? [] : etiquetesFranja(a, b).slice(0, 3);
		const hit = sv("rect", { x: esq + sw * i, y: dalt, width: sw, height: H, fill: "transparent", tabindex: 0,
			"aria-label": nomFranja(a) + ": " + hmCurt(sel) + (nomTriada ? " de " + nomTriada + " (" + hmCurt(tot) + " en total)" : "") + top.map(([e, m]) => ", " + e + " " + hmCurt(m)).join("") + (nomAnt ? "; " + nomAnt + ": " + hmCurt(ant[i] || 0) : "") });
		const mostra = () => {
			fons.setAttribute("x", esq + sw * i); fons.setAttribute("width", sw); fons.setAttribute("visibility", "visible");
			// si amb totes tres el quadre surt per dalt de la pantalla, les que hi càpiguen
			for (let quantes = top.length; quantes >= 0; quantes--) {
				const linies = [[hmCurt(sel) + (nomTriada ? " de " + nomTriada : ""), "valor"], [nomFranja(a), "gris"]];
				linies.push(...liniesEtiquetes(top.slice(0, quantes), sel, colors));
				if (nomTriada) linies.push(["total: " + hmCurt(tot), "gris"]);
				if (frAnt[i]) linies.push([nomAnt + " (" + nomFranja(frAnt[i][0]) + "): " + hmCurt(ant[i]), "gris"]);
				mostraBafarada(caixa, esq + sw * i + sw / 2, yDe(Math.max(tot, ant[i] || 0)), linies);
				if (caixa.querySelector(".bafarada").getBoundingClientRect().top >= 0) break;
			}
		};
		hit.mostra = mostra;
		hit.addEventListener("focus", mostra); hit.addEventListener("blur", amaga);
		svg.append(hit);
	});
	function amaga() { fons.setAttribute("visibility", "hidden"); amagaBafarada(caixa); }
	bafaradesDe(svg, caixa, (t) => t.closest("rect[tabindex]"), (hit) => hit.mostra(), amaga);
	caixa.replaceChildren(svg);
	$("llegenda-periode").replaceChildren(
		...(desglossa ? [] : [clau(COLOR_ACTUAL, nomTriada || nomActual)]),
		...(nomTriada ? [clau(COLOR_RESTA, "la resta")] : []),
		...(nomAnt ? [clau(COLOR_ANTERIOR, nomAnt, true)] : []));
	// la mateixa informació en una taula, per a qui no pot llegir la gràfica
	$("dades-periode").replaceChildren(
		el("thead", {}, el("tr", {}, el("th", {}, ""),
			el("th", { className: "temps" }, nomTriada || nomActual),
			...(nomTriada ? [el("th", { className: "temps" }, "total")] : []),
			...(nomAnt ? [el("th", { className: "temps" }, nomAnt)] : []))),
		el("tbody", {}, ...fr.map(([a], i) => el("tr", {}, td("", nomFranja(a)), td("temps", hmCurt(act[i][1])),
			...(nomTriada ? [td("temps gris", hmCurt(act[i][0]))] : []),
			...(nomAnt ? [td("temps gris", frAnt[i] ? hmCurt(ant[i]) : "—")] : [])))));
}

// total del període (de l'etiqueta triada, si n'hi ha) i diferència amb l'anterior. Si el període
// encara corre, es compara amb l'anterior fins al mateix moment, perquè sigui just
function pintaResum(ini, fi, nomTriada) {
	// "sempre": el total, quants plats i la mitjana per dia amb plats escalfats
	if (vista === "sempre") {
		const plats = cronos().filter(compta);
		const total = plats.reduce((s, t) => s + t.endedAt - t.startedAt, 0);
		const dies = new Set(plats.map((t) => clauDia(new Date(t.startedAt)))).size;
		$("resum-periode").replaceChildren(...(nomTriada ? [nomTriada + ": "] : []), el("strong", {}, hm(total)), el("span", { className: "gris" },
			" | " + textPlats(nPlats(plats)) + (dies ? " | " + hmCurt(total / dies / 60000) + " de mitjana els dies que n'has escalfat" : "")));
		return;
	}
	const [iniAnt, fiAnt] = periode(despl - 1);
	const enCurs = Date.now() < fi.getTime();
	const limAnt = enCurs ? iniAnt.getTime() + (Date.now() - ini.getTime()) : fiAnt.getTime();
	const total = msEntre(ini.getTime(), fi.getTime());
	const ant = msEntre(iniAnt.getTime(), Math.min(limAnt, fiAnt.getTime()));
	const quants = nPlats(cronos().filter((t) => compta(t) && t.startedAt >= ini.getTime() && t.startedAt < fi.getTime()));
	const ref = NOMS_ANTERIOR[vista] + (enCurs ? " fins al mateix moment" : "");
	let dif;
	if (!total && !ant) dif = "sense temps ni ara ni " + ref;
	else if (!ant) dif = ref + " no hi havia res";
	else {
		const d = total - ant, pct = Math.round((d / ant) * 100);
		// menys d'un minut de diferència ja és "igual"
		dif = Math.round(Math.abs(d) / 60000) === 0 ? "igual que " + ref
			: (d > 0 ? "↑ " : "↓ ") + hmCurt(Math.abs(d) / 60000) + (d > 0 ? " més" : " menys") + " que " + ref + " (" + (pct > 0 ? "+" : "−") + Math.abs(pct) + " %)";
	}
	$("resum-periode").replaceChildren(...(nomTriada ? [nomTriada + ": "] : []), el("strong", {}, hm(total)), el("span", { className: "gris" }, (quants ? " | " + textPlats(quants) : "") + " | " + dif));
}

// gràfiques que no es volen veure (es trien a la configuració; es recorda aquí per pintar bé de seguida)
const FORMATGET = '<circle cx="12" cy="12" r="8.5"/><path d="M12 12V3.5M12 12l7.4 4.2"/>';
const GRAFIQUES = [["temps", "barres amb el temps", '<path d="M3.5 20.5h17M6 20.5v-7M12 20.5v-14M18 20.5v-10" />'], ["plats", "formatget dels plats", FORMATGET],
	["etiquetes", "formatget de les etiquetes", FORMATGET], ["calendari", "calendari de l'any", '<path d="M3.5 5.5h17v15h-17zM3.5 10h17M8 3v4M16 3v4M8 14h2M14 14h2M8 17.5h2"/>'],
	["valoracions", "les teves valoracions", '<path d="M12 3.2l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>']];
// les avançades: només surten si s'afegeixen (settings.advancedCharts), i només les veu qui les ha afegides
const AVANCADES = [["mitjanes", "valoració mitjana de cada etiqueta o plat", '<path d="M3.5 6.5h11M3.5 12h7M3.5 17.5h13"/><circle cx="17" cy="6.5" r="2"/><circle cx="13" cy="12" r="2"/><circle cx="19" cy="17.5" r="2"/>'],
	["evolucio", "com van canviant les valoracions", '<path d="M3.5 3.5v17h17M6.5 15.5l4-5 3.5 3 5.5-7"/>']];
let grafiquesAvancades = new Set();
try { grafiquesAvancades = new Set(JSON.parse(localStorage.getItem("grafiques-avancades"))); } catch {}
let grafiquesAmagades = new Set(["plats", "etiquetes"]);   // si no s'han triat mai, sense els formatgets
try { grafiquesAmagades = new Set(JSON.parse(localStorage.getItem("grafiques-amagades")) || grafiquesAmagades); } catch {}
function recordaGrafiques({ hiddenCharts, advancedCharts }) {
	const noves = new Set(hiddenCharts || []), avancades = new Set(advancedCharts || []);
	const igual = (a, b) => a.size === b.size && [...a].every((g) => b.has(g)), res = igual(noves, grafiquesAmagades) && igual(avancades, grafiquesAvancades);
	grafiquesAmagades = noves;
	grafiquesAvancades = avancades;
	posaAvancades();
	if (res) return;
	localStorage.setItem("grafiques-amagades", JSON.stringify([...noves]));
	localStorage.setItem("grafiques-avancades", JSON.stringify([...avancades]));
	if (veuGrafiques()) mostraEstadistiques();
}

// ---- formatgets ----
// porcions de la més grossa a la més petita, sempre en tons del color del tema (separats entre ells, i amb
// el blanc de 2 px entre porció i porció); a partir de la sisena, juntes a "altres". "Altres" i "sense
// etiqueta" van en dos tons molt clars del tema, perquè es vegi que no són una etiqueta com les altres
const MAX_PORCIONS = 5;
// cinc tons del tema que es distingeixin: d'un color fosc, cap al blanc; d'un de clar, cap al negre;
// d'un de mitjà, alternant (així dues porcions del costat no s'assemblen)
const tonsFormatget = () => {
	const c = COLOR_ACTUAL, ll = claror(c), blanc = (t) => barreja(c, "#ffffff", t), negre = (t) => barreja(c, "#000000", t);
	// (en mode fosc, els tons foscos es perdrien sobre el fons: cap al clar, si el color no ho és ja)
	if (esFosc() && ll > 0.75) return [c, negre(0.2), negre(0.35), negre(0.48), negre(0.6)];
	if (ll < 0.3 || esFosc()) return [c, blanc(0.3), blanc(0.5), blanc(0.64), blanc(0.76)];
	if (ll > 0.75) return [c, negre(0.25), negre(0.45), negre(0.62), negre(0.78)];
	return [c, negre(0.5), blanc(0.5), negre(0.78), blanc(0.72)];
};
// (cap al fons: en mode fosc, foscos)
const colorAltres = () => barreja(COLOR_ACTUAL, COLOR_FONS, !esFosc() ? 0.8 : claror(COLOR_ACTUAL) > 0.75 ? 0.74 : 0.6), colorSenseEtiqueta = () => barreja(COLOR_ACTUAL, COLOR_FONS, !esFosc() ? 0.9 : claror(COLOR_ACTUAL) > 0.75 ? 0.84 : 0.75);
const percent = (ms, total) => { const p = (ms / total) * 100; return p < 1 ? "<1 %" : Math.round(p) + " %"; };
// el temps de cada cosa (clau(t) → { nom, ms }) dels plats que comencen dins el període
function repartiment(ini, fi, clau, nom, filtre = () => true) {
	const per = new Map();
	for (const t of cronos()) {
		if (t.startedAt < ini.getTime() || t.startedAt >= fi.getTime() || !filtre(t)) continue;
		const k = clau(t), e = per.get(k) || { clau: k, nom: nom(t), ms: 0 };
		e.ms += t.endedAt - t.startedAt;
		per.set(k, e);
	}
	return [...per.values()].sort((a, b) => b.ms - a.ms);
}
// el formatget: les porcions (en ordre: { nom, ms, color, icona? }), la llegenda a sota i la bafarada en
// passar-hi o tocar-les (amb el dibuix del plat, si en té)
function pintaFormatget(lloc, llegenda, porcions, descripcio) {
	const total = porcions.reduce((s, p) => s + p.ms, 0);
	const caixa = lloc.parentElement;
	amagaBafarada(caixa);
	const C = 100, R = 96, mida = 200;
	const svg = sv("svg", { width: mida, height: mida, viewBox: `0 0 ${mida} ${mida}`, role: "img", "aria-label": descripcio });
	if (!total) {
		svg.append(sv("circle", { cx: C, cy: C, r: R - 0.5, fill: "none", stroke: colorSenseEtiqueta(), "stroke-width": 1 }));
		lloc.replaceChildren(svg);
		llegenda.replaceChildren(el("li", { className: "gris" }, "res en aquest període"));
		return;
	}
	const punt = (a, r) => [C + r * Math.sin(a), C - r * Math.cos(a)];   // angle 0 = a dalt, en sentit horari
	let a0 = 0;
	const formes = porcions.map((p, i) => {
		const a1 = a0 + (p.ms / total) * 2 * Math.PI, mig = (a0 + a1) / 2;
		const [x0, y0] = punt(a0, R), [x1, y1] = punt(a1, R);
		const d = porcions.length === 1
			? `M ${C} ${C - R} A ${R} ${R} 0 1 1 ${C} ${C + R} A ${R} ${R} 0 1 1 ${C} ${C - R} Z`
			: `M ${C} ${C} L ${x0} ${y0} A ${R} ${R} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1} ${y1} Z`;
		const forma = sv("path", { d, fill: p.color, stroke: COLOR_FONS, "stroke-width": porcions.length === 1 ? 0 : 2, "stroke-linejoin": "round" });
		forma.dataset.i = i;
		svg.append(forma);
		p.mig = porcions.length === 1 ? 0 : mig;
		a0 = a1;
		return forma;
	});
	lloc.replaceChildren(svg);
	// la llegenda, al costat, ja diu el nom i les xifres: assenyalar una porció hi marca la seva línia
	// (i passar per sobre d'una línia, la seva porció)
	const mostra = (i) => {
		formes.forEach((f, j) => { f.style.opacity = j === i ? 1 : 0.35; });
		[...llegenda.children].forEach((li, j) => li.classList.toggle("marcada", j === i));
	};
	const amaga = () => { formes.forEach((f) => { f.style.opacity = 1; }); for (const li of llegenda.children) li.classList.remove("marcada"); };
	bafaradesDe(svg, caixa, (t) => (t.dataset && t.dataset.i !== undefined ? Number(t.dataset.i) : null), mostra, amaga);
	llegenda.onpointerover = (e) => { const li = e.target.closest("li"); if (li && e.pointerType === "mouse") mostra([...llegenda.children].indexOf(li)); };
	llegenda.onpointerleave = (e) => { if (e.pointerType === "mouse") amaga(); };
	llegenda.replaceChildren(...porcions.map((p) => el("li", {},
		el("i", { style: "background:" + p.color }),
		...(p.icona ? [el("img", { src: p.icona, alt: "" })] : []),
		el("span", { className: "nom-formatget", title: p.nom }, p.nom),
		el("span", { className: "xifra" }, el("strong", {}, hmCurt(p.ms / 60000)), " | " + percent(p.ms, total)))));
}
// les cinc més grosses, i la resta juntes a "altres"
function retalla(llista) {
	if (llista.length <= MAX_PORCIONS + 1) return llista;
	const resta = llista.slice(MAX_PORCIONS);
	return [...llista.slice(0, MAX_PORCIONS), { clau: "\u0000altres", nom: "altres (" + resta.length + ")", ms: resta.reduce((s, x) => s + x.ms, 0), altres: true }];
}
// quins plats s'han escalfat (de l'etiqueta triada, si n'hi ha), cadascun amb el seu dibuix
function pintaFormatgetPlats(ini, fi, nomTriada) {
	const tons = tonsFormatget();
	const porcions = retalla(repartiment(ini, fi, (t) => t.food || "natxos", (t) => menjarDe(t.food).nom, compta))
		.map((p, i) => ({ ...p, color: p.altres ? colorAltres() : tons[i], icona: p.altres ? null : menjarDe(p.clau).color }));
	document.querySelector("#bloc-plats .titol-formatget").textContent = nomTriada ? "plats | " + nomTriada : "plats";
	pintaFormatget($("pastis-plats"), $("llegenda-plats"), porcions, "plats escalfats" + (nomTriada ? " amb l'etiqueta " + nomTriada : ""));
}
// com es reparteix el temps entre les etiquetes ("sense etiqueta", en un to molt clar)
function porcionsEtiquetes(ini, fi) {
	const tons = tonsFormatget();
	let n = 0;
	return retalla(repartiment(ini, fi, clauEtiqueta, (t) => t.label.trim() || "sense etiqueta"))
		.map((p) => ({ ...p, color: p.altres ? colorAltres() : p.clau === "" ? colorSenseEtiqueta() : tons[n++] ?? colorAltres() }));
}
// el color de cada etiqueta del període a les barres i a la taula: el que té al formatget. Buit si no n'hi ha cap
// (tot "sense etiqueta"): llavors les barres van del color del tema
function colorsEtiquetes(ini, fi) {
	const porcions = porcionsEtiquetes(ini, fi), colors = new Map(porcions.filter((p) => !p.altres).map((p) => [p.clau, p.color]));
	if (![...colors.keys()].some((k) => k !== "")) return new Map();
	if (porcions.some((p) => p.altres)) for (const p of repartiment(ini, fi, clauEtiqueta, () => "")) if (!colors.has(p.clau)) colors.set(p.clau, colorAltres());
	// amb diverses de triades, les que són a "altres" prenen el to d'una que no s'ha triat (que ara es veu en gris): així no es confonen
	if (triades.size > 1) {
		const lliures = tonsFormatget().filter((c) => ![...triades].some((k) => colors.get(k) === c));
		for (const k of triades) if (colors.get(k) === colorAltres()) colors.set(k, lliures.shift() ?? colorAltres());
	}
	return colors;
}
// els dos tons més clars porten una vora, perquè es vegin sobre el fons
const voraDe = (c) => c === colorAltres() || c === colorSenseEtiqueta() ? barreja(COLOR_ACTUAL, COLOR_FONS, 0.45) : c;
function pintaFormatgetEtiquetes(ini, fi, colors, nomTriada) {
	// (amb diverses de triades, només aquestes, amb el mateix color que a les barres)
	const porcions = !triades.size ? porcionsEtiquetes(ini, fi) : retalla(repartiment(ini, fi, clauEtiqueta, (t) => t.label.trim() || "sense etiqueta", compta))
		.map((p) => ({ ...p, color: p.altres ? colorAltres() : colors.get(p.clau) ?? COLOR_ACTUAL }));
	document.querySelector("#bloc-etiquetes .titol-formatget").textContent = "etiquetes" + (nomTriada ? " | " + nomTriada : "");
	pintaFormatget($("pastis-etiquetes"), $("llegenda-etiquetes"), porcions, "temps per etiqueta");
}

// mapa de calor de l'any del període triat (de l'etiqueta triada, si n'hi ha):
// un quadradet per dia, setmanes en columnes
function pintaCalor(any, nomTriada, colors) {
	const caixa = $("calor");
	const gener = new Date(any, 0, 1), desembre = new Date(any + 1, 0, 1);
	const despGener = (gener.getDay() + 6) % 7;   // dilluns = 0
	const minuts = new Map(), etiquetes = new Map();   // de cada dia, el temps i com es reparteix entre les etiquetes
	const desglossa = triades.size !== 1 && !(mirant && !mirant.shareLabels);
	for (const t of cronos()) {
		const d = new Date(t.startedAt), dia = clauDia(d), min = (t.endedAt - t.startedAt) / 60000, k = clauEtiqueta(t);
		if (d.getFullYear() !== any || !compta(t)) continue;
		minuts.set(dia, (minuts.get(dia) || 0) + min);
		if (!desglossa || (!k && !triades.size)) continue;
		if (!etiquetes.has(dia)) etiquetes.set(dia, new Map());
		const per = etiquetes.get(dia);
		per.set(k, [t.label.trim() || "sense etiqueta", (per.get(k)?.[1] ?? 0) + min, k]);
	}
	// al perfil d'un amic, un punt als dies que tu també vas escalfar alguna cosa
	const meus = new Set(mirant ? totsElsCronos.map((t) => clauDia(new Date(t.startedAt))) : []);
	let diesJunts = 0;
	// (al perfil d'un amic, els que ha triat ell)
	const triats = mirant ? mirant.rangs : rangsCalor;
	const llindars = triats || llindarsDe(minuts.values());
	const tons = tonsCalor(llindars.length + 1);
	if (!mirant) llindarsPintats = llindars;
	const dies = Math.round((desembre - gener) / 86400000);
	const columnes = Math.ceil((dies + despGener) / 7);
	const esq = 24, dalt = 16;
	const espai = Math.max(10, Math.min(14, Math.floor(((caixa.clientWidth || 600) - esq) / columnes)));
	const c = espai - 2;
	const svg = sv("svg", { width: esq + columnes * espai, height: dalt + 7 * espai, role: "img",
		"aria-label": "temps " + (nomTriada ? "de " + nomTriada + " " : "") + "de cada dia del " + any });
	["dl", "", "dc", "", "dv", "", ""].forEach((n, i) => { if (n) { const t = sv("text", { x: 0, y: dalt + i * espai + c - 1, class: "eix" }); t.textContent = n; svg.append(t); } });
	const avui = new Date(); avui.setHours(23, 59, 59);
	let diesAmb = 0, totalMin = 0;
	for (let i = 0; i < dies; i++) {
		const d = new Date(any, 0, 1 + i);
		if (d > avui) break;
		const col = Math.floor((i + despGener) / 7), fila = (i + despGener) % 7;
		if (d.getDate() === 1) { const t = sv("text", { x: esq + col * espai, y: 10, class: "eix" }); t.textContent = MESOS[d.getMonth()]; svg.append(t); }
		const min = minuts.get(clauDia(d)) || 0;
		if (min > 0) { diesAmb++; totalMin += min; }
		const q = sv("rect", { x: esq + col * espai, y: dalt + fila * espai, width: c, height: c, fill: min > 0 ? tons[nivellCalor(min, llindars) - 1] : CALOR[0] });
		q.dataset.text = d.toLocaleDateString("ca", { weekday: "long", day: "numeric", month: "long" });
		q.dataset.min = min;
		// les tres etiquetes amb més temps d'aquell dia, com a les barres
		q.top = [...(etiquetes.get(clauDia(d))?.values() ?? [])].sort((a, b) => b[1] - a[1]).slice(0, 3);
		svg.append(q);
		if (min > 0 && meus.has(clauDia(d))) {
			diesJunts++;
			q.dataset.junts = "1";
			svg.append(sv("circle", { cx: esq + col * espai + c / 2, cy: dalt + fila * espai + c / 2, r: c / 5, class: "punt-junts" }));
		}
	}
	// bafarada amb el punter (365 quadrets no poden ser tots tabulables: el resum de sota té les xifres)
	// el quadret assenyalat es marca amb una vora negra
	const marc = sv("rect", { width: c + 1, height: c + 1, fill: "none", stroke: COLOR_ANTERIOR, "stroke-width": 1.2, visibility: "hidden", "pointer-events": "none" });
	svg.append(marc);
	bafaradesDe(svg, caixa.parentElement, (t) => t.closest("rect[data-text]"), (q) => {
		marc.setAttribute("x", q.getAttribute("x") - 0.5); marc.setAttribute("y", q.getAttribute("y") - 0.5); marc.setAttribute("visibility", "visible");
		const r = q.getBoundingClientRect(), base = caixa.parentElement.getBoundingClientRect();
		const min = Number(q.dataset.min);
		// si amb totes tres el quadre surt per dalt de la pantalla, les que hi càpiguen
		for (let quantes = q.top.length; quantes >= 0; quantes--) {
			mostraBafarada(caixa.parentElement, r.left - base.left + r.width / 2, r.top - base.top,
				[[min ? hmCurt(min) + (nomTriada ? " de " + nomTriada : "") : "res", "valor"], [q.dataset.text, "gris"], ...(q.dataset.junts ? [["tu també vas escalfar", "gris"]] : []), ...liniesEtiquetes(q.top.slice(0, quantes), min, colors)]);
			if (caixa.parentElement.querySelector(".bafarada").getBoundingClientRect().top >= 0) break;
		}
	}, () => { marc.setAttribute("visibility", "hidden"); amagaBafarada(caixa.parentElement); });
	caixa.replaceChildren(svg);
	// l'any en curs: es veu el final (els dies més recents)
	if (any === new Date().getFullYear()) caixa.scrollLeft = caixa.scrollWidth;
	$("any-calor").textContent = String(any) + (nomTriada ? " | " + nomTriada : "");
	$("resum-calor").textContent = diesAmb ? diesAmb + (diesAmb === 1 ? " dia" : " dies") + " | " + hm(totalMin * 60000) : "cap plat escalfat aquest any.";
	if (diesJunts) $("resum-calor").append(" | ", el("span", { className: "clau-junts" }, el("i"), diesJunts + (diesJunts === 1 ? " dia" : " dies") + " tu també"));
	// els talls. Si tots són de menys d'una hora, amb la unitat només al final ("< 15 | 15–25 | 25–35 | 35+ min");
	// si no, en hores i minuts ("< 45 min | 45 min–1 h 05 | 1 h 05–1 h 25 | 1 h 25+"). Si dos són iguals, el to
	// d'entremig no surt
	const hores = llindars.at(-1) >= 60;
	const x = (min) => !hores ? String(min) : hmCurt(min).replace(/( h \d+) min$/, "$1");
	$("llegenda-calor").replaceChildren(...(!llindars.length ? [] : [
		clau(tons[0], "< " + x(llindars[0])),
		...llindars.slice(1).flatMap((l, i) => l > llindars[i] ? [clau(tons[i + 1], x(llindars[i]) + "–" + x(l))] : []),
		clau(tons.at(-1), x(llindars.at(-1)) + "+" + (hores ? "" : " min"))]),
		...(mirant || esDemo() ? [] : [icona(LLAPIS, "tria els rangs", obreRangs)]));
}

// quan la caixa de les gràfiques canvia d'amplada (finestra, barra de desplaçament, mida de la lletra...),
// es tornen a dibuixar a la mida nova
let tempsRedibuixa = null, ampleDibuixat = 0;
new ResizeObserver(() => {
	const ample = Math.floor($("grafica-periode").getBoundingClientRect().width);
	if (!ample || ample === ampleDibuixat) return;
	clearTimeout(tempsRedibuixa);
	tempsRedibuixa = setTimeout(() => { ampleDibuixat = ample; if (veuGrafiques()) mostraEstadistiques(); }, 150);
}).observe($("grafica-periode"));
