// Dos plats que coincideixen: es dibuixen en el temps i es pregunta de qui és el tros que es trepitja (solapats.ts)

// "25 min", "1 h 05 min", "40 s"
const tempsSolapat = (ms) => ms < 60_000 ? Math.round(ms / 1000) + " s" : hm(ms).replace(/^0 h 0?/, "").replace(" h 00 min", " h");
const nomSolapat = (p) => p.label || menjarDe(p.food).nom;

// ---- el pop-up: s'hi veuen els dos plats i es tria. `o`: { plat, altre, motiu, desat } (desat: les hores ja són al servidor)
// Retorna què s'ha triat: "tots" (es queden sencers), "plat" o "altre" (de qui és el tros: s'escurça el que no), "esborra-plat",
// "esborra-altre", o null si s'ha tancat ----
function triaSolapat({ plat, altre, motiu, desat }) {
	const d = $("solapat"), costats = { plat, altre }, xoc = [];
	for (const x of plat.trossos) for (const y of altre.trossos) {
		const a = Math.max(x.startedAt, y.startedAt), b = Math.min(x.endedAt, y.endedAt);
		if (x.tipus === "bloc" && y.tipus === "bloc" && a < b) xoc.push({ a, b });
	}
	// es dibuixa el tros que coincideix i el que hi ha a prop: les sessions d'un altre dia no
	let ini = Math.min(...xoc.map((x) => x.a)), fi = Math.max(...xoc.map((x) => x.b));
	const tots = [...plat.trossos, ...altre.trossos], prop = (t) => t.startedAt - fi < 3600_000 && ini - t.endedAt < 3600_000;
	for (let creix = true; creix;) {
		creix = false;
		for (const t of tots) if (prop(t) && (t.startedAt < ini || t.endedAt > fi)) { ini = Math.min(ini, t.startedAt); fi = Math.max(fi, t.endedAt); creix = true; }
	}
	const pc = (x) => (x - ini) / (fi - ini) * 100, situa = (e, a, b) => { e.style.left = pc(a) + "%"; e.style.width = pc(b) - pc(a) + "%"; return e; };
	const temps = tempsSolapat(altre.coincideixen), ma = motiu === "hores";
	// si es diuen igual, amb l'hora
	const iguals = nomSolapat(plat) === nomSolapat(altre), nom = (p) => nomSolapat(p) + (iguals ? " (" + hora(p.startedAt) + ")" : ""), cita = (p) => "«" + nom(p) + "»";
	// en queda prou, i es pot tocar (el que encara s'escalfa no)
	const queda = { plat: altre.quedenPlat, altre: altre.clau ? altre.queden : 0 };
	const escurca = (q) => (q === "tots" ? null : q === "plat" ? "altre" : "plat");
	let triat = "tots", resultat = null;

	const passos = (p) => {
		const blocs = p.trossos.filter((t) => t.tipus === "bloc"), fora = blocs.filter((t) => t.endedAt <= ini || t.startedAt >= fi);
		const n = p.blocks === null ? "" : blocs.length + (p.blocks ? (blocs.length === 1 ? " bloc" : " blocs") : blocs.length === 1 ? " sessió" : " sessions");
		return n + (fora.length === 1 ? (p.blocks ? "; l'altre, el " : "; l'altra, el ") + data(fora[0].startedAt) : fora.length ? "; " + fora.length + " no surten al dibuix" : "");
	};
	const qui = (p, k, sencer) => {
		const nou = !sencer && escurca(triat) === k, dins = p.trossos.filter((t) => t.endedAt > ini && t.startedAt < fi), des = dins[0].startedAt, fins = p.endedAt === null ? null : Math.max(...dins.map((t) => t.endedAt));
		return el("div", { className: "qui-solapat" }, el("img", { src: menjarDe(p.food).color, alt: menjarDe(p.food).nom }),
			el("span", {}, el("strong", {}, nomSolapat(p)), ...(k === "plat" && !ma ? [" ", iconaSenseWifi()] : []),
				el("small", {}, data(des) + " – " + (fins === null ? "ara" : hora(fins)) + " | ", ...(nou ? [el("s", {}, tempsSolapat(p.ms)), " " + tempsSolapat(queda[k])] : [tempsSolapat(p.ms)]), ...(passos(p) ? [" | " + passos(p)] : []))));
	};
	const via = (p, k) => {
		const dins = p.trossos.filter((t) => t.endedAt > ini && t.startedAt < fi), v = el("div", { className: "via", ariaHidden: "true" });
		dins.forEach((t, i) => {
			// (entre dues sessions, aturat)
			if (i && t.startedAt - dins[i - 1].endedAt > 1000) v.append(situa(el("i", { className: "aturat" }), dins[i - 1].endedAt, t.startedAt));
			v.append(situa(el("i", { className: t.tipus }), t.startedAt, t.endedAt));
		});
		if (escurca(triat) === k) for (const x of xoc) v.append(situa(el("i", { className: "fora" }), x.a, x.b));
		return v;
	};
	// les hores que hi caben: primer les del tros que coincideix i després els extrems
	const hores = () => {
		const minim = 330 / Math.max(8, Math.min(26, Number(getComputedStyle(document.documentElement).getPropertyValue("--ample-em")) - 2) - 2), l = [];
		const posa = (x, c) => { const p = pc(x); if (l.every((y) => Math.abs(y.p - p) >= minim && y.t !== hora(x))) l.push({ p, t: hora(x), c }); };
		for (const x of xoc) { posa(x.a, "xoc"); posa(x.b, "xoc"); }
		posa(ini, ""); posa(fi, "");
		return el("div", { className: "hores-solapat" }, ...l.map(({ p, t, c }) => { const s = el("span", { className: c + (p < minim / 2 ? " primera" : p > 100 - minim / 2 ? " ultima" : "") }, t); s.style.left = p + "%"; return s; }));
	};
	const efecte = () => {
		if (triat !== "tots") {
			const k = escurca(triat), p = costats[k], partit = p.blocks === null && xoc.some((x) => x.a > p.startedAt && x.b < p.endedAt);
			return cita(p) + " s'escurça: de " + tempsSolapat(p.ms) + " a " + tempsSolapat(queda[k]) + (partit ? ", en dues sessions" : "") + ".";
		}
		const buit = ["plat", "altre"].find((k) => !queda[k] && costats[k].endedAt !== null);
		return "tots dos es queden sencers." + (altre.clau ? "" : " " + cita(altre) + " encara s'escalfa: no es pot canviar fins que s'aturi.") + (buit ? " de " + cita(costats[buit]) + " no en quedaria res: si no el vols, esborra'l." : "");
	};
	const pinta = () => {
		const vies = el("div", { className: "vies" }, via(plat, "plat"), hores(), via(altre, "altre"), ...xoc.map((x) => situa(el("div", { className: "banda" }), x.a, x.b)));
		$("temps-solapat").replaceChildren(qui(plat, "plat"), vies, qui(altre, "altre"));
		const te = (c) => !!vies.querySelector("." + c), clau = [["descans", "descans: no compta"], ["aturat", "aturat: no compta"], ["fora", "es treu"]].filter(([c]) => te(c));
		$("clau-solapat").replaceChildren(...(clau.length ? [el("span", {}, "escalfant"), ...clau.map(([c, t]) => el("span", { className: c }, t))] : []));
		for (const b of $("tria-solapat").children) b.ariaPressed = String(b.dataset.tria === triat);
		$("efecte-solapat").textContent = efecte();
		$("desa-solapat").textContent = triat !== "tots" ? "desa" : ma && !desat ? "desa igualment" : "deixa'ls tal com estan";
	};
	const quant = temps + (xoc.length > 1 ? ", en " + xoc.length + " estones" : ""), negreta = (p) => el("strong", {}, nom(p)), ara = altre.endedAt === null;
	$("text-solapat").replaceChildren(...(ma
		? [desat ? "amb les hores que hi vas posar sense connexió, " : "amb les hores noves, ", negreta(plat), " s'escalfa mentre també s'escalfava ", negreta(altre)]
		: ["s'ha escalfat ", negreta(plat), " sense internet ", iconaSenseWifi(), " mentre en un altre dispositiu " + (ara ? "s'escalfa " : "s'escalfava "), negreta(altre)]),
		". coincideixen " + quant + ", que " + (ma && !desat ? "comptaran" : "ara compten") + " dues vegades a les estadístiques.");
	$("pregunta-solapat").textContent = "de qui és aquest temps (" + temps + ")?";
	$("tria-solapat").replaceChildren(...[["plat", nom(plat)], ["tots", "tots dos"], ["altre", nom(altre)]].map(([q, text]) => {
		const b = el("button", { type: "button", disabled: q !== "tots" && !queda[escurca(q)] }, text);
		b.dataset.tria = q;
		b.onclick = () => { triat = q; pinta(); };
		return b;
	}));
	d.querySelector(".esborra-solapat").replaceChildren(...["plat", "altre"].filter((k) => k === "plat" || altre.clau).map((k) => {
		const b = boto("esborra " + nom(costats[k]), () => segurEsborra(cita(costats[k]), qui(costats[k], k, true), () => { resultat = "esborra-" + k; d.close(); }));
		b.classList.add("perill");
		return b;
	}));
	$("torna-solapat").hidden = !ma || !!desat;
	$("torna-solapat").onclick = () => d.close();
	$("desa-solapat").onclick = () => { resultat = triat; d.close(); };
	pinta();
	return new Promise((fet) => {
		d.onclose = () => fet(resultat);
		d.showModal();
		d.scrollTop = 0;
	});
}
// en acceptar, es tanquen tots dos
function segurEsborra(nom, plat, si) {
	const d = $("segur-esborra");
	$("titol-esborra").textContent = "esborrar " + nom + "?";
	$("plat-esborra").replaceChildren(plat);
	$("si-esborra").onclick = () => { d.close(); si(); };
	$("no-esborra").onclick = () => d.close();
	d.showModal();
}
// el que s'ha triat, tal com ho vol el servidor (api/timers/resolve)
const passosSolapat = (triat, plat, altre) => ({ plat: [{ clau: altre, respecte: plat }], altre: [{ clau: plat, respecte: altre }], "esborra-plat": [{ esborra: plat }], "esborra-altre": [{ esborra: altre }] })[triat] || [];

