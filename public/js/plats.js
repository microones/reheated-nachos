// El darrer plat escalfat i "tots els plats": veure'ls, editar-los, esborrar-los i continuar-los; i carregar les dades

// una sessió de pomodoro surt a la llista com un sol plat (el "pare"), amb el temps dels seus blocs
// (els descansos no compten); es desplega com un fil i a sota surten els blocs i els descansos
const clauPlat = (t) => (t.sessio ? "s" : "") + t.id;
// (el que encara és només en aquest dispositiu es diu "u...": el servidor sabrà quin és)
const ruta = (t) => (t.sessio && typeof t.id === "number" ? "api/sessions/" : "api/timers/") + t.id;
const tempsDe = (t) => t.ms ?? t.endedAt - t.startedAt;
const tdTemps = (ms) => td("temps", el("span", { className: "llarg" }, duracio(ms)), el("span", { className: "curt" }, curta(ms)));
const filsOberts = new Set();   // les sessions desplegades (es mantenen en tornar a carregar la llista)

// ---- continuar un plat que ja s'havia aturat ----
// Hi afegeix una sessió més (el plat passa a tenir-ne diverses, com els blocs d'un pomodoro), i el rellotge segueix
// on era. Cal connexió, i que no hi hagi res al microones
const clauDePlat = (t) => (t.sessio ? "s" : "t") + t.id;
const potContinuar = (t) => connexio && !enMarxa && !pomodoro && typeof t.id === "number" && !t.pendent;
function preguntaRepren(t) {
	const m = menjarDe(t.food), d = $("segur-repren");
	$("plat-repren").replaceChildren(el("img", { src: m.color, alt: m.nom }),
		el("span", { className: "nom" }, t.label || m.nom), el("strong", {}, duracio(tempsDe(t))),
		el("span", { className: "detall" }, el("span", {}, dataLlarga(t.startedAt)), ...(t.sessio ? [el("span", {}, quantesSessions(t))] : []),
			...(t.rating ? [el("span", { innerHTML: t.rating + ESTRELLA_PLENA })] : [])),
		...extracteRepren(t));
	$("si-repren").onclick = () => { d.close(); reprenPlat(clauDePlat(t)); };
	error();
	d.showModal();
}
// (la primera línia del comentari, si en té)
const extracteRepren = (t) => { const l = primeraLinia(t.comment); return l && l.text ? [el("span", { className: "detall" }, l.text)] : []; };
$("no-repren").onclick = () => $("segur-repren").close();
$("segur-repren").onclick = (e) => { if (e.target === $("segur-repren")) $("segur-repren").close(); };
async function reprenPlat(clau) {
	error();
	if (!(await alDia())) return;
	try { await sincronitza(); await api("api/timers/reopen", { clau }); }
	catch (err) { error(err.message); }
	acabatAra = null;
	await carrega().catch((err) => error(err.message));
	if (enMarxa || pomodoro) { if (apartat) ves("./"); else $("microones").scrollIntoView({ block: "nearest" }); demanaPermisApp(); }
}
// just després d'aturar-ne un, a sota del rellotge, per si ha estat sense voler (dos minuts)
let acabatAra = null, amagaRepren = null;
function ofereixRepren(clau) {
	acabatAra = clau;
	clearTimeout(amagaRepren);
	amagaRepren = setTimeout(() => { acabatAra = null; pintaRepren(); }, 120_000);
}
// (si era un plat continuat, a la llista hi surt la sessió)
let platsVistos = [];
const platAcabatAra = () => platsVistos.find((t) => clauDePlat(t) === acabatAra || (t.fil || []).some((p) => "t" + p.id === acabatAra));
function pintaRepren() { $("accio-repren").hidden = !acabatAra || !connexio || !!(enMarxa || pomodoro) || !platAcabatAra(); }
$("boto-repren").innerHTML = REPREN + "<span>continua escalfant</span>";
$("boto-repren").onclick = () => preguntaRepren(platAcabatAra());

