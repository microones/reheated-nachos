// Els amics: el llistat, les sol·licituds, la cerca, el perfil i no molestar

// ---- amics ----
// llistat d'amics, sol·licituds i perfil de cada amic (amics?amic=<id>). Només hi veus el que cadascú
// comparteix (configuració); els comentaris i les valoracions no es comparteixen mai
let amics = null;          // l'última resposta de api/friends
let obert = null;          // perfil obert: { id, name, email, shareStats, shareLabels, live, timers }
const esDemo = () => soc && soc.email === "demo@microones.cat";

// si un amic escalfa ara mateix (en pausa no és escalfar: ni fum, ni compta)
const escalfa = (f) => !!f.live && !f.live.pausedAt;
// temps que porta escalfant (sense les pauses)
const tempsViu = (l) => (l.pausedAt ?? Date.now()) - l.startedAt - l.pausedMs;
const nomMenjar = (id) => (MENJARS.find((m) => m.id === id) || { nom: id }).nom;
// "escalfant natxos | física | 00:12:03": es refresca cada segon
function estatViu(l) {
	const p = el("span", { className: "viu" + (l.pausedAt ? " en-pausa" : "") });
	p.viu = l;
	return p;
}
// el rellotge va en una caixa d'amplada fixa (la Georgia no té xifres totes iguals): si no, en
// canviar cada segon, tota la línia es mouria
function refrescaVius() {
	for (const p of document.querySelectorAll(".viu")) {
		const l = p.viu;
		if (!l) continue;
		const text = (l.pausedAt ? "en pausa | " : "escalfant ") + nomMenjar(l.food) + (l.label ? " | " + l.label : "") + " | ";
		if (!p.hora || p.davant !== text) {
			p.davant = text;
			p.hora = el("span", { className: "hora-viu" });
			p.replaceChildren(text, p.hora);
		}
		p.hora.textContent = duracio(tempsViu(l));
	}
}

function insignia(n) {
	$("insignia-amics").replaceChildren(...(n ? [el("span", { className: "insignia", title: n + " sol·licituds" }, String(n))] : []));
}

async function carregaAmics() {
	const canvis = canvisMolestar, desant = desantMolestar, nous = await api("api/friends?since=" + dilluns(new Date()).getTime());
	// (si mentrestant s'ha premut el botó de no molestar, o encara s'estava desant, val el botó)
	if ((desant || canvis !== canvisMolestar) && amics) nous.dnd = amics.dnd;
	amics = nous;
	versions.amics = nous.versio;
	amicsDemanats = Date.now();
	mostraFotoMeva(amics.avatar);
	insignia(amics.received.length);
	pintaDibuixets();
	obreDibuixetsNous();
	pintaAmics();
}

// ---- no molestar: els amics no et poden enviar dibuixets, i ho veuen a la teva foto ----
// es desa al compte i val per al plat que hi ha en marxa: en acabar-lo, es desactiva sol (també al servidor)
const NO_MOLESTAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M7 12h10" stroke-width="2.8"/></svg>';
let canvisMolestar = 0, desantMolestar = false, hiHaviaPlat = false;
function pintaNoMolestar() {
	const hiHaPlat = !!(enMarxa || pomodoro);
	if (hiHaviaPlat && !hiHaPlat && amics) amics.dnd = false;
	hiHaviaPlat = hiHaPlat;
	const b = $("no-molestar"), si = !!(amics && amics.dnd);
	// només mentre hi ha un plat al microones (també en pausa o al descans) i si hi ha amics que en puguin enviar
	b.hidden = !amics || !amics.friends.length || !hiHaPlat || esDemo();
	b.ariaPressed = String(si);
	b.disabled = !connexio;
	b.title = connexio ? "no molestar" : "no molestar (cal connexió)";
	// (a la fila del plat, al lloc de l'estrella dels preferits, que mentre s'escalfa no es pot fer servir)
	$("boto-preferit").hidden = esDemo() || !b.hidden;
}
$("no-molestar").onclick = async () => {
	if (desantMolestar) return;
	const vol = !amics.dnd;
	const posa = (si) => { canvisMolestar++; if (amics) amics.dnd = si; pintaNoMolestar(); };
	error();
	desantMolestar = true;
	posa(vol);
	if (vol) diuElGat("tutorial-no-molestar", "mentre escalfes aquest plat, els teus amics no et podran enviar dibuixets, perquè no et distreguis. quan l'aturis, es desactiva sol.");
	try { posa((await api("api/account/settings", { dnd: vol })).dnd); }
	catch (err) { posa(!vol); error(err.message); }
	finally { desantMolestar = false; }
};
$("no-molestar").innerHTML = NO_MOLESTAR;
const segellMolestar = (f) => f.dnd ? [el("span", { className: "segell-molestar", title: "no molestar", role: "img", ariaLabel: "no molestar", innerHTML: NO_MOLESTAR })] : [];

