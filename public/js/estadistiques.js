// Les estadístiques: el període, la taula de TOTAL i etiquetes, i quines gràfiques es veuen

// ---- estadístiques ----
let totsElsCronos = [];
let cronosFiltrats = null;   // amb filtres a "tots els plats", els que hi passen, sense comptar el d'etiqueta (si no, null)
let vista = "setmana";
// fins que no es tria una pestanya o es canvia de període, es mostra el període més curt (setmana, mes,
// any o tot; mai el dia, massa detallat) que té algun plat: una gràfica buida no li agrada a ningú
let vistaTriada = false;
function vistaPerDefecte() {
	const tots = cronos(), ara = vista;
	try {
		for (const v of ["setmana", "mes", "any"]) {
			vista = v;
			const [ini, fi] = periode(0);
			if (tots.some((t) => t.startedAt >= ini.getTime() && t.startedAt < fi.getTime())) return v;
		}
		return "sempre";
	} finally { vista = ara; }
}

const hm = (ms) => { const m = Math.round(ms / 60000); return Math.floor(m / 60) + " h " + String(m % 60).padStart(2, "0") + " min"; };
const dilluns = (d) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const clauDia = (d) => d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate();

let despl = 0;   // 0 = període actual, -1 = l'anterior, ...

// [inici, fi) i nom del període triat, en l'hora local de qui mira
function periode(d = despl) {
	const avui = new Date();
	if (vista === "dia") {
		const ini = new Date(avui.getFullYear(), avui.getMonth(), avui.getDate() + d);
		const nom = (d === 0 ? "avui, " : d === -1 ? "ahir, " : "") +
			ini.toLocaleDateString("ca", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
		return [ini, new Date(ini.getFullYear(), ini.getMonth(), ini.getDate() + 1), nom];
	}
	if (vista === "setmana") {
		const ini = dilluns(avui); ini.setDate(ini.getDate() + 7 * d);
		const fi = new Date(ini); fi.setDate(fi.getDate() + 7);
		const dg = new Date(fi); dg.setDate(dg.getDate() - 1);
		const nom = "setmana del " + (ini.getMonth() === dg.getMonth() ? ini.getDate() : ini.toLocaleDateString("ca", { day: "numeric", month: "short" })) + " al " + dg.toLocaleDateString("ca", { day: "numeric", month: "short", year: "numeric" });
		return [ini, fi, nom];
	}
	if (vista === "mes") {
		const ini = new Date(avui.getFullYear(), avui.getMonth() + d, 1);
		return [ini, new Date(ini.getFullYear(), ini.getMonth() + 1, 1), ini.toLocaleDateString("ca", { month: "long", year: "numeric" })];
	}
	if (vista === "sempre") {
		// des del mes del primer plat fins a aquest mes; no hi ha període anterior
		if (d !== 0) return null;
		const primer = new Date(cronos().length ? cronos()[0].startedAt : Date.now());
		const ini = new Date(primer.getFullYear(), primer.getMonth(), 1);
		const fi = new Date(avui.getFullYear(), avui.getMonth() + 1, 1);
		const nom = "des de " + ini.toLocaleDateString("ca", { month: "long", year: "numeric" });
		return [ini, fi, nom];
	}
	const ini = new Date(avui.getFullYear() + d, 0, 1);
	return [ini, new Date(ini.getFullYear() + 1, 0, 1), String(ini.getFullYear())];
}
// "sempre": una barra per mes si són menys de 3 anys; si no, una per any
const sempreAnual = (ini, fi) => (fi.getFullYear() - ini.getFullYear()) * 12 + fi.getMonth() - ini.getMonth() > 36;

// les etiquetes triades a la taula (claus en minúscules; "" = sense etiqueta). Cap: TOTAL, totes.
// Són el filtre "etiqueta" de "tots els plats"; al perfil d'un amic, que no té filtres, només compten a les gràfiques
let triades = new Set();
const triadesAmic = new Set();
const clauEtiqueta = (t) => t.label.trim().toLowerCase();
// quants plats són: els blocs d'una sessió de pomodoro en fan un de sol, com a "tots els plats"
const nPlats = (llista) => new Set(llista.map((t) => t.sessioId ? "s" + t.sessioId : t)).size;
const textPlats = (n) => n + (n === 1 ? " plat" : " plats");
const compta = (t) => !triades.size || triades.has(clauEtiqueta(t));

// de qui són els plats de les gràfiques: els teus, o els de l'amic del perfil obert
let mirant = null;   // { timers, shareLabels, amagades, buit }
// les gràfiques que es veuen: les que ha triat l'amo de les dades (al perfil d'un amic, les seves)
const graficaAmagada = (g) => (mirant ? mirant.amagades : grafiquesAmagades).has(g);
const cronos = () => mirant ? mirant.timers : cronosFiltrats || totsElsCronos;

// (a la pàgina d'estadístiques o al perfil d'un amic, i amb les dades ja carregades)
const veuGrafiques = () => !!$("bloc-estad").offsetParent && (!!mirant || totsElsCronos.length > 0);
function mostraEstadistiques() {
	const hiHa = cronos().length > 0;
	$("estadistiques").hidden = !hiHa;
	$("estad-buit").hidden = hiHa;
	$("estad-buit").textContent = mirant ? mirant.buit : cronosFiltrats ? "cap plat amb aquests filtres." : "quan escalfis menjar, en veuràs aquí el temps.";
	// sense etiquetes compartides, la taula només diria "sense etiqueta"
	$("taula-etiquetes").hidden = !!mirant && !mirant.shareLabels;
	if (!hiHa) return;
	if (!vistaTriada) { vista = vistaPerDefecte(); despl = 0; }
	triades = new Set(mirant ? triadesAmic : etiquetesDe("etiqueta").map((e) => e.clau));
	for (const b of document.querySelectorAll(".pestanyes button")) b.ariaPressed = String(b.dataset.vista === vista);

	const [ini, fi, nom] = periode();
	$("periode").textContent = nom;
	$("seguent").disabled = despl >= 0;
	$("anterior").disabled = vista === "sempre" || fi <= new Date(cronos()[0].startedAt);   // no hi ha res més antic

	// el cronòmetre compta al període on comença; etiquetes sense distingir majúscules
	const per = new Map();
	let total = 0;
	for (const t of cronos()) {
		if (t.startedAt < ini.getTime() || t.startedAt >= fi.getTime()) continue;
		const ms = t.endedAt - t.startedAt;
		const k = clauEtiqueta(t);
		const e = per.get(k) || { nom: t.label.trim() || "sense etiqueta", ms: 0, plats: [] };
		e.ms += ms; total += ms; e.plats.push(t);
		per.set(k, e);
	}
	// (el nom, el mateix que al filtre: el de la variant més usada)
	if (!mirant) for (const [k, e] of per) e.nom = etiquetesFiltre.find((x) => x.clau === k)?.nom || e.nom;
	// les etiquetes triades surten a la taula encara que en aquest període no tinguin temps
	for (const k of triades) if (!per.has(k)) {
		const nom = mirant ? cronos().find((x) => clauEtiqueta(x) === k)?.label.trim() : etiquetesFiltre.find((e) => e.clau === k)?.nom;
		per.set(k, { nom: nom || "sense etiqueta", ms: 0, plats: [] });
	}
	// cada fila és un botó: afegeix l'etiqueta a les que es veuen a les gràfiques, o la'n treu (TOTAL = totes)
	// (i el quadradet, el color que té a les barres; amb una de sola, ella en el color del tema. Les no triades, en gris)
	const colors = colorsEtiquetes(ini, fi);
	const fila = (clau, cls, nom, ms, plats, nomCls) => {
		const tr = el("tr", { className: "triable" + (cls ? " " + cls : ""), tabIndex: 0, role: "button" });
		tr.ariaPressed = String(clau === null ? !triades.size : triades.has(clau));
		tr.dataset.clau = clau ?? "\u0000total";
		if (clau !== null) {
			const color = triades.size && !triades.has(clau) ? COLOR_RESTA : triades.size === 1 ? COLOR_ACTUAL : colors.get(clau) ?? COLOR_ACTUAL;
			tr.style.setProperty("--quadre", color);
			tr.style.setProperty("--vora", voraDe(color));
		}
		// (al mòbil, quants plats són va a sota del temps: de costat no hi cap)
		const quants = plats.length ? textPlats(nPlats(plats)) : "";
		tr.append(td(nomCls || "", nom), td("temps plats llarg", quants), td("temps" + (ms ? "" : " gris"), ms ? hm(ms) : "—", el("span", { className: "plats curt" }, quants)));
		const tria = () => triaEtiqueta(clau);
		tr.onclick = tria;
		tr.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tria(); } };
		return tr;
	};
	const files = [...per.entries()].sort((a, b) => b[1].ms - a[1].ms)
		.map(([k, e]) => fila(k, "", e.nom, e.ms, e.plats, k === "" ? "gris" : ""));
	// (les files es tornen a fer: el focus del teclat es queda a la mateixa)
	const taula = $("estad-taula"), focus = taula.contains(document.activeElement) ? document.activeElement.dataset.clau : null;
	taula.replaceChildren(fila(null, "total", "TOTAL", total, [...per.values()].flatMap((e) => e.plats)), ...files);
	taula.classList.toggle("amb-tria", triades.size > 0);
	if (focus !== null) [...taula.children].find((tr) => tr.dataset.clau === focus)?.focus({ preventScroll: true });
	// "física", "física i mates" o "3 etiquetes"
	const nomTriada = !triades.size ? null : triades.size > 2 ? triades.size + " etiquetes" : [...triades].map((k) => per.get(k).nom).join(" i ");
	// les gràfiques que s'han triat a la configuració (per defecte, sense els formatgets)
	const amaga = (id, si) => { $("bloc-" + id).hidden = si; return !si; };
	if (amaga("temps", graficaAmagada("temps"))) { pintaComparacio(ini, fi, nom, nomTriada, colors); pintaResum(ini, fi, nomTriada); }
	const plats = amaga("plats", graficaAmagada("plats"));
	// amb una sola etiqueta triada, el repartiment entre etiquetes no diu res: no surt
	const etiquetes = amaga("etiquetes", graficaAmagada("etiquetes") || (!!mirant && !mirant.shareLabels) || triades.size === 1);
	document.querySelector(".formatgets").hidden = !plats && !etiquetes;
	if (plats) pintaFormatgetPlats(ini, fi, nomTriada);
	if (etiquetes) pintaFormatgetEtiquetes(ini, fi, colors, nomTriada);
	// les valoracions són privades: al perfil d'un amic no n'hi ha
	const meves = !mirant && haValorat();
	if (amaga("valoracions", !meves || graficaAmagada("valoracions"))) pintaValoracions(ini, fi, nomTriada);
	for (const [id, pinta] of [["mitjanes", pintaMitjanes], ["evolucio", pintaEvolucio]]) if (amaga(id, !!mirant || esDemo() || !grafiquesAvancades.has(id))) pinta(ini, fi, nomTriada);
	$("avancades").hidden = !!mirant || esDemo() || !connexio;
	// a "sempre", el mapa de calor és el d'aquest any
	$("mes-estadistiques").hidden = !!mirant || esDemo() || !grafiquesAmagades.size;
	if (amaga("calendari", graficaAmagada("calendari"))) pintaCalor(vista === "sempre" ? new Date().getFullYear() : ini.getFullYear(), nomTriada, colors);
}

// tocar una etiqueta l'afegeix a la tria o la'n treu; TOTAL (null) les treu totes. Es veu de seguida, amb el que ja hi ha a la
// pàgina, i mentrestant es demana la llista filtrada
function triaEtiqueta(clau) {
	const noves = new Set(triades);
	if (clau === null) noves.clear(); else if (!noves.delete(clau)) noves.add(clau);
	const massa = noves.size > MAX_ETIQUETES;
	$("avis-tria").textContent = massa ? "com a molt " + MAX_ETIQUETES + " etiquetes alhora." : "";
	if (massa) return;
	if (mirant) { triadesAmic.clear(); for (const k of noves) triadesAmic.add(k); } else posaEtiquetes([...noves]);
	mostraEstadistiques();
	if (!mirant) aplicaFiltres();
}

$("anterior").onclick = () => { vistaTriada = true; despl--; mostraEstadistiques(); };
$("seguent").onclick = () => { vistaTriada = true; if (despl < 0) despl++; mostraEstadistiques(); };
for (const b of document.querySelectorAll(".pestanyes button")) b.onclick = () => { vistaTriada = true; vista = b.dataset.vista; despl = 0; mostraEstadistiques(); };