// la fila i, si és una sessió desplegada, els seus passos
const filesPlat = (t) => [filaNormal(t), ...(t.sessio && filsOberts.has(t.id) ? filesFil(t) : [])];
function filaNormal(t) {
	const tr = el("tr", { className: "plat" + (t.sessio && filsOberts.has(t.id) ? " fil-obert" : "") });
	tr.dataset.id = clauPlat(t);
	const etiqueta = td(t.label ? "etiqueta" : "etiqueta gris", el("span", { className: "nom-etiqueta" }, t.label || "—"));
	if (t.sessio) etiqueta.append(" ", botoFil(t));
	// (fet sense connexió: fins que és al servidor. Només ho veu qui l'ha fet)
	if (t.pendent) etiqueta.append(" ", el("span", { className: "sense-pujar", innerHTML: SENSE_WIFI, title: "encara no s'ha pujat", role: "img", ariaLabel: "encara no s'ha pujat" }));
	// als recents de la principal, la fletxa que l'obre (a la resta de llocs no es veu)
	const obert = recentObert === clauPlat(t);
	tr.classList.toggle("oberta", obert);
	const temps = tdTemps(tempsDe(t));
	temps.append(el("button", { type: "button", className: "obre-plat", title: "detall", ariaLabel: "detall", ariaExpanded: String(obert) }, el("span", {}, "▾")));
	tr.append(
		tdPlat(t),
		td("data", el("span", { className: "quan" }, quanEs(t.startedAt)), el("span", { className: "llarg" }, dataLlarga(t.startedAt)), el("span", { className: "curt" }, data(t.startedAt))),
		etiqueta,
		...tdExtracte(t),
		temps,
		td("accions",
			...(potContinuar(t) ? [icona(REPREN, "continua escalfant", () => preguntaRepren(t))] : []),
			botoValoracio(tr, t),
			icona(t.comment ? COMENTARI_PLE : COMENTARI, t.comment ? "comentari" : "afegeix un comentari", () => commutaComentari(tr, t)),
			icona(LLAPIS, "edita", () => tr.replaceWith(filaEdicio(t))),
			icona(BROSSA, "esborra", () => tr.replaceWith(filaEsborra(t)))),
	);
	return tr;
}

// "▸ 3 blocs": desplega (o plega) els blocs i els descansos de la sessió, sota la seva fila
// (un plat que s'ha continuat té sessions; el pomodoro, blocs)
function quantesSessions(t) {
	const solta = t.blocks === 0, n = t.fil.filter((p) => p.tipus === "bloc" && (solta || !p.segueix)).length;
	return n + (solta ? (n === 1 ? " sessió" : " sessions") : n === 1 ? " bloc" : " blocs");
}
function botoFil(t) {
	const b = el("button", { type: "button", className: "fil-boto", ariaExpanded: String(filsOberts.has(t.id)) },
		el("span", { className: "gir" }, "▸"), " " + quantesSessions(t));
	b.onclick = () => {
		const obert = !filsOberts.has(t.id);
		if (obert) filsOberts.add(t.id); else filsOberts.delete(t.id);
		// (el plat pot sortir a la pàgina principal i a la llista)
		for (const r of document.querySelectorAll(`tr.pas[data-sessio="${t.id}"]`)) r.remove();
		for (const tr of document.querySelectorAll(`tr.plat[data-id="${clauPlat(t)}"]`)) {
			tr.classList.toggle("fil-obert", obert);
			tr.querySelector(".fil-boto").ariaExpanded = String(obert);
			if (obert) tr.after(...filesFil(t));
		}
	};
	return b;
}
const hora = (ms) => new Date(ms).toLocaleTimeString("ca", { hour: "2-digit", minute: "2-digit" });
// "sessió 2", o "bloc 2 de 4", "bloc 2 (continuació)", "descans"
function nomsPassos(t, numeraDescansos) {
	let n = 0, d = 0;
	return t.fil.map((p) => p.tipus === "descans" ? "descans" + (numeraDescansos ? " " + ++d : "") : t.blocks === 0 ? "sessió " + ++n
		: p.segueix && n ? "bloc " + n + " (continuació)" : "bloc " + ++n + (t.blocks && !numeraDescansos ? " de " + t.blocks : ""));
}
function filesFil(t) {
	const noms = nomsPassos(t), llargs = noms.some((x) => x.includes("("));   // ("bloc 2 (continuació)")
	return t.fil.map((p, i) => {
		const bloc = p.tipus === "bloc";
		const tr = el("tr", { className: "pas" + (llargs ? " noms-llargs" : "") + (bloc ? "" : " descans") + (i === t.fil.length - 1 ? " darrer-pas" : "") });
		tr.dataset.sessio = t.id;
		tr.append(td("plat fil-linia"), td("data", data(p.startedAt)),
			td("etiqueta", noms[i].replace(" ", "\u00a0")),
			tdTemps(p.endedAt - p.startedAt), td("accions"));
		return tr;
	});
}

