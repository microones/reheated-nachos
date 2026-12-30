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
// Els tres dibuixos fan 990 x 922 i encaixen (logos/nevera.py); tot el que hi va a sobre es posa en aquestes mides.
const AMPLE = 990, ALT = 922;
// quin tros se'n veu: [esquerra, dalt, dreta, baix]
const VISTES = { tancada: [-6, 8, 794, 918], tancadaMobil: [100, 8, 688, 918], oberta: [176, 8, 976, 918], prestatges: [182, 84, 612, 548], porta: [580, 72, 978, 560], calaix: [184, 396, 612, 548], congelador: [174, 536, 614, 904] };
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
const posatA = (nevera, id) => Object.keys(LLOCS_NEVERA).find((z) => nevera[z].includes(id));
const neveraBuida = () => Object.fromEntries(Object.entries(LLOCS_NEVERA).map(([z, l]) => [z, l.map(() => null)]));
// tancada, oberta o acostada a una zona: ho diu l'adreça (#oberta, #porta...), i així enrere també val
const vistaNevera = () => { const v = location.hash.slice(1); return v !== "tancada" && VISTES[v] && !v.endsWith("Mobil") ? v : "tancada"; };
const pareDe = (vista) => (vista === "oberta" ? "tancada" : "oberta");
const repinta = () => { if (apartat === "rebost") pintaMeuRebost(); else if (amicObert && obert && obert.rebost) pintaRebostAmic(); };
function vesVista(vista, substitueix) {
	// (nevera: s'hi ha arribat des d'aquí mateix, i enrere hi torna)
	history[substitueix ? "replaceState" : "pushState"](substitueix ? history.state : { nevera: true }, "", location.pathname + location.search + (vista === "tancada" ? "" : "#" + vista));
	repinta();
}
// la fletxa: de la zona a tota la nevera, i d'allà, es tanca. Fals si ja és tancada (i llavors surt de la pàgina)
function neveraEnrere() {
	const vista = vistaNevera();
	if (vista === "tancada") return false;
	if (history.state && history.state.nevera) history.back(); else vesVista(pareDe(vista), true);
	return true;
}
// La meva, la d'un amic (`qui`: el seu nom) o, per triar què s'escalfa, la d'un pop-up (`tria`: què es fa amb el plat clicat).
// on: { lloc, titol, enrere, buida, vitrina, nom, surt, vista, ves }; de: { dades, nevera, qui, plats, tria }
function pintaNevera(on, de) {
	const { vista, ves } = on, oberta = vista !== "tancada", zona = oberta && vista !== "oberta" ? vista : null, nevera = de.nevera || neveraBuida();
	const oberts = MENJARS.filter((m) => m.id in de.dades), edita = !de.qui && !de.tria && connexio && !provisional;
	const hiHa = zona && zona !== "calaix" && oberts.some((m) => zonaDe(m) === zona);
	on.titol.textContent = zona ? NOM_ZONA[zona] : on.nom;
	on.buida.textContent = !zona || zona === "calaix" || hiHa ? "" : ZONA_BUIDA[zona];
	const diu = zona ? "torna a tota la nevera" : oberta ? (de.tria ? null : "tanca la nevera") : on.surt;
	on.enrere.title = on.enrere.ariaLabel = diu || "";
	on.enrere.classList.toggle("amagada", !diu);
	on.vitrina.hidden = zona !== "calaix";
	const directe = !!de.tria && !esTactil();   // (amb el ratolí, es tria de la nevera sencera; amb el dit, primer s'obre la zona)
	const clica = (m, lloc) => (de.tria ? de.tria(m) : obrePlatRebost(m, de, lloc));
	// (per triar, al calaix només hi ha els que no es veuen a la nevera)
	if (zona === "calaix") pintaVitrina(on.vitrina, de.dades, (m) => clica(m), MENJARS.filter((m) => !de.tria || !posatA(nevera, m.id)), (m) => ON_ES[posatA(nevera, m.id)] || "");

	let d = on.lloc.firstElementChild;
	if (!d) {
		const capa = (c) => el("div", { className: c }), part = (c) => el("i", { className: "part " + c, ariaHidden: "true" }), im = (nom) => el("img", { className: nom, src: "nevera-" + nom + ".webp", alt: "", draggable: false });
		const obre = el("button", { type: "button", className: "obre", ariaLabel: "obre la nevera" });
		obre.onclick = () => ves("oberta");
		// amb el ratolí a sobre, mig oberta
		obre.onpointerenter = (e) => { if (e.pointerType === "mouse") d.classList.add("mig"); };
		obre.onpointerleave = () => d.classList.remove("mig");
		d = el("div", { className: "nevera", tabIndex: -1 }, el("div", { className: "dibuix" }, part("llum"), part("calaix"), part("dins-calaix"), capa("pila"), capa("begudes"), part("prestatge-begudes"),
			im("tancada"), im("mig-oberta"), im("oberta"), pos(obre, [188, 18, 406, 868]), capa("aliments")));
		pos(d.querySelector(".pila"), CAIXA_PILA);
		on.lloc.append(d);
	}
	// el tros que se'n veu
	const [x0, y0, x1, y1] = VISTES[!oberta && document.documentElement.classList.contains("estret") ? "tancadaMobil" : vista], w = x1 - x0, h = y1 - y0;
	const teniaFocus = d.contains(document.activeElement), canvia = d.dataset.vista !== undefined && d.dataset.vista !== vista;
	d.dataset.vista = vista;
	d.classList.toggle("oberta", oberta);
	d.classList.toggle("acostada", !!zona);
	if (oberta) d.classList.remove("mig");
	d.style.setProperty("--proporcio", w / h);
	pos(d.firstElementChild, [0, 0, AMPLE, ALT], [x0, y0, w, h]);
	d.querySelector(".obre").hidden = oberta;

	// (si no ha canviat res, no es torna a fer: amb un botó a mig prémer es perdria)
	const ara = JSON.stringify([vista, nevera, de.dades, de.qui, temporada.llocs, edita, directe, esFosc()]);
	if (d.dataset.ara === ara) return;
	d.dataset.ara = ara;
	const alCalaix = oberts.filter((m) => !posatA(nevera, m.id) && zonaDe(m) !== "congelador").slice(0, PILA.length);   // (els congelats no s'hi veuen)
	d.querySelector(".pila").replaceChildren(...(oberta ? alCalaix.map((m, i) => { const [x, y, mida, gir] = PILA[i], im = pos(el("img", { src: m.color, alt: "" }), [x - mida / 2, y - mida / 2, mida, mida], CAIXA_PILA); im.style.rotate = gir + "deg"; return im; }).reverse() : []));
	const begudes = [], aliments = [];
	for (const [z, llocs] of Object.entries(LLOCS_NEVERA)) llocs.forEach(([x, y, ample, alt], i) => {
		const m = nevera[z][i] && menjarDe(nevera[z][i]), on = [x, y - alt, ample, alt], seva = zona === z || (vista === "oberta" && directe);
		if (!oberta || (!m && !(seva && edita && hiHa))) return;
		const im = m && el("img", { src: m.color, alt: "" }), darrere = z === "porta" && i < 3;
		if (m && darrere) begudes.push(pos(el("div", { className: "lloc" }, im), on));
		// (amb tota la nevera a la vista, els aliments només es veuen: es clica la zona)
		const b = seva ? el("button", { type: "button", className: "lloc" + (edita ? " editable" : "") + (m ? "" : " buit"), ariaLabel: m ? m.nom : "lloc buit: posa-hi un plat" }, ...(!m ? ["+"] : darrere ? [] : [im])) : m && !darrere ? el("div", { className: "lloc" }, im) : null;
		if (!b) return;
		if (seva) b.onclick = () => (m ? clica(m, { z, i }) : triaPerNevera(z, i));
		aliments.push(pos(b, on));
	});
	if (vista === "oberta") for (const [z, on] of Object.entries(ZONES)) {
		if (directe && z !== "calaix") continue;
		const b = pos(el("button", { type: "button", className: "zona", ariaLabel: NOM_ZONA[z] }), on);
		b.onclick = () => ves(z);
		aliments.push(b);
	}
	// des de qualsevol zona on es vegi, el calaix també s'obre
	if (zona === "prestatges") { const b = pos(el("button", { type: "button", className: "zona", ariaLabel: NOM_ZONA.calaix }), ZONES.calaix); b.onclick = () => ves("calaix", true); aliments.push(b); }
	d.querySelector(".begudes").replaceChildren(...begudes);
	d.querySelector(".aliments").replaceChildren(...aliments);
	if (teniaFocus && canvia) d.focus({ preventScroll: true });
}