// la foto d'algú en un quadret de `mida` px
function foto(id, versio, mida) {
	return el("img", { className: "foto", src: "api/avatar/" + encodeURIComponent(id) + "?v=" + versio, alt: "", width: mida, height: mida });
}


// qui no té foto: la inicial dins d'un natxo (del color del tema), girat diferent per a cada persona
// (surt del seu id: sempre és el mateix, i tothom el veu igual)
function inicialDe(id, nom, mida) {
	let h = 0;
	for (const c of id) h = (h * 31 + c.codePointAt(0)) >>> 0;
	const natxo = el("img", { src: srcIcona("natxo.svg"), alt: "", style: `transform: rotate(${(h % 24) * 15}deg) scaleX(${(h >> 8) % 2 ? -1 : 1})` });
	natxo.dataset.icona = "natxo.svg";
	return el("span", { className: "inicial", style: `width:${mida}px;height:${mida}px;font-size:${Math.round(mida * 0.36)}px` }, natxo, el("span", {}, [...nom.trim()][0] || "?"));
}
// una fila de la llista d'amics: foto (o la inicial, perquè tots els noms quedin alineats),
// amb el fum a sobre si escalfa ara mateix; el nom (enllaç al perfil), l'estat i, si cal, el nom d'usuari
function filaAmic(f, ambUsuari) {
	const mida = 36;
	const img = f.avatar
		? el("img", { className: "foto", src: "api/avatar/" + encodeURIComponent(f.id) + "?v=" + f.avatar, alt: "", width: mida, height: mida })
		: inicialDe(f.id, nomDe(f), mida);
	const quadre = el("span", { className: "amb-foto" }, img, ...(escalfa(f) ? [imgFum()] : []), ...segellMolestar(f));
	const estat = f.live ? estatViu(f.live) : el("span", { className: "gris" }, f.weekMs ? hm(f.weekMs) + " aquesta setmana" : "");
	estat.classList.add("estat");
	return el("li", { className: escalfa(f) ? "escalfant" : "" }, quadre, el("span", { className: "qui" },
		el("a", { className: "nom", href: "amics?amic=" + encodeURIComponent(f.id) }, nomDe(f)),
		estat,
		...(ambUsuari && f.username ? [el("span", { className: "usuari gris" }, "@" + f.username)] : [])));
}