// a l'esquerra de cada plat, el seu dibuix ja escalfat (en color); el nom del plat no hi surt
const tdPlat = (t) => td("plat", el("img", { src: menjarDe(t.food).color, alt: menjarDe(t.food).nom, title: menjarDe(t.food).nom, width: 28, height: 28 }));

function filaEdicio(t) {
	if (t.sessio) return filaEdicioSessio(t);
	const inici = el("input", { type: "datetime-local", value: perInput(t.startedAt) });
	const etiqueta = el("input", { value: t.label, maxLength: 100, placeholder: "etiqueta" });
	const durada = el("input", { className: "durada", value: duracio(t.endedAt - t.startedAt), title: "h:mm:ss" });
	const tr = el("tr");
	const cancel = () => tr.replaceWith(filaNormal(t));
	const desa = async () => {
		error();
		// si no s'ha tocat la data, conserva els segons originals
		const startedAt = inici.value === perInput(t.startedAt) ? t.startedAt : new Date(inici.value).getTime();
		const ms = llegeixDurada(durada.value);
		if (!startedAt || ms === null) return error("La data o el temps no són vàlids (temps: h:mm:ss).");
		const keepMs = durada.value.trim() === duracio(t.endedAt - t.startedAt) ? t.endedAt - t.startedAt : ms;
		const cos = { label: etiqueta.value, startedAt, endedAt: startedAt + keepMs };
		try {
			if (startedAt === t.startedAt && cos.endedAt === t.endedAt) await canvia(t, "edit", cos); else if (!(await desaHores(t, cos))) return;
			// la data o el temps poden haver canviat: es torna a carregar tot (llista, darrer plat, gràfiques)
			tr.replaceWith(filaNormal({ ...t, ...cos, ms: undefined }));
			await carrega();
		} catch (err) { error(err.message); }
	};
	for (const i of [inici, etiqueta, durada]) i.onkeydown = (e) => { if (e.key === "Enter") desa(); if (e.key === "Escape") cancel(); };
	tr.className = "edicio";
	tr.append(tdPlat(t), td("data", inici), td("etiqueta", etiqueta), td("temps", durada), td("accions", icona(SI, "desa", desa), icona(NO, "cancel·la", cancel)));
	setTimeout(() => etiqueta.focus());
	return tr;
}

