// El rebost: la nevera on cadascú ensenya els plats que vol, amb la resta al calaix; i la dels amics, al seu perfil

// els de cadascú: { <plat>: quan el va escalfar per primer cop }, i què té a cada lloc de la nevera (nevera.ts). Els meus vénen
// amb els plats (api/timers) i també hi són sense connexió
let rebostMeu = {}, neveraMeva = null;
const quanPrimer = (ms) => { const d = new Date(ms); return "el dia " + d.toLocaleDateString("ca", { day: "numeric", month: "numeric", year: "numeric" }) + " a les " + hora(ms); };
// un plat. Bloquejat, només se'n veu la silueta (feta amb el dibuix que té l'interior ple)
const dibuixRebost = (m, obert) => el("img", { className: obert ? "" : "silueta", src: obert ? m.color : m.ple || m.color, alt: "", width: 72, height: 72 });
// tots els plats, com una vitrina. nota: el que es diu a sota del nom de cadascun
function pintaVitrina(lloc, dades, clica, plats = MENJARS, nota = () => "") {
	lloc.replaceChildren(...plats.map((m) => {
		const obert = m.id in dades;
		const b = el("button", { type: "button", className: "prestatge" + (obert ? "" : " bloquejat") }, dibuixRebost(m, obert), el("span", {}, obert ? m.nom : "???"), el("small", {}, obert ? nota(m) : ""));
		b.onclick = () => clica(m);
		return el("li", {}, b);
	}));
}

// ---- la nevera ----
// El dibuix fa 990 x 922 (logos/nevera.py); tot el que hi va a sobre es posa en aquestes mides.
const AMPLE = 990, ALT = 922;
// quin tros se'n veu: [esquerra, dalt, dreta, baix]
const VISTES = { oberta: [176, 8, 976, 918], prestatges: [182, 84, 612, 548], porta: [580, 72, 978, 560], calaix: [184, 396, 612, 548], congelador: [174, 536, 614, 904] };
// els llocs de cada zona: [esquerra, on s'aguanta, ample, alt]. Els tres primers de la porta són darrere del prestatge de les begudes
const LLOCS_NEVERA = {
	prestatges: [[214, 238, 122, 124], [338, 238, 122, 124], [462, 238, 122, 124], [214, 410, 122, 146], [338, 408, 122, 146], [462, 405, 122, 146]],
	porta: [[606, 512, 108, 158], [716, 512, 108, 158], [826, 514, 108, 158], [606, 345, 108, 150], [716, 344, 108, 150], [824, 348, 108, 150]],
	congelador: [[214, 659, 184, 98], [400, 659, 184, 98], [214, 742, 184, 72], [400, 738, 184, 72], [214, 840, 184, 88], [400, 840, 184, 88]],
};
// on es clica per acostar-se a cada zona
const ZONES = { prestatges: [212, 98, 376, 310], porta: [594, 100, 350, 440], calaix: [212, 410, 376, 132], congelador: [206, 548, 382, 296] };
const NOM_ZONA = { prestatges: "els prestatges", porta: "la porta", congelador: "el congelador", calaix: "el calaix" };
const ON_ES = { prestatges: "al prestatge", porta: "a la porta", congelador: "al congelador" };
const ZONA_BUIDA = { prestatges: "encara no hi ha res per posar als prestatges.", porta: "encara no hi ha cap beguda.", congelador: "encara no hi ha cap aliment congelat." };
// els que sobren, amuntegats al calaix: [centre x, centre y, mida, gir]
const PILA = [[398, 503, 84, 12], [296, 507, 84, 9], [500, 507, 84, -10], [347, 503, 84, -6], [449, 503, 84, 16], [245, 507, 84, -14], [551, 503, 84, -18]];
const CAIXA_PILA = [214, 455, 370, 85];

