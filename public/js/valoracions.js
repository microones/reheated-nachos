// Les gràfiques de les valoracions: quantes de cada, la mitjana de cada etiqueta o plat i com van canviant. Només les veu
// qui ha valorat els plats: les dades dels amics no en porten

// amb el filtre d'estrelles posat, els plats que passen els altres filtres: així "quantes de cada" continua sencera (si no, null)
let senseFiltreEstrelles = null;
const haValorat = () => totsElsCronos.some((t) => t.rating);
// els plats del període (i de l'etiqueta triada): una sessió compta un sol cop
function platsUnics(llista, ini, fi) {
	const vistos = new Map();
	for (const t of llista) {
		if (t.startedAt < ini.getTime() || t.startedAt >= fi.getTime() || !compta(t)) continue;
		const k = t.sessioId ? "s" + t.sessioId : t;
		if (!vistos.has(k)) vistos.set(k, t);
	}
	return [...vistos.values()];
}
const mitjanaDe = (l) => l.reduce((s, t) => s + t.rating, 0) / l.length;
const ambComa = (x) => x.toFixed(1).replace(".", ",");
const textValorats = (n) => n + (n === 1 ? " plat valorat" : " plats valorats");
// cinc estrelles; les de la mitjana, plenes fins on toca
let nEstrella = 0;
function dibuixaEstrelles(v) {
	return el("span", { className: "estrelles", ariaHidden: "true", innerHTML: [0, 1, 2, 3, 4].map((i) => {
		const f = Math.max(0, Math.min(1, v - i)), id = "estrella-" + nEstrella++;
		return '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor"><clipPath id="' + id + '"><rect width="' + 16 * f + '" height="16"/></clipPath>' +
			ESTRELLA_D.replace("<path", '<path fill="currentColor" stroke="none" clip-path="url(#' + id + ')"') + ESTRELLA_D + "</svg>";
	}).join("") });
}
const senseValorar = (text) => el("p", { className: "gris" }, text);

// quantes de cada. Clicant una fila es filtren els plats d'aquelles estrelles; tornant-hi, es treu
function pintaValoracions(ini, fi, nomTriada) {
	const tots = platsUnics(senseFiltreEstrelles || cronos(), ini, fi), v = tots.filter((t) => t.rating), lloc = $("quantes-estrelles");
	document.querySelector("#bloc-valoracions .titol-formatget").textContent = "valoracions" + (nomTriada ? " | " + nomTriada : "");
	if (!v.length) return lloc.replaceChildren(senseValorar("cap plat valorat en aquest període."));
	const quantes = [5, 4, 3, 2, 1].map((n) => [n, v.filter((t) => t.rating === n).length]), max = Math.max(...quantes.map((x) => x[1])), m = mitjanaDe(v);
	const filtrades = connexio ? parametresFiltres().getAll("estrelles") : [];
	const focus = lloc.contains(document.activeElement) ? document.activeElement.dataset.n : null;
	lloc.replaceChildren(el("p", { className: "mitjana-estrelles" }, el("strong", {}, ambComa(m)), dibuixaEstrelles(m), el("span", { className: "gris" }, "de mitjana")),
		...quantes.map(([n, q]) => {
			const triada = filtrades.includes(String(n)), barra = el("i");
			barra.style.width = q / max * 100 + "%";
			const b = el("button", { type: "button", className: "fila-estrelles" + (filtrades.length && !triada ? " apagada" : ""), disabled: !connexio || (!q && !triada), ariaPressed: String(triada),
				ariaLabel: n + (n === 1 ? " estrella: " : " estrelles: ") + textPlats(q) }, dibuixaEstrelles(n), el("span", { className: "barra" }, ...(q ? [barra] : [])),
				el("span", { className: "xifra" }, String(q), el("small", {}, percent(q, v.length))));
			if (!q) b.querySelector("small").textContent = "";
			b.dataset.n = n;
			b.onclick = () => filtraEstrelles(triada && filtrades.length === 1 ? "" : String(n));
			return b;
		}),
		el("p", { className: "gris peu-estrelles" }, v.length + " de " + textPlats(tots.length) + (v.length === 1 ? " valorat" : " valorats")));
	if (focus) lloc.querySelector(`[data-n="${focus}"]`).focus({ preventScroll: true });
}
function filtraEstrelles(n) {
	const caixa = document.querySelector('#form-filtres .camps[data-filtre="estrelles"]');
	while (caixa.children.length > 1) caixa.lastElementChild.remove();
	caixa.querySelector("select").value = n;
	botonsCamps();
	aplicaFiltres();
}

