// Els plats i el selector, els de temporada i els números del pomodoro i de les crispetes

// ---- menjar (desplegable amb icones) ----
// cada plat, de tres maneres: per triar-lo (icona, en blanc i negre), escalfant-se (el microones amb el plat
// dins, del color del tema) i ja escalfat (color, amb els seus colors de debò, sigui quin sigui el tema).
// El tomàquet va per blocs (pomodoro; al servidor el plat es diu així). Les crispetes, amb un temporitzador:
// al microones, la bossa s'unfla (etapes: al principi, als 5 minuts i quan se n'ha fet el 66 %)
// mode: com compta el temps. Els de temporada només hi són uns dies (els diu el servidor, menjars.ts) i no en tenen
// un de fix: es tria en un pop-up, i cada dispositiu recorda l'últim
const MENJARS = [
	{ id: "natxos", nom: "natxos", mode: "cronometre", gat: "els natxos són un cronòmetre: compten el temps fins que els atures.", icona: "natxos.png", color: "natxos-color.png?v=5", colorFosc: "natxos-color-fosc.png", escalfant: MICROONES_ESCALFANT, dins: "natxos" },
	{ id: "pomodoro", nom: "tomàquet", mode: "pomodoro", gat: "el tomàquet és un pomodoro: blocs de feina amb descansos entremig.", icona: "tomaquet.png", color: "tomaquet-color.png", escalfant: "microones-reheating-pomodoro-a-ma-bw-1.webp?v=2", dins: "un tomàquet" },
	{ id: "crispetes", nom: "crispetes", mode: "temporitzador", gat: "les crispetes són un temporitzador: tria els minuts i el rellotge anirà enrere.", icona: "crispetes.png", color: "crispetes-color.png", colorFosc: "crispetes-color-fosc.png", escalfant: "microones-reheating-crispetes-1.webp?v=2", dins: "una bossa de crispetes",
		etapes: ["microones-reheating-crispetes-1.webp?v=2", "microones-reheating-crispetes-2.webp?v=2", "microones-reheating-crispetes-3.webp?v=2"] },
	{ id: "raim", nom: "raïm", temporada: true, gat: "el raïm només hi és per Cap d'Any. com el vols escalfar?", icona: "raim.png", color: "raim-color.png", colorFosc: "raim-color-fosc.png", escalfant: "microones-reheating-raim.webp", iconaFosc: "raim-fosc.png", escalfantFosc: "microones-reheating-raim-fosc.webp", dins: "un raïm" },
	{ id: "monster", nom: "monster", temporada: true, gat: "el monster només hi és durant els exàmens finals. com el vols escalfar?", icona: "monster.png", color: "monster-color.png", colorFosc: "monster-color-fosc.png", escalfant: "microones-reheating-monster.webp", dins: "una llauna de monster" },
];
const MODES = [
	{ id: "cronometre", nom: "cronòmetre", plat: "natxos" },
	{ id: "temporitzador", nom: "temporitzador", plat: "crispetes" },
	{ id: "pomodoro", nom: "pomodoro", plat: "pomodoro" },
];
const modeDe = (id) => menjarDe(id).mode || (MODES.find((x) => x.id === localStorage.getItem("mode-" + id)) || MODES[0]).id;
// en mode fosc, els plats que tenen el paper transparent (l'interior es veuria negre) en fan servir una versió amb l'interior blanc
// (el raïm, a més, té el dibuix diferent: buit en clar i ple en fosc; per això també en té dues icones i dos microones)
const PARELLS_FOSC = [], IMATGES_ESCALFANT = [];   // IMATGES_ESCALFANT: totes les del microones (el tema les pinta d'un cop)
for (const m of MENJARS) {
	IMATGES_ESCALFANT.push(...new Set([m.escalfant, m.escalfantFosc, ...(m.etapes || [])].filter(Boolean)));
	for (const camp of ["color", "icona", "escalfant"]) {
		const clar = m[camp], fosc = m[camp + "Fosc"];
		if (!fosc) continue;
		PARELLS_FOSC.push([clar, fosc]);
		Object.defineProperty(m, camp, { get: () => (esFosc() ? fosc : clar) });
	}
}
// en canviar de mode, els dibuixos que ja hi ha a la pàgina
function canviaDibuixos() {
	for (const img of document.images) {
		const src = img.getAttribute("src");
		for (const [clar, fosc] of PARELLS_FOSC) {
			if (esFosc() && src === clar) img.src = fosc;
			else if (!esFosc() && src === fosc) img.src = clar;
		}
	}
}
// la imatge del microones ara mateix: amb les crispetes, la bossa segons com de fetes estan
function imatgeEscalfant() {
	const plat = enMarxa || pomodoro ? menjarDe(enMarxa ? enMarxa.food : pomodoro.food) : null;
	if (!plat) return null;
	if (!plat.etapes || !enMarxa || !enMarxa.targetMs) return plat.escalfant;
	const fet = (enMarxa.pausedAt ?? Date.now()) - enMarxa.startedAt - enMarxa.pausedMs;
	// la del mig, als 5 minuts; si el temporitzador és tan curt que als 5 minuts ja seria la grossa, al 33 %
	const mig = 5 * 60_000 < 0.66 * enMarxa.targetMs ? 5 * 60_000 : 0.33 * enMarxa.targetMs;
	const etapa = fet >= 0.66 * enMarxa.targetMs ? 2 : fet >= mig ? 1 : 0;
	return plat.etapes[etapa];
}
const menjarDe = (id) => MENJARS.find((x) => x.id === id) || MENJARS[0];
const DE_TEMPORADA = "*aliment de temporada!";
$("menjar").querySelector(".marca-temporada").textContent = DE_TEMPORADA;
// ---- els plats de temporada que hi ha ara: { plats, expira } ----
// Ho diu sempre el servidor, amb el seu rellotge; aquí només es recorda fins que ell torna a contestar (sense
// connexió, fins passada la mitjanit). Encara que aquí en sortís un que no toca, el servidor no el deixa començar
let temporada = { plats: [], expira: 0 }, avisTemporada = null;
try { const t = JSON.parse(localStorage.getItem("temporada")); if (t && Array.isArray(t.plats)) temporada = t; } catch {}
const disponible = (m) => !m.temporada || (temporada.plats.includes(m.id) && Date.now() < temporada.expira);
function desaTemporada({ plats, queden }) {
	const abans = MENJARS.filter(disponible).length;
	temporada = { plats, expira: Date.now() + queden + 60_000 };   // (un minut de marge, per preguntar-ho)
	localStorage.setItem("temporada", JSON.stringify(temporada));
	// a mitjanit pot canviar (no tothom alhora)
	clearTimeout(avisTemporada);
	avisTemporada = setTimeout(() => carrega(true).catch(() => {}), queden + 1000 + Math.random() * 20_000);
	if (MENJARS.filter(disponible).length !== abans) triaMenjar(menjar);
}
document.addEventListener("visibilitychange", () => {
	if (document.visibilityState === "visible" && soc && !soc.mustChangePassword && Date.now() >= temporada.expira) carrega(true).catch(() => {});
});
// es recorda l'últim menjar triat en aquest dispositiu
let menjar = menjarDe(localStorage.getItem("menjar")).id;
// plats desbloquejats: els que ja has escalfat alguna vegada surten en color al selector; els altres,
// en blanc i negre, per descobrir. Ho diu el servidor; aquí es recorda per pintar-ho bé abans que respongui
let desbloquejats = new Set();
try { desbloquejats = new Set(JSON.parse(localStorage.getItem("desbloquejats")) || []); } catch {}
const iconaSelector = (m) => (desbloquejats.has(m.id) ? m.color : m.icona);
function desaDesbloquejats(llista) {
	const nous = new Set(llista);
	if (nous.size === desbloquejats.size && [...nous].every((x) => desbloquejats.has(x))) return;
	desbloquejats = nous;
	localStorage.setItem("desbloquejats", JSON.stringify(llista));
	triaMenjar(menjar);
}