function pintaAmics() {
	if (!amics) return;
	pintaNoMolestar();
	if (amicObert) return obrePerfil(amicObert);
	// a la caixeta de la principal, quants escalfen ara, perquè vingui de gust entrar-hi
	// (els que tenen el plat en pausa no hi compten: només surten a "ara mateix", després dels que escalfen)
	const escalfen = amics.friends.filter(escalfa);
	const vius = [...escalfen, ...amics.friends.filter((f) => f.live && !escalfa(f))];
	$("viu-amics").hidden = escalfen.length === 0;
	$("n-vius").textContent = escalfen.length + " escalfant";
	if (apartat !== "amics") return;

	// sol·licituds rebudes
	$("rebudes").hidden = amics.received.length === 0;
	$("llista-rebudes").replaceChildren(...amics.received.map((r) => {
		const resol = (accio) => async () => {
			error();
			try { await api("api/friends/requests/" + r.id + "/" + accio, {}); await carregaAmics(); }
			catch (err) { error(err.message); }
		};
		return el("tr", {}, td("", r.name, ...(r.username ? [" ", el("span", { className: "gris" }, "@" + r.username)] : [])),
			td("accions", boto("accepta", resol("accept")), " | ", boto("rebutja", resol("reject"))));
	}));

	// entre tots, aquesta setmana (tu i els amics que comparteixen les estadístiques)
	const dl = dilluns(new Date()).getTime();
	const meu = totsElsCronos.reduce((s, t) => s + (t.startedAt >= dl ? t.endedAt - t.startedAt : 0), 0);
	const dels = amics.friends.reduce((s, f) => s + (f.weekMs || 0), 0);
	$("entre-tots").hidden = amics.friends.length === 0 || meu + dels === 0;
	$("entre-tots").replaceChildren("aquesta setmana, entre tots heu escalfat ", el("strong", {}, hm(meu + dels)));

	// qui està escalfant ara mateix i, al final, qui ho té en pausa (si hi són tots, sense el quadret que batega)
	$("ara-mateix").hidden = vius.length === 0;
	$("directe-amics").hidden = escalfen.length === 0;
	$("llista-vius").replaceChildren(...vius.map((f) => { const li = filaAmic(f, false); if (!f.dnd && amics.canDraw !== false) li.append(botoAvio(f)); return li; }));

	// actius recentment: han escalfat alguna cosa els darrers 8 dies (els que escalfen ara ja surten a dalt)
	// primer, qui ha acabat un plat fa menys
	const actius = amics.friends.filter((f) => f.recent && !f.live).sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
	$("actius").hidden = actius.length === 0;
	$("llista-actius").replaceChildren(...actius.map((f) => filaAmic(f, false)));

	// tots els amics, plegats, amb el cercador
	const n = amics.friends.length;
	$("sense-amics").hidden = n > 0;
	$("obre-historial").hidden = n === 0;
	$("tots-amics").hidden = n === 0;
	$("compte-amics").textContent = "tots els amics: " + n;
	const filtre = $("cerca-amic").value.trim().toLowerCase();
	const trobats = amics.friends.filter((f) => !filtre || f.name.toLowerCase().includes(filtre) || (f.nickname || "").toLowerCase().includes(filtre) || (f.username || "").startsWith(filtre.replace(/^@/, "")));
	$("llista-amics").replaceChildren(...trobats.map((f) => filaAmic(f, true)));
	$("cap-trobat").hidden = trobats.length > 0 || !filtre;

	// amics dels teus amics
	// (els que ja es veien i els has enviat la sol·licitud es queden al seu lloc, per si la vols cancel·lar)
	const nous = new Map(amics.suggested.map((p) => [p.id, p]));
	suggerits = [...suggerits.map((p) => nous.get(p.id) || (solicitudA(p.id) && { ...p, relation: "enviada" })).filter(Boolean),
		...amics.suggested.filter((p) => !suggerits.some((s) => s.id === p.id))];
	$("suggerits").hidden = suggerits.length === 0;
	$("llista-suggerits").replaceChildren(...suggerits.map(filaAmicDeAmic));
	// els trobats pel nom, amb la relació d'ara
	for (const p of cercats) {
		if (amics.friends.some((f) => f.id === p.id)) p.relation = "amic";
		else if (solicitudA(p.id)) p.relation = "enviada";
		else if (p.relation === "enviada") p.relation = "cap";
	}
	if (cercats.length) $("llista-cercats").replaceChildren(...cercats.map(filaAmicDeAmic));

	// enviades i encara pendents (plegades)
	$("compte-enviades").textContent = "pendents de resposta: " + amics.sent.length;
	$("enviades").hidden = amics.sent.length === 0;
	// (les d'abans, enviades a un correu, surten amb el correu que hi vas escriure)
	$("llista-enviades").replaceChildren(...amics.sent.map((r) => el("tr", {}, td("gris", r.email ?? r.name),
		// (una creu, no "cancel·la": al mòbil, el correu necessita tot el lloc)
		td("accions", icona(NO, "cancel·la la sol·licitud", async () => {
			error();
			try { await api("api/friends/requests/" + r.id + "/cancel", {}); await carregaAmics(); }
			catch (err) { error(err.message); }
		})))));
	refrescaVius();
}

let suggerits = [], cercats = [];   // el que es veu a "potser coneixes" i a la cerca
// la sol·licitud pendent que li has enviat des d'una llista (les d'abans, enviades a un correu, no hi compten)
const solicitudA = (id) => amics && amics.sent.find((r) => r.to === id);
$("form-amic").onsubmit = async (e) => {
	e.preventDefault();
	error();
	try {
		const qui = e.target.qui.value.trim();
		if (qui.replace(/^@+/, "").includes("@")) return error("Ara els amics s'afegeixen amb el nom d'usuari, no amb el correu.");
		cercats = await api("api/friends/search", { name: qui });
		$("llista-cercats").replaceChildren(...(cercats.length ? cercats.map(filaAmicDeAmic) : [el("li", { className: "gris" }, "no existeix ningú amb aquest nom")]));
		$("llista-cercats").hidden = false;
	} catch (err) { error(err.message); }
};
const LUPA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 21 21"/></svg>';
const AFEGEIX = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="9.5" cy="8" r="3.8"/><path d="M2.5 20c0-3.9 3.1-7 7-7s7 3.1 7 7"/><path d="M19 7v6M16 10h6"/></svg>';
$("boto-amic").innerHTML = LUPA;
$("form-amic").qui.oninput = () => { $("llista-cercats").hidden = true; };
$("cerca-amic").oninput = pintaAmics;