const pos = (e, [x, y, w, h], [X, Y, W, H] = [0, 0, AMPLE, ALT]) => { Object.assign(e.style, { left: (x - X) / W * 100 + "%", top: (y - Y) / H * 100 + "%", width: w / W * 100 + "%", height: h / H * 100 + "%" }); return e; };
const zonaDe = (m) => (temporada.llocs || {})[m.id] || "prestatges";
// (un plat pot ser-hi més d'un cop, sempre a la seva zona)
const posatA = (nevera, id) => Object.keys(LLOCS_NEVERA).find((z) => nevera[z].includes(id));
const quantsPosats = (nevera, id) => Object.values(nevera).flat().filter((f) => f === id).length;
const neveraBuida = () => Object.fromEntries(Object.entries(LLOCS_NEVERA).map(([z, l]) => [z, l.map(() => null)]));
// sencera (oberta) o acostada a una zona: ho diu l'adreça (#porta...), i així enrere també val. Al rebost, "edita" és la
// nevera sencera amb el llapis; al perfil d'un amic, "tancada" és la caixa
const vistaBase = () => (apartat === "rebost" ? "oberta" : "tancada");
const vistaNevera = () => { const v = location.hash.slice(1); return Object.hasOwn(VISTES, v) || (v === "edita" && apartat === "rebost") ? v : vistaBase(); };
const repinta = () => { if (apartat === "rebost") pintaMeuRebost(); else if (amicObert && obert && obert.rebost) pintaRebostAmic(); };
function vesVista(vista, substitueix) {
	// (nevera: s'hi ha arribat des d'aquí mateix, i enrere hi torna)
	history[substitueix ? "replaceState" : "pushState"](substitueix ? history.state : { nevera: true }, "", location.pathname + location.search + (vista === vistaBase() ? "" : "#" + vista));
	repinta();
}
// la fletxa: de la zona a tota la nevera i, d'allà, al perfil de l'amic. Fals si ja no es pot tirar més enrere (i llavors surt de la pàgina)
function neveraEnrere() {
	const vista = vistaNevera();
	if (vista === vistaBase()) return false;
	if (history.state && history.state.nevera) history.back(); else vesVista(vista === "oberta" ? vistaBase() : "oberta", true);
	return true;
}
// ---- la meva, sempre sencera a la primera pantalla ----
// La mida la fa el CSS (`.rebost`, a estil.css) amb el lloc que queda. Aquí només es tria com es col·loca la resta: en pantalles
// horitzontals baixes, al costat; i si amb la capçalera de sempre no hi ha prou lloc, primer es fa petita i després s'amaga el logo
const formaRebost = (ample, alt, em) => (ample <= alt * 1.05 || alt >= 30 * em ? null : { estreta: (ample - Math.min(ample * 0.62, alt * 0.879)) / 2 < 16 * em, senseLogo: alt < 17 * em });
const ALT_JUST = 240;
function encaixaRebost() {
	const c = document.documentElement.classList, es = apartat === "rebost" && !$("vista-rebost").hidden, calaix = es && vistaNevera() === "calaix";
	const costat = es && formaRebost(innerWidth, innerHeight, parseFloat(getComputedStyle(document.documentElement).fontSize));
	c.toggle("rebost", es);
	c.toggle("al-calaix", calaix);
	c.toggle("rebost-costat", !!costat);
	c.toggle("rebost-estret", !!costat && costat.estreta);
	if (calaix && !costat) return;   // (la capçalera es queda com era)
	c.remove("rebost-compacte");
	c.toggle("rebost-sense-logo", !!costat && costat.senseLogo);
	if (!es || costat) return;
	if ($("nevera").clientHeight < ALT_JUST) c.add("rebost-compacte");
	if ($("nevera").clientHeight < ALT_JUST) c.add("rebost-sense-logo");
}
// l'ample de la nevera sencera, encara que ara se'n vegi una zona
const ampleSencera = () => { const [x0, y0, x1, y1] = VISTES.oberta, n = $("nevera"); return Math.min(n.clientWidth, n.clientHeight * (x1 - x0) / (y1 - y0)); };
// si els llocs d'una zona ja són prou grans per al dit (44 px) sense acostar-s'hi
const prouGran = (z) => Math.min(...LLOCS_NEVERA[z].flatMap(([, , w, h]) => [w, h])) * ampleSencera() / (VISTES.oberta[2] - VISTES.oberta[0]) >= 44;
// (en girar el mòbil, en canviar la finestra o si surt un avís)
const midaRebost = () => { if (apartat === "rebost" && !$("vista-rebost").hidden) pintaMeuRebost(); };
new ResizeObserver(midaRebost).observe($("nevera"));
addEventListener("resize", midaRebost);