function pintaMeuRebost() {
	const v = $("vista-rebost");
	pintaNevera({ lloc: $("nevera"), titol: v.querySelector("h2"), enrere: v.querySelector(".enrere"), buida: $("rebost-buit"), vitrina: $("vitrina"), nom: "el rebost", surt: "torna al microones", vista: vistaNevera(), ves: vesVista },
		{ dades: rebostMeu, nevera: neveraMeva, qui: null, plats: null });
}
$("vista-rebost").querySelector(".enrere").onclick = (e) => { if (neveraEnrere()) e.preventDefault(); };
// al perfil d'un amic, el rebost és una caixa ("el rebost de la Maia") amb els plats que té; clicant-la, s'obre a tota la pàgina
function pintaRebostAmic() {
	const v = $("rebost-amic"), vista = vistaNevera(), tancat = vista === "tancada", nom = "el rebost " + Noms.de(nomDe(obert), obert.gender);
	$("perfil-amic").classList.toggle("nomes-rebost", !tancat);
	$("caixa-rebost").hidden = !tancat;
	$("rebost-obert").hidden = tancat;
	if (tancat) {
		const te = MENJARS.filter((m) => m.id in obert.rebost);
		$("caixa-rebost").querySelector("strong").textContent = nom;
		return $("plats-caixa-rebost").replaceChildren(...(te.length ? te.map((m) => el("img", { src: m.color, alt: m.nom, title: m.nom })) : [el("span", { className: "gris" }, "encara és buit")]));
	}
	pintaNevera({ lloc: $("nevera-amic"), titol: v.querySelector("h2"), enrere: v.querySelector(".enrere"), buida: v.querySelector(".zona-buida"), vitrina: $("vitrina-amic"), nom, surt: null, vista, ves: vesVista },
		{ dades: obert.rebost, nevera: obert.nevera, qui: Noms.amb(nomDe(obert), obert.gender), plats: obert.timers });
}
$("rebost-amic").querySelector(".enrere").onclick = neveraEnrere;
$("caixa-rebost").onclick = () => { vesVista("oberta"); scrollTo(0, 0); };

