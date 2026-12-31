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
	{ id: "raim", nom: "raïm", temporada: true, icona: "raim.png", color: "raim-color.png", colorFosc: "raim-color-fosc.png", escalfant: "microones-reheating-raim.webp", iconaFosc: "raim-fosc.png", escalfantFosc: "microones-reheating-raim-fosc.webp", silueta: "microones-reheating-raim-silueta.webp", dins: "un raïm" },
	{ id: "monster", nom: "monster", temporada: true, icona: "monster.png", color: "monster-color.png", colorFosc: "monster-color-fosc.png", escalfant: "microones-reheating-monster.webp", silueta: "microones-reheating-monster-silueta.webp", dins: "una llauna de monster" },
];
const MODES = [
	{ id: "cronometre", nom: "cronòmetre", plat: "natxos" },
	{ id: "temporitzador", nom: "temporitzador", plat: "crispetes" },
	{ id: "pomodoro", nom: "pomodoro", plat: "pomodoro" },
];
const modeDe = (id) => menjarDe(id).mode || (MODES.find((x) => x.id === localStorage.getItem("mode-" + id)) || MODES[0]).id;
// en mode fosc, els plats que tenen el paper transparent (l'interior es veuria negre) en fan servir una versió amb l'interior blanc
// (el raïm, a més, té el dibuix diferent: buit en clar i ple en fosc; per això també en té dues icones i dos microones)
// ple: el dibuix de color amb l'interior ple, per a les siluetes del rebost
for (const m of MENJARS) m.ple = m.colorFosc;
const PARELLS_FOSC = [], IMATGES_ESCALFANT = [];   // IMATGES_ESCALFANT: totes les del microones (el tema les pinta d'un cop)
for (const m of MENJARS) {
	IMATGES_ESCALFANT.push(...new Set([m.escalfant, m.escalfantFosc, m.silueta, ...(m.etapes || [])].filter(Boolean)));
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
		if (img.classList.contains("silueta")) continue;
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
	if (esSecret(plat)) return plat.silueta;
	if (!plat.etapes || !enMarxa || !enMarxa.targetMs) return plat.escalfant;
	const fet = (enMarxa.pausedAt ?? Date.now()) - enMarxa.startedAt - enMarxa.pausedMs;
	// la del mig, als 5 minuts; si el temporitzador és tan curt que als 5 minuts ja seria la grossa, al 33 %
	const mig = 5 * 60_000 < 0.66 * enMarxa.targetMs ? 5 * 60_000 : 0.33 * enMarxa.targetMs;
	const etapa = fet >= 0.66 * enMarxa.targetMs ? 2 : fet >= mig ? 1 : 0;
	return plat.etapes[etapa];
}
const menjarDe = (id) => MENJARS.find((x) => x.id === id) || MENJARS[0];
// un de temporada, fins que s'ha escalfat, és un secret: només se'n veu la silueta, i es diu "???"
const esSecret = (m) => !!m.temporada && !desbloquejats.has(m.id);
const nomPlat = (m) => (esSecret(m) ? "???" : m.nom);
const DE_TEMPORADA = "aliment de temporada!";
$("menjar").querySelector(".marca-temporada").textContent = DE_TEMPORADA;
// ---- els plats de temporada que hi ha ara: { plats, expira, noms, formes } (noms: de quina temporada és cadascun; formes: el
// gènere i el nombre de cada plat, per parlar-ne; llocs: a quina zona de la nevera del rebost va; amagats: els que ara no pot
// començar ningú) ----
// Ho diu sempre el servidor, amb el seu rellotge; aquí només es recorda fins que ell torna a contestar (sense
// connexió, fins passada la mitjanit). Encara que aquí en sortís un que no toca, el servidor no el deixa començar
let temporada = { plats: [], expira: 0, llocs: {} }, avisTemporada = null;
try { const t = JSON.parse(localStorage.getItem("temporada")); if (t && Array.isArray(t.plats)) temporada = t; } catch {}
const enTemporada = (m) => !!m.temporada && temporada.plats.includes(m.id) && Date.now() < temporada.expira;
// (un cop desbloquejat, es pot escalfar tot l'any)
const disponible = (m) => !m.temporada || enTemporada(m) || (!esSecret(m) && !(temporada.amagats || []).includes(m.id));
const nomTemporada = (m) => (temporada.noms || {})[m.id] || "";
// el puntet del selector: hi ha un plat de temporada que encara és un secret i que en aquest dispositiu no s'ha vist (es veuen
// en obrir la llista). Mentre s'escalfa no surt, perquè el botó està desactivat, i tampoc no compta com a vist
let temporadaVista = [];
try { const v = JSON.parse(localStorage.getItem("temporada-vista")); if (Array.isArray(v)) temporadaVista = v; } catch {}
function desaTemporadaVista(llista) {
	if (llista.length === temporadaVista.length && llista.every((x) => temporadaVista.includes(x))) return;
	temporadaVista = llista;
	localStorage.setItem("temporada-vista", JSON.stringify(llista));
}
function pintaNovetat() {
	const ara = enMarxa || pomodoro ? [] : MENJARS.filter(enTemporada);
	if (!$("menjars").hidden) desaTemporadaVista([...new Set([...temporadaVista, ...ara.map((m) => m.id)])]);
	const nou = ara.some((m) => esSecret(m) && !temporadaVista.includes(m.id));
	$("menjar").querySelector(".punt-novetat").hidden = !nou;
	$("menjar").ariaLabel = nou ? "menjar, hi ha novetats" : "menjar";   // (sense dir quin: és un secret)
}
function desaTemporada({ plats, queden, noms, formes, llocs, amagats }) {
	const quins = () => MENJARS.filter((m) => enTemporada(m) || disponible(m)).map((m) => m.id + enTemporada(m)).join(), abans = quins();
	temporada = { plats, expira: Date.now() + queden + 60_000, noms, formes, llocs, amagats };   // (un minut de marge, per preguntar-ho)
	localStorage.setItem("temporada", JSON.stringify(temporada));
	// a mitjanit pot canviar (no tothom alhora)
	clearTimeout(avisTemporada);
	avisTemporada = setTimeout(() => carrega(true).catch(() => {}), queden + 1000 + Math.random() * 20_000);
	// (els que ja no hi són tornaran a ser nous la temporada que ve)
	desaTemporadaVista(temporadaVista.filter((id) => plats.includes(id)));
	if (quins() !== abans) triaMenjar(menjar);
	pintaNovetat();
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
const iconaSelector = (m) => (desbloquejats.has(m.id) ? m.color : esSecret(m) ? m.ple : m.icona);
const imgSelector = (m) => el("img", { src: iconaSelector(m), alt: "", className: esSecret(m) ? "silueta" : "" });
function desaDesbloquejats(llista) {
	const nous = new Set(llista);
	if (nous.size === desbloquejats.size && [...nous].every((x) => desbloquejats.has(x))) return;
	desbloquejats = nous;
	pintaFiltrePlats();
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
	const img = $("menjar").querySelector("img");
	img.src = !esSecret(m) && (enMarxa || pomodoro) ? m.icona : iconaSelector(m);
	img.className = esSecret(m) ? "silueta" : "";
	$("menjar").querySelector("span").textContent = nomPlat(m);
	$("menjar").querySelector(".marca-temporada").hidden = !enTemporada(m) || !!(enMarxa || pomodoro);
	// a la llista hi ha els de sempre i els de temporada mentre en són; els altres, a "triar del rebost"
	const llista = MENJARS.filter((x) => !x.temporada || enTemporada(x)), rebost = el("li", { role: "option", ariaSelected: String(!llista.includes(m)), innerHTML: APARTATS.find((a) => a.ruta === "rebost").icona });
	rebost.append("triar del rebost");
	rebost.onclick = () => { tancaMenjars(); triaDelRebost(); };
	$("menjars").replaceChildren(...llista.map((x) => {
		const li = el("li", { role: "option", ariaSelected: String(x.id === id) }, imgSelector(x), nomPlat(x),
			...(x.temporada ? [el("span", { className: "marca-temporada" }, DE_TEMPORADA)] : []));
		li.onclick = () => { triaMenjar(x.id, true); tancaMenjars(); $("menjar").focus(); gatMode(); };
		return li;
	}), rebost);
	pintaNovetat();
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
// com se'n parla, segons el gènere i el nombre que té al panell d'admin: "el raïm", i "el" (per a "el pots escalfar")
function parlaDe(m, { femeni, plural } = (temporada.formes || {})[m.id] || {}) {
	const pronom = plural ? (femeni ? "les" : "els") : femeni ? "la" : "el";
	return { pronom, plat: plural ? pronom + " " + m.nom : Noms.amb(m.nom, femeni ? "f" : "m"), es: plural ? "són" : "és" };
}
// "el raïm només hi és per cap d'any. com el vols escalfar?". Si és un secret, no se'n diu el nom; i si ja no n'és temporada,
// només es pregunta
function diuTemporada(m, forma, quina, secret, passada) {
	const { pronom, plat, es } = parlaDe(m, forma);
	if (passada) return "com vols escalfar " + plat + "?";
	return (secret ? "aquest aliment només hi és" : plat + " només hi " + es) + (quina ? " per " + quina : " uns dies de l'any") + ". com " + (secret ? "el" : pronom) + " vols escalfar?";
}
// el plat triat, només si no s'ha escalfat mai
// (els de temporada: el gat pregunta sempre com es volen escalfar)
function gatMode() { if (menjarDe(menjar).temporada) triaMode(); else if (!desbloquejats.has(menjar)) diuElGat("tutorial-mode-" + menjar, menjarDe(menjar).gat); }
function triaMode() {
	const m = menjarDe(menjar), d = $("tria-mode"), actual = modeDe(menjar);
	d.querySelector(".diu-gat span").textContent = diuTemporada(m, undefined, nomTemporada(m), esSecret(m), !enTemporada(m));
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
function posaPlan(p) { $("pomo-blocs").value = p.blocks; posaHM($("pomo-temps"), p.minutes); $("pomo-descans").value = p.breakMinutes; }
{
	let p = {};
	try { p = JSON.parse(localStorage.getItem("pomodoro")) || {}; } catch {}
	const o = (v, def) => (Number.isInteger(v) ? v : def);
	posaPlan({ blocks: o(p.blocks, 4), minutes: o(p.minutes, 25), breakMinutes: o(p.breakMinutes, 5) });
}
const planPomodoro = () => ({ blocks: Number($("pomo-blocs").value), minutes: llegeixHM($("pomo-temps")), breakMinutes: Number($("pomo-descans").value) });
// un bloc o un temporitzador: d'1 minut a 4 hores (com al servidor)
const tempsValid = (min) => Number.isInteger(min) && min >= 1 && min <= 240;
const MAL_TEMPS = "El temps ha de ser d'1 minut a 4 hores.";
// el primer camp del pomodoro que no val (o null)
const campsMalament = (p) => ["pomo-blocs", "pomo-descans"].map($).find((c) => !c.checkValidity() || c.value === "") || (tempsValid(p.minutes) ? null : $("pomo-temps").querySelector("input:last-of-type"));
for (const c of document.querySelectorAll("#form-crono .hores-minuts")) c.onchange = () => arreglaHM(c);
// la fila només surt amb el pomodoro triat i res en marxa
function mostraConfigPomodoro() {
	const mode = modeDe(menjar), actiu = !!(enMarxa || pomodoro);
	$("pomodoro-config").hidden = mode !== "pomodoro" || actiu;
	$("crispetes-config").hidden = mode !== "temporitzador" || actiu;
	$("mode-config").hidden = !menjarDe(menjar).temporada || actiu;
	$("canvia-mode").textContent = "mode: " + MODES.find((x) => x.id === mode).nom;
}
// els minuts de les crispetes: els últims que s'han fet servir en aquest dispositiu (si no, 25)
posaHM($("crispetes-temps"), Number(localStorage.getItem("crispetes")) || 25);
// sense res en marxa, el rellotge ja diu des d'on començarà: els natxos, de zero (cronòmetre); les crispetes i
// el tomàquet, dels minuts triats (compte enrere). Si els minuts no són vàlids, zero
function tempsInicial() {
	const mode = modeDe(menjar), min = mode === "temporitzador" ? llegeixHM($("crispetes-temps")) : mode === "pomodoro" ? llegeixHM($("pomo-temps")) : 0;
	return tempsValid(min) ? min * 60000 : 0;
}
function pintaRellotgeParat() { if (!enMarxa && !pomodoro) $("rellotge").textContent = duracio(tempsInicial()); }
function tancaMenjars() { $("menjars").hidden = true; $("menjar").ariaExpanded = "false"; }
$("menjar").onclick = () => {
	const obre = $("menjars").hidden;
	$("menjars").hidden = !obre;
	$("menjar").ariaExpanded = String(obre);
	pintaNovetat();
};
document.addEventListener("click", (e) => { if (!e.target.closest(".desplegable")) tancaMenjars(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") tancaMenjars(); });