// La meva, la d'un amic (`qui`: el seu nom) o, per triar què s'escalfa, la d'un pop-up (`tria`: què es fa amb el plat clicat).
// on: { lloc, titol, enrere, buida, vitrina, nom, surt, vista, ves }; de: { dades, nevera, qui, plats, tria, edita }
// (edita: amb el llapis; { tria, estampa, obre }, vegeu "omplir la nevera")
function pintaNevera(on, de) {
	const { vista, ves } = on, zona = vista === "oberta" ? null : vista, nevera = de.nevera || neveraBuida();
	const oberts = MENJARS.filter((m) => m.id in de.dades), { edita } = de;
	const hiHa = zona && zona !== "calaix" && oberts.some((m) => zonaDe(m) === zona);
	on.titol.textContent = zona ? NOM_ZONA[zona] : on.nom;
	on.buida.textContent = !zona || zona === "calaix" || hiHa ? "" : ZONA_BUIDA[zona];
	const diu = zona ? "torna a tota la nevera" : on.surt;
	on.enrere.title = on.enrere.ariaLabel = diu || "";
	on.enrere.classList.toggle("amagada", !diu);
	on.vitrina.hidden = zona !== "calaix";
	const directe = !!de.tria && !esTactil();   // (amb el ratolí, es tria de la nevera sencera; amb el dit, primer s'obre la zona)
	// (a la meva, els plats que ja es veuen prou grans es toquen des de la nevera sencera; la resta de la zona l'acosta)
	const toca = (z) => directe || (on.lloc === $("nevera") && !edita && (!esTactil() || prouGran(z)));
	const clica = (m) => (de.tria ? de.tria(m) : obrePlatRebost(m, de));
	// (per triar, al calaix només hi ha els que no es veuen a la nevera)
	if (zona === "calaix") pintaVitrina(on.vitrina, de.dades, (m) => clica(m), MENJARS.filter((m) => !de.tria || !posatA(nevera, m.id)), (m) => { const n = quantsPosats(nevera, m.id); return n ? ON_ES[posatA(nevera, m.id)] + (n > 1 ? " (" + n + ")" : "") : ""; });

	let d = on.lloc.firstElementChild;
	if (!d) {
		const capa = (c) => el("div", { className: c }), part = (c) => el("i", { className: "part " + c, ariaHidden: "true" });
		d = el("div", { className: "nevera", tabIndex: -1 }, el("div", { className: "dibuix" }, part("calaix"), part("dins-calaix"), capa("pila"), capa("begudes"), part("prestatge-begudes"),
			el("img", { src: "nevera-oberta.webp", alt: "", draggable: false }), capa("aliments")));
		pos(d.querySelector(".pila"), CAIXA_PILA);
		on.lloc.append(d);
	}
	// el tros que se'n veu
	const [x0, y0, x1, y1] = VISTES[vista], w = x1 - x0, h = y1 - y0;
	const teniaFocus = d.contains(document.activeElement), canvia = d.dataset.vista !== undefined && d.dataset.vista !== vista;
	if (canvia) { d.classList.add("mou"); clearTimeout(d.mou); d.mou = setTimeout(() => d.classList.remove("mou"), 350); }   // (l'animació, només en acostar-se)
	d.dataset.vista = vista;
	d.classList.toggle("acostada", !!zona);
	d.classList.toggle("estampant", !!edita && !!edita.tria);
	d.style.setProperty("--proporcio", w / h);
	pos(d.firstElementChild, [0, 0, AMPLE, ALT], [x0, y0, w, h]);

	// (si no ha canviat res, no es torna a fer: amb un botó a mig prémer es perdria)
	const ara = JSON.stringify([vista, nevera, de.dades, de.qui, temporada.llocs, edita && [edita.tria], Object.keys(LLOCS_NEVERA).map(toca), esFosc()]);
	if (d.dataset.ara === ara) return;
	d.dataset.ara = ara;
	const alCalaix = oberts.filter((m) => !posatA(nevera, m.id) && zonaDe(m) !== "congelador").slice(0, PILA.length);   // (els congelats no s'hi veuen)
	d.querySelector(".pila").replaceChildren(...alCalaix.map((m, i) => { const [x, y, mida, gir] = PILA[i], im = pos(el("img", { src: m.color, alt: "" }), [x - mida / 2, y - mida / 2, mida, mida], CAIXA_PILA); im.style.rotate = gir + "deg"; return im; }).reverse());
	const begudes = [], aliments = [], capa = d.querySelector(".aliments");
	for (const [z, llocs] of Object.entries(LLOCS_NEVERA)) llocs.forEach(([x, y, ample, alt], i) => {
		const m = nevera[z][i] && menjarDe(nevera[z][i]), on = [x, y - alt, ample, alt], seva = zona === z || (vista === "oberta" && toca(z));
		if (!m && !(edita && (!zona || z === zona))) return;
		const im = m && el("img", { src: m.color, alt: "", draggable: false }), darrere = z === "porta" && i < 3;
		if (m && darrere) begudes.push(pos(el("div", { className: "lloc" }, im), on));
		if (edita && (!zona || z === zona)) {
			// un + a cada lloc buit on pot anar algun plat. (Es fan servir sempre els mateixos botons: si es refessin, passant-hi el
			// dit per sobre es perdria)
			const b = capa.querySelector(`[data-lloc="${z}${i}"]`) || el("button", { type: "button" }), hiVa = edita.tria && (edita.tria === "goma" ? !!m : zonaDe(menjarDe(edita.tria)) === z);
			if (!m && !oberts.some((x) => zonaDe(x) === z)) return;
			b.dataset.lloc = z + i;
			b.className = "lloc editable" + (m ? "" : " buit") + (hiVa ? " hi-va" : "");
			b.ariaLabel = (m ? m.nom : "lloc buit") + ", " + ON_ES[z];
			b.replaceChildren(...(m ? (darrere ? [] : [im]) : ["+"]));
			return aliments.push(pos(b, on));
		}
		// (amb tota la nevera a la vista, els que són massa petits per tocar-los només es veuen: es clica la zona)
		const b = seva ? el("button", { type: "button", className: "lloc", ariaLabel: m.nom }, ...(darrere ? [] : [im])) : !darrere ? el("div", { className: "lloc" }, im) : null;
		if (!b) return;
		if (seva) b.onclick = () => clica(m);
		aliments.push(pos(b, on));
	});
	const zones = [];
	if (vista === "oberta" && !edita) for (const [z, on] of Object.entries(ZONES)) {
		if (directe && z !== "calaix") continue;
		const b = pos(el("button", { type: "button", className: "zona", ariaLabel: NOM_ZONA[z] }), on);
		b.onclick = () => ves(z);
		zones.push(b);
	}
	if (directe) aliments.push(...zones); else aliments.unshift(...zones);   // (a sota dels plats que es poden tocar)
	// des de qualsevol zona on es vegi, el calaix també s'obre
	if (zona === "prestatges" && !edita) { const b = pos(el("button", { type: "button", className: "zona", ariaLabel: NOM_ZONA.calaix }), ZONES.calaix); b.onclick = () => ves("calaix", true); aliments.push(b); }
	d.querySelector(".begudes").replaceChildren(...begudes);
	if (aliments.length !== capa.children.length || aliments.some((b, i) => b !== capa.children[i])) capa.replaceChildren(...aliments);
	if (teniaFocus && canvia) d.focus({ preventScroll: true });
}