// ---- els que ja són al servidor: ho diu en sincronitzar, i es recorda fins que es contesta (la pàgina es pot tancar abans) ----
let solapats = [];
function recordaSolapats(nous) {
	solapats = [...solapats.filter((s) => !nous.some((x) => x.clau === s.clau)), ...nous];
	if (solapats.length) localStorage.setItem("solapats", JSON.stringify({ de: soc.id, llista: solapats })); else localStorage.removeItem("solapats");
}
function llegeixSolapats() {
	try { const d = JSON.parse(localStorage.getItem("solapats")); solapats = d && d.de === soc.id && Array.isArray(d.llista) ? d.llista : []; } catch { solapats = []; }
}
// (el compte demo el fa servir molta gent alhora: allà coincideixen sempre)
let preguntant = false;
async function preguntaSolapat() {
	if (preguntant || !soc || soc.mustChangePassword || esDemo() || !connexio || provisional || document.visibilityState !== "visible") return;
	llegeixSolapats();
	const s = solapats[0], obert = document.querySelector("dialog[open]");
	if (!s) return;
	if (obert) { obert.addEventListener("close", () => setTimeout(preguntaSolapat), { once: true }); return; }
	preguntant = true;
	try {
		// (deixats: amb quins ja s'ha dit que es quedin tal com estan)
		const deixats = s.deixats || [], amb = (a) => a.clau || "ara", altre = s.altres.find((a) => !deixats.includes(amb(a)));
		const triat = altre && await triaSolapat({ plat: s.plat, altre, motiu: s.motiu, desat: true });
		if (!soc) return;
		solapats = solapats.filter((x) => x.clau !== s.clau);
		recordaSolapats([]);
		if (!altre) return;
		const passos = passosSolapat(triat, s.clau, altre.clau);
		if (!passos.length) return recordaSolapats([{ ...s, deixats: [...deixats, amb(altre)] }]);
		error();
		try {
			await api("api/timers/resolve", { passos });
			// si encara coincideix amb algun altre, es torna a preguntar
			const queda = triat === "esborra-plat" ? null : await api("api/timers/overlap?motiu=" + s.motiu + "&clau=" + s.clau);
			if (queda) recordaSolapats([{ ...queda, altres: queda.altres.filter((a) => a.clau !== altre.clau && s.altres.some((x) => amb(x) === amb(a))), deixats }]);
		} catch (err) { diuError(err); }
		await carrega().catch(diuError);
	} finally { preguntant = false; if (soc && solapats.length) setTimeout(preguntaSolapat, 300); }
}

// ---- en canviar les hores a mà: abans de desar-les es mira si coincideixen amb un altre plat ----
// Retorna fals si es vol tornar a editar (i llavors no s'ha desat res)
async function desaHores(t, cos) {
	if (connexio && !esDemo() && typeof t.id === "number" && !t.pendent) {
		await sincronitza();
		const edita = { ruta: "/" + ruta(t) + "/edit", cos };
		let s = null;
		try { s = await api("api/timers/overlap", edita); } catch (err) { if (!(err instanceof SenseXarxa)) throw err; }
		if (s) {
			let passos = [];
			for (const altre of s.altres) {
				const triat = await triaSolapat({ plat: s.plat, altre, motiu: "hores" });
				if (!triat) return false;
				if (triat === "esborra-plat") { await api("api/timers/resolve", { passos: passosSolapat(triat, s.clau) }); return true; }
				passos = [...passos, ...passosSolapat(triat, s.clau, altre.clau)];
			}
			await api("api/timers/resolve", { edita, passos });
			return true;
		}
	}
	await canvia(t, "edit", cos);
	return true;
}