// ---- un plat: quan va ser el primer cop i quants n'hi ha hagut; i, si és meu, posar-lo a la nevera o treure'l ----
// lloc: { z, i }, si s'ha clicat a la nevera
async function obrePlatRebost(m, de, lloc) {
	const d = $("plat-rebost"), quan = de.dades[m.id], es = m.id in de.dades, zona = zonaDe(m), nevera = de.nevera || neveraBuida(), posat = posatA(nevera, m.id);
	$("titol-rebost").textContent = es ? m.nom : "???";
	$("dibuix-rebost").replaceChildren(dibuixRebost(m, es));
	// (dels bloquejats no se'n diu res més: ni si són de temporada)
	const total = el("p", { hidden: true }), linies = !es ? [de.qui ? de.qui + " encara no ha desbloquejat aquest plat." : "encara no has desbloquejat aquest plat."]
		: [...(quan ? ["escalfat per primer cop " + quanPrimer(quan) + "."] : []), total, ...(m.temporada ? ["aliment de temporada: " + (nomTemporada(m) || "—") + "."] : [])];
	$("text-rebost").replaceChildren(...linies.map((l) => (l === total ? l : el("p", {}, l))));
	const fes = (text, f) => { const b = el("button", { type: "button" }, text); b.onclick = () => { d.close(); f(); }; return b; }, botons = [];
	if (es && !de.qui && connexio && !provisional) {
		if (posat) {
			if (lloc) botons.push(fes("canvia'l", () => triaPerNevera(lloc.z, lloc.i)));
			botons.push(fes("torna'l al calaix", () => mouNevera((n) => { n[posat][n[posat].indexOf(m.id)] = null; })));
		} else if (nevera[zona].includes(null)) botons.push(fes("posa'l " + ON_ES[zona], () => mouNevera((n) => { n[zona][n[zona].indexOf(null)] = m.id; })));
		else $("text-rebost").append(el("p", { className: "gris" }, "no hi ha cap lloc lliure " + ON_ES[zona] + "."));
	}
	$("botons-rebost").replaceChildren(...botons);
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
	$("botons-rebost").replaceChildren();
	d.dataset.plat = "";
	if (!d.open) d.showModal();
}
$("plat-rebost").onclick = (e) => { if (e.target === $("plat-rebost")) $("plat-rebost").close(); };
// es veu de seguida, i es desa; si no es pot desar, torna com estava
async function mouNevera(canvi) {
	const abans = neveraMeva, nova = structuredClone(neveraMeva || neveraBuida());
	canvi(nova);
	neveraMeva = nova;
	repinta();
	error();
	try { const r = await api("api/timers/fridge", nova); if (neveraMeva === nova) neveraMeva = r.nevera; }
	catch (err) { if (neveraMeva === nova) neveraMeva = abans; diuError(err); }
	repinta();
}
// un plat de la zona per a aquest lloc. El que hi havia torna al calaix o, si el nou ja era a la nevera, es canvien el lloc
function triaPerNevera(z, i) {
	const ara = neveraMeva && neveraMeva[z][i], l = MENJARS.filter((m) => m.id in rebostMeu && zonaDe(m) === z && m.id !== ara);
	triaPlat("què hi poses?", l.map((m) => ({ m, nota: posatA(neveraMeva || neveraBuida(), m.id) ? "es mou" : "" })), (m) => mouNevera((n) => {
		const j = n[z].indexOf(m.id);
		if (j >= 0) n[z][j] = n[z][i];
		n[z][i] = m.id;
	}), "no tens cap altre plat que hi vagi.");
}