function pintaMeuRebost() {
	const v = $("vista-rebost"), potEditar = connexio && !provisional && Object.keys(rebostMeu).length > 0, edita = vistaNevera() === "edita" && potEditar;
	if (!edita) segell = null;
	// (al mòbil, amb un plat triat, la nevera s'acosta a la seva zona)
	const vista = edita ? (segell && segell !== "goma" && pocAmple() ? zonaDe(menjarDe(segell)) : "oberta") : vistaNevera() === "edita" ? "oberta" : vistaNevera();
	$("edita-rebost").hidden = !potEditar;
	$("edita-rebost").classList.toggle("fet", edita);
	if (edita) $("edita-rebost").textContent = "fet"; else $("edita-rebost").innerHTML = LLAPIS;
	$("edita-rebost").title = $("edita-rebost").ariaLabel = edita ? "fet" : "omple la nevera";
	pintaPaleta(edita);
	encaixaRebost();
	pintaNevera({ lloc: $("nevera"), titol: v.querySelector("h2"), enrere: v.querySelector(".enrere"), buida: $("rebost-buit"), vitrina: $("vitrina"), nom: "el rebost", surt: "torna al microones", vista, ves: vesVista },
		{ dades: rebostMeu, nevera: neveraMeva, qui: null, plats: null, edita: edita ? { tria: segell } : null });
	if (edita) v.querySelector(".enrere").title = v.querySelector(".enrere").ariaLabel = "fet";
}
$("vista-rebost").querySelector(".enrere").onclick = (e) => { if (neveraEnrere()) e.preventDefault(); };
// al perfil d'un amic, el rebost és una caixa ("el rebost de la Maia") amb els plats que té; clicant-la, s'obre a tota la pàgina
// els de la caixa: de cada zona de la nevera, els tres que hi té més cops (si empaten, els de més amunt). Si és buida, els
// últims que ha desbloquejat, el més nou primer
function destacats(nevera, dades) {
	const dalt = (z) => (a, b) => { const l = LLOCS_NEVERA[z]; return l[a][1] - l[a][3] - (l[b][1] - l[b][3]) || a - b; };
	const te = Object.keys(LLOCS_NEVERA).flatMap((z) => {
		const posats = nevera[z].map((_, i) => i).sort(dalt(z)).map((i) => nevera[z][i]).filter(Boolean);
		return [...new Set(posats)].sort((a, b) => quantsPosats(nevera, b) - quantsPosats(nevera, a)).slice(0, 3);
	});
	return (te.length ? te : Object.keys(dades).sort((a, b) => dades[b] - dades[a]).slice(0, 5)).map(menjarDe);
}
function pintaRebostAmic() {
	const v = $("rebost-amic"), vista = vistaNevera(), tancat = vista === "tancada", nom = "el rebost " + Noms.de(nomDe(obert), obert.gender);
	$("perfil-amic").classList.toggle("nomes-rebost", !tancat);
	$("caixa-rebost").hidden = !tancat;
	$("rebost-obert").hidden = tancat;
	if (tancat) {
		const te = destacats(obert.nevera || neveraBuida(), obert.rebost);
		$("caixa-rebost").querySelector("strong").textContent = nom;
		return $("plats-caixa-rebost").replaceChildren(...(te.length ? te.map((m) => el("img", { src: m.color, alt: m.nom, title: m.nom })) : [el("span", { className: "gris" }, "encara és buit")]));
	}
	pintaNevera({ lloc: $("nevera-amic"), titol: v.querySelector("h2"), enrere: v.querySelector(".enrere"), buida: v.querySelector(".zona-buida"), vitrina: $("vitrina-amic"), nom, surt: "torna al perfil", vista, ves: vesVista },
		{ dades: obert.rebost, nevera: obert.nevera, qui: Noms.amb(nomDe(obert), obert.gender), plats: obert.timers });
}
$("rebost-amic").querySelector(".enrere").onclick = neveraEnrere;
$("caixa-rebost").onclick = () => { vesVista("oberta"); scrollTo(0, 0); };