// d'una sessió es pot canviar l'etiqueta (també la dels seus blocs) i l'hora d'inici i el temps de cada bloc i de cada
// descans. Han de seguir en ordre i sense trepitjar-se (ho comprova també el servidor): si un s'allarga o es fa
// més tard, els de després es mouen el que calgui, i es veu abans de desar
function filaEdicioSessio(t) {
	const etiqueta = el("input", { value: t.label, maxLength: 100, placeholder: "etiqueta", ariaLabel: "etiqueta" });
	const noms = nomsPassos(t, true);
	const passos = t.fil.map((p, i) => {
		const fix = typeof p.id !== "number";   // (encara és només en aquest dispositiu)
		return { p, nom: noms[i], startedAt: p.startedAt, ms: p.endedAt - p.startedAt,
			inici: el("input", { type: "datetime-local", value: perInput(p.startedAt), ariaLabel: noms[i] + ": inici", disabled: fix }),
			durada: el("input", { className: "durada", value: duracio(p.endedAt - p.startedAt), title: "h:mm:ss", ariaLabel: noms[i] + ": temps", disabled: fix }) };
	});
	const fiDe = (x) => x.startedAt + x.ms;
	// llegeix els camps (el que no s'ha tocat conserva els segons). Retorna si ha hagut de moure algun dels de després
	function llegeix() {
		let mogut = false, empeny = false;
		passos.forEach((x, i) => {
			const abans = passos[i - 1];
			let tocat = false;
			if (x.inici.value !== perInput(x.startedAt)) {
				x.startedAt = new Date(x.inici.value).getTime();
				// (els camps no tenen segons: si és el mateix minut en què acaba l'anterior, comença just llavors)
				if (abans && x.startedAt < fiDe(abans) && x.inici.value === perInput(fiDe(abans))) x.startedAt = fiDe(abans);
				tocat = true;
			}
			if (x.durada.value.trim() !== duracio(x.ms)) { x.ms = llegeixDurada(x.durada.value) ?? NaN; tocat = true; }
			if (!tocat && empeny && x.startedAt < fiDe(abans)) { x.startedAt = fiDe(abans); x.inici.value = perInput(x.startedAt); mogut = true; }
			empeny ||= tocat;
		});
		return mogut;
	}
	function incoherencia() {
		for (const [i, x] of passos.entries()) {
			if (!Number.isFinite(x.startedAt)) return x.nom + ": l'hora d'inici no és vàlida.";
			if (!Number.isFinite(x.ms) || (x.p.tipus === "bloc" && x.ms < 1000)) return x.nom + ": el temps no és vàlid (h:mm:ss).";
			if (i && x.startedAt < fiDe(passos[i - 1])) return "hores incoherents: " + x.nom + " comença abans que acabi " + passos[i - 1].nom + ".";
			if (fiDe(x) > Date.now() + 60_000) return "hores incoherents: " + x.nom + " acaba en el futur.";
		}
		return null;
	}
	const tr = el("tr", { className: "edicio de-sessio" });
	// (mentre s'edita, els passos desplegats no surten dos cops)
	const amagaPassos = (si) => { for (const r of document.querySelectorAll(`tr.pas[data-sessio="${t.id}"]`)) r.hidden = si; };
	const cancel = () => { amagaPassos(false); tr.replaceWith(filaNormal(t)); };
	amagaPassos(true);
	const desa = async () => {
		error();
		if (llegeix()) return avis("s'han mogut les hores dels de després perquè no es trepitgin: revisa-ho i torna a desar.");
		// només els que s'han tocat
		const canviats = passos.filter((x) => x.startedAt !== x.p.startedAt || x.ms !== x.p.endedAt - x.p.startedAt);
		const malament = canviats.length ? incoherencia() : null;
		if (malament) return error(malament);
		const de = (tipus) => canviats.filter((x) => x.p.tipus === tipus).map((x) => ({ id: x.p.id, startedAt: x.startedAt, ms: x.ms }));
		const cos = { label: etiqueta.value, blocks: de("bloc"), descansos: de("descans") };
		try { if (!canviats.length) await canvia(t, "edit", cos); else if (!(await desaHores(t, cos))) return; tr.replaceWith(filaNormal(t)); await carrega(); }
		catch (err) { error(err.message); }
	};
	for (const x of passos) x.inici.onchange = x.durada.onchange = llegeix;
	for (const i of [etiqueta, ...passos.flatMap((x) => [x.inici, x.durada])]) i.onkeydown = (e) => { if (e.key === "Enter") desa(); if (e.key === "Escape") cancel(); };
	const camps = td("etiqueta", etiqueta, ...passos.map((x) => el("div", { className: "edita-pas" + (x.p.tipus === "descans" ? " descans" : "") }, el("span", {}, x.nom), x.inici, x.durada)));
	camps.colSpan = 3;
	tr.append(tdPlat(t), camps, td("accions", icona(SI, "desa", desa), icona(NO, "cancel·la", cancel)));
	setTimeout(() => etiqueta.focus());
	return tr;
}