// ---- perfil d'un amic ----
// les estadístiques són les mateixes que les teves: el bloc es mou aquí i dibuixa els plats de l'amic
// el nom amb què veus un amic: el teu nickname per a ell (privat: només el veus tu) o, si no, el seu
const nomDe = (f) => f.nickname || f.name;
// "amic", "amiga", "amigui" o "amigue", segons com vols que parlem de tu (buit si no se sap o només vols el nom)
const socAmic = () => ({ m: "amic", f: "amiga", i: "amigui", e: "amigue" })[aspecteCompte?.gender] || "";
// al perfil: el nom (o el nickname, amb el nom de debò a sota) i un llapis per posar-li o canviar-li el nickname
function pintaNomAmic(f) {
	// el nom, centrat; el llapis, just a la dreta (fora del centrat)
	$("nom-amic").replaceChildren(el("span", { className: "nom-amb-llapis" }, nomDe(f),
		icona(LLAPIS, f.nickname ? "canvia el nom que li poses" : "posa-li un nom", () => editaNickname(f))));
	$("nom-real-amic").textContent = f.nickname ? f.name : "";
	$("nom-real-amic").hidden = !f.nickname;
}
let editantNickname = null;   // id de l'amic a qui s'està posant nom (perquè un refresc no ho tanqui)
function editaNickname(f) {
	editantNickname = f.id;
	const camp = el("input", { value: f.nickname || "", maxLength: 50, placeholder: f.name, ariaLabel: "nom per " + Noms.a(f.name, f.gender) });
	const tanca = () => { editantNickname = null; pintaNomAmic(f); };
	const desa = async () => {
		error();
		try {
			const r = await api("api/friends/" + encodeURIComponent(f.id) + "/nickname", { nickname: camp.value });
			f.nickname = r.nickname;
			const deLaLlista = amics.friends.find((x) => x.id === f.id);
			if (deLaLlista) deLaLlista.nickname = r.nickname;
			tanca();
		} catch (err) { error(err.message); }
	};
	camp.onkeydown = (e) => { if (e.key === "Enter") desa(); if (e.key === "Escape") tanca(); };
	$("nom-amic").replaceChildren(el("span", { className: "edita-nickname" }, camp, el("span", { className: "botons-nickname" }, icona(SI, "desa", desa), icona(NO, "cancel·la", tanca))));
	$("nom-real-amic").hidden = true;
	setTimeout(() => { camp.focus(); camp.select(); });
}

// la foto del perfil o, si no en té, la inicial, amb el fum a sobre si escalfa ara mateix
const fotoGran = (p, viu) => el("span", { className: "amb-foto" }, p.avatar ? foto(p.id, p.avatar, 88) : inicialDe(p.id, nomDe(p), 88), ...(viu ? [imgFum()] : []), ...segellMolestar(p));