// ---- triar un plat d'una llista, en un pop-up ----
// llista: [{ m, nota }]
function triaPlat(titol, llista, fet, buit) {
	const d = $("tria-plat");
	$("titol-tria-plat").textContent = titol;
	$("llista-plats").replaceChildren(...llista.map(({ m, nota }) => {
		const b = el("button", { type: "button" }, el("img", { src: m.color, alt: "" }), el("span", {}, m.nom), ...(nota ? [el("small", { className: "gris" }, nota)] : []));
		b.onclick = () => { d.close(); fet(m); };
		return b;
	}));
	$("tria-plat-buit").textContent = llista.length ? "" : buit;
	if (!d.open) d.showModal();
}
$("tria-plat").onclick = (e) => { if (e.target === $("tria-plat")) $("tria-plat").close(); };
// "triar del rebost", al selector de la pàgina principal: s'obre la nevera i es clica el plat (amb el dit, primer la
// zona), o el calaix si és allà (si a la
// nevera no hi ha res, ja s'obre el calaix)
let vistaTria = null;
function triaDelRebost() {
	vistaTria = neveraMeva && Object.values(neveraMeva).flat().some(Boolean) ? "oberta" : "calaix";
	$("nota-tria-nevera").textContent = "";
	pintaTriaNevera();
	$("tria-nevera").showModal();
}
function pintaTriaNevera() {
	const d = $("tria-nevera"), ves = (v) => { vistaTria = v; $("nota-tria-nevera").textContent = ""; pintaTriaNevera(); };
	pintaNevera({ lloc: $("nevera-tria"), titol: $("titol-tria-nevera"), enrere: $("enrere-tria-nevera"), buida: $("buida-tria-nevera"), vitrina: $("vitrina-tria"), nom: "què vols escalfar?", surt: null, vista: vistaTria, ves },
		{ dades: rebostMeu, nevera: neveraMeva, qui: null, tria: (m) => {
			if (!(m.id in rebostMeu) || !disponible(m)) return $("nota-tria-nevera").textContent = m.id in rebostMeu ? "ara no es pot escalfar." : "encara no has desbloquejat aquest plat.";
			d.close();
			triaMenjar(m.id, true);
			$("menjar").focus();
			gatMode();
		} });
	$("enrere-tria-nevera").onclick = () => ves("oberta");
}
$("tria-nevera").onclick = (e) => { if (e.target === $("tria-nevera")) $("tria-nevera").close(); };