function filaEsborra(t) {
	const tr = filaNormal(t);
	const no = () => tr.replaceWith(filaNormal(t));
	const si = async () => {
		error();
		try { await canvia(t, "delete", {}); await carrega(); }
		catch (err) { error(err.message); }
	};
	// mateixa amplada que el llapis i la paperera: ✓ esborra, ✕ cancel·la; la fila es ratlla
	tr.classList.add("a-esborrar");
	tr.lastChild.replaceChildren(icona(SI, "sí, esborra-ho", si), icona(NO, "no, deixa-ho", no));
	return tr;
}

// quants plats es mostren (0 = tots): de primer, 10
const PLATS_DE_PRIMER = 10;
let quants = PLATS_DE_PRIMER;

// ordre de la taula de plats: columna i sentit (per defecte, els més nous primer); es recorda
const SENTIT_INICIAL = { data: "desc", etiqueta: "asc", temps: "desc" };
const PER_DATA = { col: "data", dir: "desc" };
let ordre = PER_DATA;
try {
	const desat = JSON.parse(localStorage.getItem("ordre-plats"));
	if (desat && SENTIT_INICIAL[desat.col] && ["asc", "desc"].includes(desat.dir)) ordre = desat;
} catch {}
function pintaOrdre() {
	for (const th of document.querySelectorAll("#capcalera-plats th[data-col]")) {
		const actiu = th.dataset.col === ordre.col;
		if (actiu) th.setAttribute("aria-sort", ordre.dir === "asc" ? "ascending" : "descending");
		else th.removeAttribute("aria-sort");
		th.querySelector(".sentit").textContent = actiu ? (ordre.dir === "asc" ? "▴" : "▾") : "";
	}
}
for (const th of document.querySelectorAll("#capcalera-plats th[data-col]")) {
	th.querySelector("button").onclick = () => {
		const col = th.dataset.col;
		ordre = { col, dir: col === ordre.col ? (ordre.dir === "asc" ? "desc" : "asc") : SENTIT_INICIAL[col] };
		localStorage.setItem("ordre-plats", JSON.stringify(ordre));
		pintaOrdre();
		carrega().catch((err) => error(err.message));
	};
}
pintaOrdre();

// el mateix plat pot sortir a dos llocs (el darrer plat i la llista): es refresquen tots dos
function refrescaPlat(t) {
	for (const tr of document.querySelectorAll(`tr.plat[data-id="${clauPlat(t)}"]`)) tr.replaceWith(filaNormal(t));
}

// el darrer plat acabat, al quadre de sota el microones
function mostraDarrer(t) {
	$("darrer").hidden = !t;
	if (t) $("darrer-icona").src = menjarDe(t.food).color;   // ja escalfat: amb els seus colors
	$("darrer-plat").replaceChildren(...(t ? filesPlat(t) : []));
}

// els 4 d'abans del darrer; se'n pot obrir un, que ensenya la data i les icones
const RECENTS = 4;
let recentObert = null;
function mostraRecents(timers, darrer, total) {
	const files = timers.filter((t) => !darrer || clauPlat(t) !== clauPlat(darrer)).slice(0, RECENTS);
	$("recents").hidden = files.length === 0;
	$("cap-a-tots").hidden = total === 0;
	$("llista-recents").replaceChildren(...files.flatMap(filesPlat));
}
$("llista-recents").onclick = (e) => {
	const tr = e.target.closest("tr.plat");
	if (!tr || tr.classList.contains("a-esborrar") || e.target.closest("td.accions, .fil-boto")) return;
	$("llista-recents").querySelector("tr.fila-comentari")?.remove();
	recentObert = recentObert === tr.dataset.id ? null : tr.dataset.id;
	for (const x of $("llista-recents").querySelectorAll("tr.plat")) {
		const obert = x.dataset.id === recentObert;
		x.classList.toggle("oberta", obert);
		x.querySelector(".obre-plat").ariaExpanded = String(obert);
	}
};