let confirmantDeixar = null;   // id de l'amic del qual es pregunta si vols deixar de ser-ne amic
// en obrir un perfil sense recarregar, res del que es va veure abans
function buidaPerfil() {
	for (const i of ["foto-perfil", "nom-amic", "estat-amic", "deixa-amic", "usuari-amic"]) $(i).replaceChildren();
	for (const i of ["nom-real-amic", "compte-amics-amic", "llista-amics-amic", "relacio-perfil", "no-comparteix", "lloc-estad-amic", "rebost-amic"]) $(i).hidden = true;
}
async function obrePerfil(id) {
	const f = amics.friends.find((x) => x.id === id);
	if (!f) return obrePerfilReduit(id);
	$("relacio-perfil").hidden = true;
	// (també si fins ara només en veies el perfil reduït: us acabeu de fer amics)
	if (!obert || obert.id !== id || !obert.friend) {
		pintaNomAmic(f);
		$("foto-perfil").replaceChildren();
		$("usuari-amic").textContent = f.username ? "@" + f.username : "";
		$("compte-amics-amic").hidden = true;
		$("llista-amics-amic").hidden = true;
		$("estat-amic").replaceChildren();
		$("no-comparteix").hidden = true;
		$("lloc-estad-amic").hidden = $("rebost-amic").hidden = true;
		let rebut;
		try { rebut = await api("api/friends/" + encodeURIComponent(id)); }
		// (sense connexió no s'hi pot entrar: obrePagina el porta a la principal)
		catch (err) { if (err instanceof SenseXarxa && amicObert === id) return ves("amics", true); return error(err.message); }
		if (amicObert !== id) return;   // ja s'ha anat a una altra pàgina
		obert = rebut;
		if (obert.shareStats) {
			mirant = { timers: obert.timers, shareLabels: obert.shareLabels, amagades: new Set(obert.hiddenCharts || []), rangs: obert.heatRanges, buit: Noms.amb(nomDe(f), obert.gender) + " encara no ha escalfat cap plat." };
			despl = 0; triadesAmic.clear(); vistaTriada = false;
			$("lloc-estad-amic").append($("bloc-estad"));
			$("lloc-estad-amic").hidden = false;
			mostraEstadistiques();
		}
		$("no-comparteix").hidden = obert.shareStats;
		$("rebost-amic").hidden = !obert.rebost;
		if (obert.rebost) pintaRebostAmic();
		$("n-amics-amic").textContent = obert.friendCount + (obert.friendCount === 1 ? " amic" : " amics");
		$("compte-amics-amic").hidden = false;
		$("boto-amics-amic").ariaExpanded = "false";
	}
	// l'estat en directe surt del llistat, que es refresca sol
	obert.live = f.live;
	$("estat-amic").replaceChildren(...(f.live ? [estatViu(f.live)] : []));
	// foto gran (o la inicial), amb el fum si escalfa ara mateix
	$("foto-perfil").replaceChildren(fotoGran(f, escalfa(f)));
	const jo = socAmic();
	// demana confirmació, i la pregunta es queda fins que es contesta (la llista es refresca sola)
	$("deixa-amic").classList.toggle("confirmant", confirmantDeixar === id);
	$("deixa-amic").replaceChildren(...(confirmantDeixar === id
		? [(jo ? "segur que vols deixar de ser " + jo + " " + Noms.de(nomDe(f), f.gender) : "segur que vols acabar l'amistat amb " + Noms.amb(nomDe(f), f.gender)) + "? ",
			Object.assign(icona(SI, "sí, deixa de ser amics", async () => {
				try { await api("api/friends/" + encodeURIComponent(id) + "/remove", {}); ves("amics"); }
				catch (err) { error(err.message); }
			}), { className: "icona perill" }), icona(NO, "no", () => { confirmantDeixar = null; pintaAmics(); })]
		: [boto("deixa de ser amics", () => { confirmantDeixar = id; pintaAmics(); })]));
	refrescaVius();
}