// la mitjana de cada etiqueta o de cada plat, si en té tres de valorats: un punt entre 1 i 5
const MIN_VALORATS = 3, MAX_MITJANES = 12;
let mitjanesDe = "etiquetes";
function pintaMitjanes(ini, fi, nomTriada) {
	// (amb una etiqueta triada, només els plats: les etiquetes en serien una de sola)
	const que = nomTriada ? "plats" : mitjanesDe, lloc = $("mitjanes"), per = new Map();
	document.querySelector("#bloc-mitjanes .titol-formatget").textContent = "valoració mitjana" + (nomTriada ? " | " + nomTriada : "");
	$("tria-mitjanes").hidden = !!nomTriada;
	for (const b of $("tria-mitjanes").children) b.ariaPressed = String(b.dataset.de === que);
	const v = platsUnics(cronos(), ini, fi).filter((t) => t.rating);
	for (const t of v) {
		const k = que === "plats" ? t.food || "natxos" : clauEtiqueta(t);
		if (!per.has(k)) per.set(k, { k, nom: que === "plats" ? menjarDe(k).nom : t.label.trim() || "sense etiqueta", l: [] });
		per.get(k).l.push(t);
	}
	const files = [...per.values()].filter((x) => x.l.length >= MIN_VALORATS).map((x) => ({ ...x, m: mitjanaDe(x.l) })).sort((a, b) => b.m - a.m || b.l.length - a.l.length);
	amagaBafarada(lloc.parentElement);
	if (!files.length) return lloc.replaceChildren(senseValorar(v.length ? "calen tres plats valorats " + (que === "plats" ? "de cada plat." : "de cada etiqueta.") : "cap plat valorat en aquest període."));
	const x = (m) => (m - 1) / 4 * 100 + "%";
	const caixa = el("div", { className: "files-mitjana" }, ...files.slice(0, MAX_MITJANES).map((f, i) => {
		const pal = el("i", { className: "pal" }), punt = el("i", { className: "punt" });
		pal.style.width = punt.style.left = x(f.m);
		const fila = el("div", { className: "fila-mitjana" }, el("span", { className: "nom-mitjana" }, ...(que === "plats" ? [el("img", { src: menjarDe(f.k).color, alt: "" })] : []), el("span", {}, f.nom)),
			el("span", { className: "linia" }, pal, punt), el("strong", {}, ambComa(f.m)));
		fila.dataset.i = i;
		return fila;
	}), el("div", { className: "fila-mitjana eix-mitjana", ariaHidden: "true" }, el("span"), el("span", { className: "linia" }, ...[1, 2, 3, 4, 5].map((n) => { const s = el("span", {}, n + "★"); s.style.left = x(n); return s; })), el("span")));
	bafaradesDe(caixa, lloc.parentElement, (t) => t.closest("[data-i]"), (fila) => {
		const f = files[fila.dataset.i], r = fila.querySelector(".punt").getBoundingClientRect(), base = lloc.parentElement.getBoundingClientRect();
		mostraBafarada(lloc.parentElement, r.left - base.left + r.width / 2, r.top - base.top, [[ambComa(f.m) + "★", "valor"], [f.nom, "gris"], [textValorats(f.l.length), "gris"]]);
	}, () => amagaBafarada(lloc.parentElement));
	lloc.replaceChildren(caixa);
}
for (const b of $("tria-mitjanes").children) b.onclick = () => { mitjanesDe = b.dataset.de; mostraEstadistiques(); };