function triaMenjar(id, recorda) {
	menjar = menjarDe(id).id;
	// (s'ha acabat la temporada)
	if (!enMarxa && !pomodoro && !disponible(menjarDe(menjar))) id = menjar = MENJARS[0].id;
	if (recorda) localStorage.setItem("menjar", menjar);
	const m = menjarDe(menjar);
	mostraConfigPomodoro();
	// mentre s'escalfa (o en el descans del pomodoro), el plat triat surt en blanc i negre: el color ja és al microones
	$("menjar").querySelector("img").src = enMarxa || pomodoro ? m.icona : iconaSelector(m);
	$("menjar").querySelector("span").textContent = m.nom;
	$("menjar").querySelector(".marca-temporada").hidden = !m.temporada || !!(enMarxa || pomodoro);
	$("menjars").replaceChildren(...MENJARS.filter(disponible).map((x) => {
		const li = el("li", { role: "option", ariaSelected: String(x.id === id) }, el("img", { src: iconaSelector(x), alt: "" }), x.nom,
			...(x.temporada ? [el("span", { className: "marca-temporada" }, DE_TEMPORADA)] : []));
		li.onclick = () => { triaMenjar(x.id, true); tancaMenjars(); $("menjar").focus(); gatMode(); };
		return li;
	}));
	pintaPreferit();
	pintaRellotgeParat();
}
// el gat tutorial explica una cosa en un pop-up, un sol cop a cada dispositiu: compta com a vist quan es tanca
function diuElGat(clau, text) {
	const d = $("gat-popup");
	if (d.open || localStorage.getItem(clau) !== null) return;
	d.querySelector(".diu-gat span").textContent = text;
	d.onclose = () => localStorage.setItem(clau, "1");
	d.showModal();
}
$("gat-popup").querySelector("button").onclick = () => $("gat-popup").close();
// el plat triat, només si no s'ha escalfat mai
// (els de temporada: el gat pregunta sempre com es volen escalfar)
function gatMode() { if (menjarDe(menjar).temporada) triaMode(); else if (!desbloquejats.has(menjar)) diuElGat("tutorial-mode-" + menjar, menjarDe(menjar).gat); }
function triaMode() {
	const m = menjarDe(menjar), d = $("tria-mode"), actual = modeDe(menjar);
	d.querySelector(".diu-gat span").textContent = m.gat;
	$("modes").replaceChildren(...MODES.map((x) => {
		const b = el("button", { type: "button", ariaPressed: String(x.id === actual), autofocus: x.id === actual },
			el("span", { className: "dibuix-mode" }, el("img", { src: menjarDe(x.plat).icona, alt: "" }), el("img", { src: menjarDe(x.plat).color, alt: "" })), x.nom);
		b.onclick = () => { localStorage.setItem("mode-" + m.id, x.id); d.close(); triaMenjar(menjar); };
		return b;
	}));
	if (!d.open) d.showModal();
}
$("canvia-mode").onclick = triaMode;
$("tria-mode").onclick = (e) => { if (e.target === $("tria-mode")) $("tria-mode").close(); };
// els números del pomodoro: els últims que s'han fet servir en aquest dispositiu (si no, 4 de 25 amb 5 de descans)
const POMO_CAMPS = [["pomo-blocs", "blocks", 4], ["pomo-minuts", "minutes", 25], ["pomo-descans", "breakMinutes", 5]];
{
	let desat = {};
	try { desat = JSON.parse(localStorage.getItem("pomodoro")) || {}; } catch {}
	for (const [id, camp, def] of POMO_CAMPS) $(id).value = Number.isInteger(desat[camp]) ? desat[camp] : def;
}
const planPomodoro = () => Object.fromEntries(POMO_CAMPS.map(([id, camp]) => [camp, Number($(id).value)]));
// la fila només surt amb el pomodoro triat i res en marxa
function mostraConfigPomodoro() {
	const mode = modeDe(menjar), actiu = !!(enMarxa || pomodoro);
	$("pomodoro-config").hidden = mode !== "pomodoro" || actiu;
	$("crispetes-config").hidden = mode !== "temporitzador" || actiu;
	$("mode-config").hidden = !menjarDe(menjar).temporada || actiu;
	$("canvia-mode").textContent = "mode: " + MODES.find((x) => x.id === mode).nom;
}
// els minuts de les crispetes: els últims que s'han fet servir en aquest dispositiu (si no, 25)
$("crispetes-minuts").value = Number(localStorage.getItem("crispetes")) || 25;
// sense res en marxa, el rellotge ja diu des d'on començarà: els natxos, de zero (cronòmetre); les crispetes i
// el tomàquet, dels minuts triats (compte enrere). Si els minuts no són vàlids, zero
function tempsInicial() {
	const mode = modeDe(menjar), c = mode === "temporitzador" ? $("crispetes-minuts") : mode === "pomodoro" ? $("pomo-minuts") : null;
	return c && c.checkValidity() ? Number(c.value) * 60000 : 0;
}
function pintaRellotgeParat() { if (!enMarxa && !pomodoro) $("rellotge").textContent = duracio(tempsInicial()); }
function tancaMenjars() { $("menjars").hidden = true; $("menjar").ariaExpanded = "false"; }
$("menjar").onclick = () => {
	const obre = $("menjars").hidden;
	$("menjars").hidden = !obre;
	$("menjar").ariaExpanded = String(obre);
};
document.addEventListener("click", (e) => { if (!e.target.closest(".desplegable")) tancaMenjars(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") tancaMenjars(); });