// ---- omplir la nevera, amb el llapis ----
// Cada lloc buit té un +: es toca i es tria què hi va. O bé es tria primer un plat de la paleta de sota i es va posant, com
// un segell, a cada lloc que es toca o per on es passa (si el primer ja el té, es treu). La goma treu el que hi hagi
let segell = null;   // l'id d'un plat, "goma" o null
const pocAmple = () => (document.documentElement.classList.contains("rebost-costat") ? !prouGran("prestatges") : $("vista-rebost").clientWidth < 480);
$("edita-rebost").onclick = () => { if (vistaNevera() === "edita") neveraEnrere(); else { vesVista("edita"); $("edita-rebost").focus({ preventScroll: true }); } };
function pintaPaleta(edita) {
	const p = $("paleta");
	p.hidden = !edita;
	const ara = JSON.stringify([edita, segell, Object.keys(rebostMeu), esFosc()]);
	if (p.dataset.ara === ara) return;
	p.dataset.ara = ara;
	const focus = p.contains(document.activeElement) ? document.activeElement.dataset.id : null;
	p.replaceChildren(...(!edita ? [] : [...MENJARS.filter((m) => m.id in rebostMeu).map((m) => [m.id, m.nom, el("img", { src: m.color, alt: "" })]), ["goma", "treu", el("span", { className: "goma", innerHTML: GOMA })]].map(([id, nom, dibuix]) => {
		const b = el("button", { type: "button", ariaPressed: String(segell === id) }, dibuix, el("span", {}, nom));
		b.dataset.id = id;
		b.onclick = () => { segell = segell === id ? null : id; pintaMeuRebost(); };
		return b;
	})));
	if (focus) p.querySelector(`[data-id="${focus}"]`)?.focus({ preventScroll: true });
}
// un gest: de quan es toca el primer lloc fins que s'aixeca el dit. Es desa en acabar
let segellTreu = null;
const llocDe = (e) => { const b = e && e.closest && e.closest("#nevera [data-lloc]"); return b ? [b.dataset.lloc.slice(0, -1), Number(b.dataset.lloc.slice(-1))] : null; };
const hiVaSegell = (z) => !!segell && (segell === "goma" || zonaDe(menjarDe(segell)) === z);
function estampa(lloc) {
	if (!lloc || !hiVaSegell(lloc[0])) return;
	const [z, i] = lloc, hiHa = (neveraMeva || neveraBuida())[z][i];
	segellTreu ??= segell === "goma" || hiHa === segell;
	const nou = !segellTreu ? segell : segell === "goma" || hiHa === segell ? null : hiHa;
	if (nou !== hiHa) mouNevera((n) => { n[z][i] = nou; });
}
$("nevera").addEventListener("pointerdown", (e) => {
	const lloc = llocDe(e.target);
	if (e.button || !e.isPrimary || !lloc || !hiVaSegell(lloc[0])) return;
	segellTreu = null;
	estampa(lloc);
	const mou = (v) => { if (v.pointerId === e.pointerId) estampa(llocDe(document.elementFromPoint(v.clientX, v.clientY))); };
	const fi = (v) => {
		if (v.pointerId !== e.pointerId) return;
		removeEventListener("pointermove", mou);
		for (const x of ["pointerup", "pointercancel"]) removeEventListener(x, fi);
		desaNevera();
	};
	addEventListener("pointermove", mou);
	for (const x of ["pointerup", "pointercancel"]) addEventListener(x, fi);
});
$("nevera").addEventListener("click", (e) => {
	const lloc = llocDe(e.target);
	if (!lloc || segell === "goma" && e.detail) return;
	if (!hiVaSegell(lloc[0])) return triaPerNevera(...lloc);
	if (e.detail) return;   // (ja s'ha posat en tocar-lo; amb el teclat, ara)
	segellTreu = null;
	estampa(lloc);
	desaNevera();
});
// es veu de seguida i es desa a part, d'un en un i amb tot el que hagi canviat mentrestant; si no es pot, torna com estava.
// Fins que és desat, el que digui el servidor no la trepitja (neveraPerDesar)
let neveraPerDesar = false, desantNevera = false, neveraAbans = null;
function mouNevera(canvi) {
	if (!neveraPerDesar) { neveraAbans = neveraMeva; neveraPerDesar = true; }
	const nova = structuredClone(neveraMeva || neveraBuida());
	canvi(nova);
	neveraMeva = nova;
	repinta();
}
async function desaNevera() {
	if (desantNevera || !neveraPerDesar) return;
	desantNevera = true;
	error();
	try {
		for (let enviada = null; enviada !== neveraMeva;) {
			enviada = neveraMeva;
			await api("api/timers/fridge", enviada);
			neveraAbans = enviada;
		}
	} catch (err) { neveraMeva = neveraAbans; diuError(err); }
	desantNevera = neveraPerDesar = false;
	repinta();
}
// un plat de la zona per a aquest lloc, o treure el que hi ha
function triaPerNevera(z, i) {
	const ara = neveraMeva && neveraMeva[z][i], posa = (id) => { mouNevera((n) => { n[z][i] = id; }); desaNevera(); };
	const l = MENJARS.filter((m) => m.id in rebostMeu && zonaDe(m) === z && m.id !== ara);
	triaPlat("què hi poses?", l.map((m) => ({ m })), (m) => posa(m.id), "", ara ? () => posa(null) : null);
}

