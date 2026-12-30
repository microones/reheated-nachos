// Els comentaris en markdown i la valoració amb estrelles

// ---- comentaris en markdown ----
// primer s'escapa tot l'HTML; després només es generen etiquetes conegudes, i els enllaços
// només poden ser http(s) o mailto. Així un comentari no pot injectar res a la pàgina.
const escapa = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
function mdLinia(text) {
	const desats = [];   // codi i enllaços, apartats perquè no s'hi apliqui res més
	const desa = (html) => "\u0000" + (desats.push(html) - 1) + "\u0000";
	const format = (s) => s
		.replace(/\*\*(.+?)\*\*|__(.+?)__/g, (_, a, b) => "<strong>" + (a ?? b) + "</strong>")
		.replace(/(^|[^*\w])\*(?!\s)(.+?)\*(?!\w)/g, "$1<em>$2</em>")
		.replace(/(^|[^_\w])_(?!\s)(.+?)_(?!\w)/g, "$1<em>$2</em>")
		.replace(/~~(.+?)~~/g, "<del>$1</del>");
	let s = text.replace(/`([^`]+)`/g, (_, c) => desa("<code>" + escapa(c) + "</code>"));
	s = escapa(s).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, txt, url) =>
		/^(https?:|mailto:)/i.test(url) ? desa('<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + format(txt) + "</a>") : m);
	return format(s).replace(/\u0000(\d+)\u0000/g, (_, i) => desats[i]);
}
const LLISTA = /^\s*([-*+]|\d+[.)])\s+/, RATLLA = /^\s*([-*_])(\s*\1){2,}\s*$/;
function markdown(text) {
	const linies = text.replace(/\r\n?/g, "\n").split("\n"), html = [];
	let i = 0, m;
	while (i < linies.length) {
		const l = linies[i];
		if (/^\s*```/.test(l)) {
			const codi = [];
			for (i++; i < linies.length && !/^\s*```/.test(linies[i]); i++) codi.push(linies[i]);
			i++;
			html.push("<pre><code>" + escapa(codi.join("\n")) + "</code></pre>");
		} else if ((m = l.match(/^(#{1,6})\s+(.*)$/))) {
			html.push("<h" + m[1].length + ">" + mdLinia(m[2]) + "</h" + m[1].length + ">"); i++;
		} else if (RATLLA.test(l)) {
			html.push("<hr>"); i++;
		} else if (/^\s*>/.test(l)) {
			const cita = [];
			while (i < linies.length && /^\s*>/.test(linies[i])) cita.push(linies[i++].replace(/^\s*>\s?/, ""));
			html.push("<blockquote>" + markdown(cita.join("\n")) + "</blockquote>");
		} else if (LLISTA.test(l)) {
			const tag = /^\s*\d/.test(l) ? "ol" : "ul", items = [];
			while (i < linies.length && LLISTA.test(linies[i])) {
				const item = linies[i++].replace(LLISTA, "");
				// - [ ] tasca / - [x] feta
				const tasca = item.match(/^\[([ xX])\]\s+(.*)$/);
				items.push("<li>" + (tasca ? '<input type="checkbox" disabled' + (tasca[1] === " " ? "" : " checked") + "> " + mdLinia(tasca[2]) : mdLinia(item)) + "</li>");
			}
			html.push("<" + tag + ">" + items.join("") + "</" + tag + ">");
		} else if (!l.trim()) {
			i++;
		} else {
			// paràgraf: els salts de línia es respecten
			const p = [];
			while (i < linies.length && linies[i].trim() && !/^(\s*```|#{1,6}\s|\s*>)/.test(linies[i]) && !LLISTA.test(linies[i]) && !RATLLA.test(linies[i])) p.push(linies[i++]);
			html.push("<p>" + p.map(mdLinia).join("<br>") + "</p>");
		}
	}
	return html.join("");
}