function mostraLlista(timers, total, totalMs) {
	$("llista").replaceChildren(...timers.flatMap(filesPlat));
	const n = filtresActius();
	$("taula").hidden = timers.length === 0;
	$("buit").hidden = timers.length > 0;
	$("buit").textContent = n ? "cap plat amb aquests filtres." : "encara no n'has escalfat cap.";
	$("mes-plats").hidden = timers.length >= total;
	// amb filtres: quants plats hi passen i quant temps sumen
	$("compte-filtres").textContent = n ? "filtres (" + n + ")" : "filtres";
	marcaDrecera();
	pintaFiltresDesats();
	$("resum-filtres").hidden = !n || !total;
	$("resum-filtres").textContent = total + (total === 1 ? " plat" : " plats") + " | " + hm(totalMs || 0) + " en total";
}

// `suau`: en segon pla; si no hi ha res de nou, les llistes no es tornen a pintar (i no es perd el que s'hi edita)
let nCarrega = 0, carregaPintada = 0, signatura = null;
let llistesPendents = false;
const editantLlistes = () => $("comentari").open || !!document.querySelector(":is(#darrer-plat, #llista-recents, #llista) :is(input, textarea, .a-esborrar)");
async function carrega(suau = false) {
	const torn = ++nCarrega;
	// amb filtres, les gràfiques es fan només amb els plats que hi passen (totsElsCronos són sempre tots:
	// en surten les etiquetes del filtre i el que compten els amics)
	if ((await ForaLinia.accions(soc.id)).length) diuRebutjades(await sincronitza());
	let filtre = parametresFiltres();
	// se'n demanen com a mínim 50, perquè sense connexió n'hi hagi més dels que es veuen
	// els recents de la principal són sempre els més nous: amb filtres o amb un altre ordre a "tots els plats", es
	// demanen a part (i són els que es desen al dispositiu)
	const demanaLlista = (o, f) => api("api/timers?limit=" + (quants && Math.max(quants, 50)) + "&sort=" + o.col + "&dir=" + o.dir + "&" + f);
	const sense = (...noms) => new URLSearchParams([...filtre].filter(([k]) => !noms.includes(k)));
	const demana = () => Promise.all([demanaLlista(ordre, filtre), api("api/timers/all"),
		// (sense el filtre d'etiqueta: a la taula i a les barres també hi surten les que no s'han triat, en gris)
		sense("etiqueta").size ? api("api/timers/all?" + sense("etiqueta")) : null,
		connexio && (filtre.size || ordre.col !== PER_DATA.col || ordre.dir !== PER_DATA.dir) ? demanaLlista(PER_DATA, "") : null,
		// (amb el filtre d'estrelles, "quantes de cada" es fa amb els altres filtres)
		filtre.has("estrelles") ? api("api/timers/all?" + sense("etiqueta", "estrelles")) : null]);
	let rebut;
	try { rebut = await demana(); }
	catch (err) { if (!(err instanceof SenseXarxa) || !filtre.size) throw err; filtre = parametresFiltres(); rebut = await demana(); }
	let [estat, tots, filtrats, perData, senseEstrelles] = rebut;
	if (!connexio) ({ dades: estat, tots } = ForaLinia.aplica(estat, tots, await ForaLinia.accions(soc.id), Date.now()));
	// (una resposta que arriba tard no trepitja una de més nova)
	if (torn < carregaPintada || !soc) return;
	// (ni una d'uns filtres que ja s'han tornat a canviar: la dels d'ara està a punt d'arribar)
	if (torn < nCarrega && String(filtre) !== String(parametresFiltres())) return;
	carregaPintada = torn;
	if (connexio) versions.plats = estat.versio;
	pintaDades({ estat, tots, filtrats, perData, senseEstrelles }, suau);
}
// pinta el que ha dit el servidor o, en obrir l'app (provisional) i sense connexió, el que hi ha desat
function pintaDades({ estat, tots, filtrats, perData, senseEstrelles }, suau) {
	const deCopia = provisional && nCarrega === 0;
	if (!connexio || deCopia) {
		// (la còpia són els més nous: l'ordre de "tots els plats" es fa aquí)
		perData = { ...estat, recent: [...estat.recent].sort((a, b) => b.startedAt - a.startedAt) };
		const per = { data: (t) => t.startedAt, temps: tempsDe }[ordre.col], signe = ordre.dir === "asc" ? 1 : -1;
		estat.recent.sort((a, b) => per ? signe * (per(a) - per(b)) : (a.label === "") - (b.label === "") || signe * a.label.localeCompare(b.label, "ca") || b.startedAt - a.startedAt);
	}
	const { running, pomodoro: serie, last, total, totalMs, unlocked } = estat, nous = perData || estat;
	const recent = quants ? estat.recent.slice(0, quants) : estat.recent;
	cronosFiltrats = filtrats;
	senseFiltreEstrelles = senseEstrelles || null;
	const eraCopia = provisional && !deCopia;
	if (eraCopia) { provisional = false; }
	const abans = enMarxa, descansAbans = pomodoro;
	enMarxa = running;
	pomodoro = serie;
	const plat = menjarDe((abans || descansAbans || {}).food), nou = esSecret(plat) && (unlocked || []).includes(plat.id);
	desaDesbloquejats(unlocked || []);
	if (nou) revela(plat);
	// (una còpia desada per una versió d'abans no diu quan)
	rebostMeu = estat.rebost || Object.fromEntries((unlocked || []).map((f) => [f, 0]));
	if (!neveraPerDesar) neveraMeva = estat.nevera || null;
	if (apartat === "rebost") pintaMeuRebost();
	pintaAvisGeneral(estat.avis);
	if (connexio && !deCopia && estat.temporada) desaTemporada(estat.temporada);
	if (!deCopia && !eraCopia) sonaSiHaAcabat(abans);
	// (un descans que ja havia passat del seu temps quan s'ha obert la pàgina no sona)
	if (descansPassat() && descansAbans?.breakEndsAt !== pomodoro.breakEndsAt) sonatPer = clauFinal();
	// (el que s'ha escrit per al plat següent no s'esborra)
	if (!running && !serie && (abans || descansAbans)) $("etiqueta").value = "";
	totsElsCronos = tots;
	platsVistos = [last, ...nous.recent].filter(Boolean);
	mostraEstat();
	pintaRepren();
	if (eraCopia) jaAlDia();
	const nova = JSON.stringify([recent, last, total, totalMs, nous.recent.slice(0, RECENTS + 1), nous.total, tots, filtrats, String(parametresFiltres()), connexio, ordre, clauDia(new Date()), !!(running || serie)]);
	// (un refresc que no ha demanat ningú no trepitja el que s'està editant a les llistes: es pintarà després)
	llistesPendents = suau && nova !== signatura && editantLlistes();
	if (llistesPendents) { if (!deCopia) actualitzaNotificacio(); return; }
	if (!suau || nova !== signatura) {
		mostraDarrer(last);
		mostraRecents(nous.recent, last, nous.total);
		omplEtiquetesFiltre();
		mostraLlista(recent, total, totalMs);
		if (apartat === "estadistiques") mostraEstadistiques();
	}
	signatura = nova;
	if (!deCopia) actualitzaNotificacio();
	directe();
	preguntaSolapat();
}