// ---- un plat: quan va ser el primer cop i quants n'hi ha hagut ----
async function obrePlatRebost(m, de) {
	const d = $("plat-rebost"), quan = de.dades[m.id], es = m.id in de.dades;
	$("titol-rebost").textContent = es ? m.nom : "???";
	$("dibuix-rebost").replaceChildren(dibuixRebost(m, es));
	// (dels bloquejats no se'n diu res més: ni si són de temporada)
	const total = el("p", { hidden: true }), linies = !es ? [de.qui ? de.qui + " encara no ha desbloquejat aquest plat." : "encara no has desbloquejat aquest plat."]
		: [...(quan ? ["escalfat per primer cop " + quanPrimer(quan) + "."] : []), total, ...(m.temporada ? ["aliment de temporada: " + (nomTemporada(m) || "—") + "."] : [])];
	$("text-rebost").replaceChildren(...linies.map((l) => (l === total ? l : el("p", {}, l))));
	d.dataset.plat = m.id;
	if (!d.open) d.showModal();
	if (!es) return;
	// (dels amics, només si comparteixen les estadístiques)
	let fets = de.qui ? de.plats && de.plats.filter((t) => t.food === m.id) : null;
	if (!de.qui) try { fets = await api("api/timers/all?plat=" + m.id); } catch { return; }
	if (!Array.isArray(fets) || !fets.length || d.dataset.plat !== m.id) return;
	const n = nPlats(fets);
	total.textContent = n + (n === 1 ? " cop, " : " cops, ") + hm(fets.reduce((s, t) => s + t.endedAt - t.startedAt, 0)) + " en total.";
	total.hidden = false;
}
// un de temporada que s'acaba d'escalfar per primer cop: fins ara només se'n veia la silueta
function revela(m) {
	const d = $("plat-rebost"), { plat, pronom } = parlaDe(m);
	$("titol-rebost").textContent = "has desbloquejat " + plat + "!";
	$("dibuix-rebost").replaceChildren(dibuixRebost(m, true));
	$("text-rebost").replaceChildren(el("p", {}, "ja " + pronom + " tens al calaix del rebost. " + pronom + " pots escalfar quan vulguis."));
	d.dataset.plat = "";
	if (!d.open) d.showModal();
}
$("plat-rebost").onclick = (e) => { if (e.target === $("plat-rebost")) $("plat-rebost").close(); };
// ---- triar un plat d'una llista, en un pop-up ----
// llista: [{ m, nota }]; treu: què es fa amb "treu-lo", si hi ha de sortir
function triaPlat(titol, llista, fet, buit, treu) {
	const d = $("tria-plat");
	$("titol-tria-plat").textContent = titol;
	$("llista-plats").replaceChildren(...llista.map(({ m, nota }) => {
		const b = el("button", { type: "button" }, el("img", { src: m.color, alt: "" }), el("span", {}, m.nom), ...(nota ? [el("small", { className: "gris" }, nota)] : []));
		b.onclick = () => { d.close(); fet(m); };
		return b;
	}));
	if (treu) {
		const b = el("button", { type: "button" }, el("span", { className: "goma", innerHTML: GOMA }), el("span", {}, "treu-lo"));
		b.onclick = () => { d.close(); treu(); };
		$("llista-plats").append(b);
	}
	$("tria-plat-buit").textContent = llista.length ? "" : buit;
	if (!d.open) d.showModal();
}
$("tria-plat").onclick = (e) => { if (e.target === $("tria-plat")) $("tria-plat").close(); };
// "triar del rebost", al selector de la pàgina principal: s'obre la nevera i es clica el plat (amb el dit, primer la
// zona), o el calaix si és allà (si a la nevera no hi ha res, ja s'obre el calaix).
// Enrere (el del navegador o el del mòbil) torna de la zona a tota la nevera i, d'allà, tanca el pop-up: history.state.tria
// diu a quin pas és (1, obert; 2, acostat a una zona). En tancar-lo d'una altra manera, es desfan els passos.
let vistaTria = null;
const pasTria = () => (history.state && history.state.tria) || 0;
function triaDelRebost() {
	vistaTria = neveraMeva && Object.values(neveraMeva).flat().some(Boolean) ? "oberta" : "calaix";
	$("nota-tria-nevera").textContent = "";
	pintaTriaNevera();
	$("tria-nevera").showModal();
	if (!pasTria()) history.pushState({ tria: 1 }, "");
}
function vesTria(vista, substitueix) {
	if (!substitueix && pasTria() === 1 && vista !== "oberta") history.pushState({ tria: 2 }, "");
	vistaTria = vista;
	$("nota-tria-nevera").textContent = "";
	pintaTriaNevera();
}
const triaEnrere = () => (pasTria() === 2 ? history.back() : vesTria("oberta", true));
// (des de popstate) si el pop-up és obert, l'enrere és seu
function enrereTria() {
	if (!$("tria-nevera").open) return;
	if (!pasTria()) $("tria-nevera").close(); else if (pasTria() === 1) vesTria("oberta", true);
}
$("tria-nevera").addEventListener("close", () => { if (pasTria()) history.go(-pasTria()); });
// (Esc, o l'enrere d'Android quan el navegador el fa servir per tancar els pop-ups)
$("tria-nevera").addEventListener("cancel", (e) => { if (pasTria() === 2) { e.preventDefault(); triaEnrere(); } });
if (pasTria()) history.replaceState(null, "");   // (s'ha tornat a carregar la pàgina amb el pop-up obert)
function pintaTriaNevera() {
	const d = $("tria-nevera");
	pintaNevera({ lloc: $("nevera-tria"), titol: $("titol-tria-nevera"), enrere: $("enrere-tria-nevera"), buida: $("buida-tria-nevera"), vitrina: $("vitrina-tria"), nom: "què vols escalfar?", surt: null, vista: vistaTria, ves: vesTria },
		{ dades: rebostMeu, nevera: neveraMeva, qui: null, tria: (m) => {
			if (!(m.id in rebostMeu) || !disponible(m)) return $("nota-tria-nevera").textContent = m.id in rebostMeu ? "ara no es pot escalfar." : "encara no has desbloquejat aquest plat.";
			d.close();
			triaMenjar(m.id, true);
			$("menjar").focus();
			gatMode();
		} });
	$("enrere-tria-nevera").onclick = triaEnrere;
}
$("tria-nevera").onclick = (e) => { if (e.target === $("tria-nevera")) $("tria-nevera").close(); };