// com van canviant: la mitjana de cada mes de l'any del període (a "tot", de cada mes o, si són més de 3 anys, de cada any)
function pintaEvolucio(ini, fi, nomTriada) {
	const lloc = $("evolucio"), any = ini.getFullYear(), tot = vista === "sempre", anual = tot && sempreAnual(ini, fi);
	const fr = tot ? franges(ini, fi) : MESOS.map((_, i) => [new Date(any, i, 1), new Date(any, i + 1, 1)]);
	document.querySelector("#bloc-evolucio .titol-formatget").textContent = "com van canviant" + (tot ? "" : " | " + any) + (nomTriada ? " | " + nomTriada : "");
	const v = platsUnics(cronos(), fr[0][0], fr.at(-1)[1]).filter((t) => t.rating);
	const punts = fr.map(([a, b], i) => ({ i, a, l: v.filter((t) => t.startedAt >= a.getTime() && t.startedAt < b.getTime()) })).filter((p) => p.l.length).map((p) => ({ ...p, m: mitjanaDe(p.l) }));
	amagaBafarada(lloc.parentElement);
	if (punts.length < 2) return lloc.replaceChildren(senseValorar("calen plats valorats de dos " + (anual ? "anys" : "mesos") + " diferents."));
	const esc = Math.max(1, (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) / 16);
	const W = Math.max(200, Math.floor(lloc.getBoundingClientRect().width) || 600), H = 110, esq = Math.round(30 * esc), dret = Math.round(14 * esc), dalt = 8, baix = Math.round(22 * esc);
	const x = (i) => esq + (fr.length === 1 ? 0.5 : i / (fr.length - 1)) * (W - esq - dret), y = (r) => dalt + (5 - r) / 4 * H;
	const svg = sv("svg", { width: W, height: dalt + H + baix, viewBox: `0 0 ${W} ${dalt + H + baix}`, role: "img", "aria-label": "valoració mitjana: " + punts.map((p) => nomFranja(p.a) + ", " + ambComa(p.m)).join("; ") });
	const text = (px, py, t, ancora) => { const e = sv("text", { x: px, y: py, "text-anchor": ancora, class: "eix" }); e.textContent = t; svg.append(e); };
	function nomFranja(a) { return anual ? String(a.getFullYear()) : MESOS[a.getMonth()] + (tot ? " " + a.getFullYear() : ""); }
	for (let r = 1; r <= 5; r++) { svg.append(sv("line", { x1: esq, x2: W - dret, y1: y(r), y2: y(r), stroke: COLOR_GRAELLA })); text(esq - 6, y(r) + 4, r + "★", "end"); }
	// tants noms com hi càpiguen, sempre separats igual
	const pas = Math.ceil(fr.length / Math.max(2, Math.floor((W - esq - dret) / ((tot && !anual ? 62 : 42) * esc))));
	fr.forEach(([a], i) => { if (i % pas === 0) text(x(i), dalt + H + baix - 5, nomFranja(a), i === 0 && tot ? "start" : i > fr.length - 1 - pas / 2 && tot ? "end" : "middle"); });
	// (la línia es talla als mesos sense cap plat valorat)
	svg.append(sv("path", { d: punts.map((p, k) => (k && punts[k - 1].i === p.i - 1 ? "L" : "M") + x(p.i) + " " + y(p.m)).join(""), fill: "none", stroke: COLOR_ACTUAL, "stroke-width": 2, "stroke-linejoin": "round" }));
	punts.forEach((p) => svg.append(sv("circle", { cx: x(p.i), cy: y(p.m), r: 4.5, fill: COLOR_ACTUAL, stroke: COLOR_FONS, "stroke-width": 2 })));
	punts.forEach((p, k) => { const c = sv("circle", { cx: x(p.i), cy: y(p.m), r: Math.max(10, Math.min(18, (x(1) - x(0)) / 2 || 18)), fill: "transparent" }); c.dataset.k = k; svg.append(c); });
	bafaradesDe(svg, lloc.parentElement, (t) => t.closest("[data-k]"), (c) => {
		const p = punts[c.dataset.k];
		mostraBafarada(lloc.parentElement, x(p.i), y(p.m) - 4, [[ambComa(p.m) + "★", "valor"], [nomFranja(p.a), "gris"], [textValorats(p.l.length), "gris"]]);
	}, () => amagaBafarada(lloc.parentElement));
	lloc.replaceChildren(svg);
}