// els amics de l'amic: es carreguen en desplegar-los (cada cop, perquè la relació pot haver canviat)
$("boto-amics-amic").onclick = async () => {
	const b = $("boto-amics-amic"), llista = $("llista-amics-amic");
	if (b.ariaExpanded === "true") { b.ariaExpanded = "false"; llista.hidden = true; return; }
	error();
	try {
		const seus = await api("api/friends/" + encodeURIComponent(obert.id) + "/friends");
		llista.replaceChildren(...seus.map(filaAmicDeAmic));
		llista.hidden = seus.length === 0;
		b.ariaExpanded = "true";
	} catch (err) { error(err.message); }
};
// foto (o la inicial), el nom (al seu perfil) i, a la dreta, què hi pots fer
// (hidden: no es deixa trobar pel nom; només se'n sap l'@usuari i no té perfil per obrir)
function filaAmicDeAmic(p) {
	const mida = 36;
	const img = p.avatar
		? el("img", { className: "foto", src: "api/avatar/" + encodeURIComponent(p.id) + "?v=" + p.avatar, alt: "", width: mida, height: mida })
		: inicialDe(p.id, nomDe(p), mida);
	const li = el("li");
	const pinta = () => {
		const accio = accioRelacio(p, pinta), afegir = p.relation === "cap";   // el botó, a la dreta de tot (també al mòbil)
		if (!afegir) accio.classList.add("estat");
		li.replaceChildren(el("span", { className: "amb-foto" }, img), el("span", { className: "qui" },
			p.relation === "jo" || p.hidden ? el("span", { className: "nom" }, p.name) : el("a", { className: "nom", href: "amics?amic=" + encodeURIComponent(p.id) }, nomDe(p)),
			...(afegir ? [] : [accio]),
			...(p.username ? [el("span", { className: "comuns gris" }, "@" + p.username)] : []),
			...(p.common ? [el("span", { className: "comuns gris" }, p.common + (p.common === 1 ? " amic en comú" : " amics en comú"))] : [])), ...(afegir ? [accio] : []));
	};
	pinta();
	return li;
}
// segons com estàs amb algú: enviar-li una sol·licitud, acceptar la seva, o només dir-ho
function accioRelacio(p, enCanvi, ambText) {
	const envia = async () => {
		error();
		try {
			const r = await api("api/friends/request", p.hidden ? { username: p.name } : { id: p.id });
			p.relation = r.friend ? "amic" : "enviada";
			if (r.friend) avis((socAmic() ? "ara ets " + socAmic() + " " + Noms.de(r.friend.name, r.friend.gender) : "ara tens amistat amb " + Noms.amb(r.friend.name, r.friend.gender)) + ".");
			await carregaAmics();
			enCanvi();
		} catch (err) { error(err.message); }
	};
	if (p.relation === "cap") {
		const b = el("button", { type: "button", className: "quadrat envia", title: "envia la sol·licitud", ariaLabel: "envia la sol·licitud " + Noms.a(p.name), innerHTML: AFEGEIX });
		// al perfil, amb el text (si no hi cap, només la icona: encaixaEnvia)
		if (ambText) { b.classList.add("amb-text"); b.append(el("span", {}, "enviar sol·licitud d'amistat")); }
		b.onclick = envia;
		return b;
	}
	if (p.relation === "rebuda") return el("span", {}, boto("accepta la sol·licitud", envia));
	if (p.relation === "enviada") return el("span", { className: "gris" }, "sol·licitud d'amistat enviada ", icona(NO, "cancel·la la sol·licitud", async () => {
		error();
		try {
			const r = solicitudA(p.id);
			if (r) await api("api/friends/requests/" + r.id + "/cancel", {});
			p.relation = "cap";
			await carregaAmics();
			enCanvi();
		} catch (err) { error(err.message); }
	}));
	const text = { jo: "tu", amic: "amics" }[p.relation] || "";
	return el("span", { className: "gris" }, text);
}

// perfil d'algú que no és amic teu (amic d'un amic): només la foto, el nom i el nom d'usuari, i la sol·licitud.
// Ni els seus amics, ni estadístiques
async function obrePerfilReduit(id) {
	if (!obert || obert.id !== id) {
		for (const i of ["compte-amics-amic", "llista-amics-amic", "no-comparteix", "lloc-estad-amic", "rebost-amic"]) $(i).hidden = true;
		$("usuari-amic").textContent = "";
		$("estat-amic").replaceChildren();
		$("deixa-amic").replaceChildren();
		let rebut;
		try { rebut = await api("api/friends/" + encodeURIComponent(id)); }
		catch { if (amicObert === id) ves("amics", true); return; }
		if (amicObert !== id) return;
		obert = rebut;
	}
	// si mentrestant us heu fet amics, el perfil sencer
	if (obert.friend || obert.relation === "amic") { obert = null; return carregaAmics(); }
	$("nom-amic").textContent = obert.name;
	$("usuari-amic").textContent = obert.username ? "@" + obert.username : "";
	$("nom-real-amic").hidden = true;
	$("foto-perfil").replaceChildren(fotoGran(obert));
	const pinta = () => $("relacio-perfil").replaceChildren(accioRelacio(obert, () => { if (obert.relation === "amic") { obert = null; pintaAmics(); } else pinta(); }, true));
	pinta();
	$("relacio-perfil").hidden = false;
	encaixaEnvia();
}
function encaixaEnvia() {
	const lloc = $("relacio-perfil"), b = lloc.querySelector("button.amb-text");
	if (!b) return;
	b.classList.remove("nomes-icona");
	b.classList.toggle("nomes-icona", b.getBoundingClientRect().width > lloc.clientWidth);
}
new ResizeObserver(encaixaEnvia).observe($("relacio-perfil"));