// ---- la primera línia del comentari, sota el nom dels darrers plats ----
// sense el markdown; n'hi surt el que hi cap, amb [...] si continua (a la mateixa línia o a les de sota)
function primeraLinia(comentari) {
	const linies = (comentari || "").split(/\r\n?|\n/).filter((l) => l.trim() && !/^\s*```/.test(l) && !RATLLA.test(l));
	if (!linies.length) return null;
	const neta = linies[0].replace(/^(\s*>)+\s?/, "").replace(/^\s*#{1,6}\s+/, "").replace(LLISTA, "").replace(/^\[[ xX]\]\s+/, "");
	return { text: el("span", { innerHTML: mdLinia(neta) }).textContent.trim(), continua: linies.length > 1 };
}
const CONTINUA = "[...]", extractes = new WeakMap();
function encaixaExtracte(e) {
	const { text, continua } = extractes.get(e), hiCap = () => e.scrollWidth <= e.clientWidth;
	e.textContent = continua ? text + " " + CONTINUA : text;
	if (!e.clientWidth || hiCap()) return;
	const lletres = [...text];
	let min = 0, max = lletres.length;
	while (min < max) {
		const mig = Math.ceil((min + max) / 2);
		e.textContent = lletres.slice(0, mig).join("").trimEnd() + " " + CONTINUA;
		if (hiCap()) min = mig; else max = mig - 1;
	}
	e.textContent = lletres.slice(0, min).join("").trimEnd() + " " + CONTINUA;
}
// en sortir a la pantalla i cada cop que en canvia l'amplada (girar el mòbil)
const midaExtractes = new ResizeObserver((canvis) => { for (const c of canvis) encaixaExtracte(c.target); });
function posaExtracte(e, linia) {
	extractes.set(e, linia);
	midaExtractes.observe(e);
	encaixaExtracte(e);
	return e;
}
function tdExtracte(t) {
	const linia = primeraLinia(t.comment);
	if (!linia || !linia.text) return [];
	const e = posaExtracte(td("extracte", linia.text), linia);
	// (als recents, clicar la fila l'obre)
	e.onclick = () => { if (e.closest("#darrer-plat")) editaComentari(t); };
	return [e];
}

// ---- escriure'l: sempre en un pop-up, amb el text ja formatat a sota ----
// enDesar() es crida quan s'ha desat (t.comment ja és el nou)
let comentat = null;
function obreComentari(t, enDesar) {
	const d = $("comentari"), text = $("text-comentari");
	comentat = { t, enDesar };
	$("titol-comentari").textContent = t.label || nomPlat(menjarDe(t.food));
	$("error-comentari").textContent = "";
	text.value = t.comment || "";
	pintaVistaComentari();
	if (!d.open) d.showModal();
	text.focus();
	text.setSelectionRange(text.value.length, text.value.length);
}
function pintaVistaComentari() {
	const v = $("vista-comentari"), text = $("text-comentari").value;
	v.innerHTML = markdown(text);
	v.hidden = !text.trim();
}
const comentariCanviat = () => !!comentat && $("text-comentari").value !== (comentat.t.comment || "");
$("text-comentari").oninput = pintaVistaComentari;
$("text-comentari").onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $("form-comentari").requestSubmit(); } };
$("form-comentari").onsubmit = async (e) => {
	e.preventDefault();
	const { t, enDesar } = comentat, comment = $("text-comentari").value.trimEnd(), b = $("form-comentari").querySelector(":scope > button");
	if (b.disabled) return;
	b.disabled = true;
	try {
		await canvia(t, "comment", { comment });
		t.comment = comment;
		$("comentari").close();
		enDesar();
	} catch (err) { $("error-comentari").textContent = err.message; }
	finally { b.disabled = false; }
};
// tocar fora o Esc el tanquen, però no si hi ha res a mig escriure (la creu, sempre)
$("comentari").onclick = (e) => { if (e.target === $("comentari")) { if (comentariCanviat()) $("text-comentari").focus(); else $("comentari").close(); } };
$("comentari").oncancel = (e) => { if (comentariCanviat()) e.preventDefault(); };

// ---- llegir-lo: formatat, en una fila sota el plat. Clicant-lo (o el llapis), s'edita ----
function lecturaComentari(t, edita) {
	const text = el("div", { className: "markdown", innerHTML: markdown(t.comment) });
	text.onclick = (e) => { if (!e.target.closest("a") && getSelection().isCollapsed) edita(); };
	return el("div", { className: "lectura-comentari" }, text, icona(LLAPIS, "edita el comentari", edita));
}
function filaComentari(t) {
	const tr = el("tr", { className: "fila-comentari" }, el("td", { colSpan: 5 }, lecturaComentari(t, () => editaComentari(t))));
	tr.dataset.id = clauPlat(t);
	return tr;
}
function editaComentari(t) {
	obreComentari(t, () => {
		refrescaPlat(t);
		for (const tr of document.querySelectorAll(`tr.fila-comentari[data-id="${clauPlat(t)}"]`)) { if (t.comment) tr.replaceWith(filaComentari(t)); else tr.remove(); }
	});
}
// la icona de comentari: si en té, l'obre o el tanca; si no, el pop-up per escriure'l
function commutaComentari(fila, t) {
	const obert = fila.nextElementSibling;
	if (obert && obert.classList.contains("fila-comentari")) return obert.remove();
	if (t.comment && t.comment.trim()) fila.after(filaComentari(t)); else editaComentari(t);
}

// ---- el del plat que s'està escalfant: la primera línia, sota l'etiqueta. El d'un pomodoro és de tota la sessió ----
$("comentari-actiu").onclick = $("boto-comentari").onclick = () => {
	const p = enMarxa || pomodoro;
	if (!p) return;
	const clau = clauPlatActual(), { label, food, comment } = p;
	const t = pomodoro ? { id: pomodoro.clau || pomodoro.sessioId, sessio: 1 } : { id: enMarxa.id };
	obreComentari(Object.assign(t, { label, food, comment }), () => {
		if (clauPlatActual() === clau) for (const x of [enMarxa, pomodoro]) if (x) x.comment = t.comment;
		mostraComentariActiu();
		// (si mentrestant s'ha aturat, ja és a la llista)
		if (clauPlatActual() !== clau) carrega(true).catch(() => {});
	});
};
$("comentari-actiu").append(el("span"), el("span", { className: "llapis", innerHTML: LLAPIS }));
function mostraComentariActiu() {
	const p = enMarxa || pomodoro, linia = p && primeraLinia(p.comment), hiEs = !!linia && !!linia.text, b = $("boto-comentari");
	b.disabled = !p;
	b.innerHTML = p && p.comment ? COMENTARI_PLE : COMENTARI;
	b.title = b.ariaLabel = p && p.comment ? "edita el comentari" : "afegeix un comentari";
	$("comentari-actiu").hidden = !hiEs;
	if (hiEs) posaExtracte($("comentari-actiu").firstChild, linia);
}

// ---- valoració (1 a 5 estrelles) ----
// sense valorar: estrella buida. Valorat: "4★" al mòbil i les cinc estrelles a l'ordinador
function contingutValoracio(n) {
	if (!n) return ESTRELLA;
	return '<span class="curt">' + n + ESTRELLA_PLENA + '</span><span class="llarg">' +
		[1, 2, 3, 4, 5].map((i) => i <= n ? ESTRELLA_PLENA : ESTRELLA).join("") + "</span>";
}
function tancaEstrelles() { for (const d of document.querySelectorAll(".tria-estrelles")) d.remove(); }
// desplega les cinc estrelles sota el botó; en passar-hi per sobre s'omplen fins a aquella
function obreEstrelles(boto, fila, t) {
	const jaObert = boto.parentElement.querySelector(".tria-estrelles");
	tancaEstrelles();
	if (jaObert) return;
	const caixa = el("div", { className: "tria-estrelles", role: "group", ariaLabel: "valoració" });
	const estrelles = [1, 2, 3, 4, 5].map((n) => {
		const b = el("button", { type: "button", className: "icona", innerHTML: ESTRELLA, title: n + (n === 1 ? " estrella" : " estrelles"), ariaLabel: n + (n === 1 ? " estrella" : " estrelles") });
		b.onclick = () => valora(fila, t, n);
		b.onmouseenter = b.onfocus = () => marca(n);
		return b;
	});
	// només canvia una classe (el CSS omple l'estrella): substituir l'SVG enmig d'un clic el perdria
	const marca = (n) => estrelles.forEach((b, i) => b.classList.toggle("plena", i < n));
	caixa.onmouseleave = () => marca(t.rating || 0);
	caixa.append(...estrelles);
	if (t.rating) caixa.append(icona(NO, "treu la valoració", () => valora(fila, t, null)));
	marca(t.rating || 0);
	boto.after(caixa);
	(estrelles[(t.rating || 1) - 1]).focus();
}
async function valora(fila, t, n) {
	error();
	tancaEstrelles();
	try {
		const nou = await canvia(t, "rating", { rating: n });
		t.rating = nou.rating;
		refrescaPlat(t);
		// les gràfiques de les valoracions, de seguida
		for (const x of [...totsElsCronos, ...(cronosFiltrats || []), ...(senseFiltreEstrelles || [])]) if (t.sessio ? x.sessioId === t.id : !x.sessioId && x.id === t.id) x.rating = t.rating;
		if (veuGrafiques()) mostraEstadistiques();
	} catch (err) { error(err.message); }
}
document.addEventListener("click", (e) => { if (!e.target.closest(".tria-estrelles, .boto-valoracio")) tancaEstrelles(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") tancaEstrelles(); });
