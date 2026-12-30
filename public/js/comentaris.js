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
function tdExtracte(t) {
	const linia = primeraLinia(t.comment);
	if (!linia || !linia.text) return [];
	const e = td("extracte", linia.text);
	extractes.set(e, linia);
	midaExtractes.observe(e);
	return [e];
}

// comentari d'un plat. Si encara no en té, s'obre directament el quadre per escriure'l (amb el text
// ja formatat a sota); si ja en té, es mostra formatat per llegir-lo, amb un llapis per editar-lo.
// enDesar(nou) es crida quan s'ha desat; enTancar() en tancar-lo sense desar
function editorComentari(t, enDesar, enTancar) {
	const caixa = el("div", { className: "editor-comentari" });
	caixa.dataset.id = clauPlat(t);
	let text = null;   // el quadre d'escriure, només mentre s'edita
	caixa.canvis = () => !!text && text.value !== (t.comment || "");
	caixa.desa = async () => {
		if (!text) return;
		error();
		try {
			const nou = await canvia(t, "comment", { comment: text.value });
			t.comment = nou.comment;
			enDesar(nou);
		} catch (err) { error(err.message); }
	};

	function llegeix() {
		text = null;
		const llapis = icona(LLAPIS, "edita el comentari", edita);
		caixa.enfoca = () => llapis.focus();
		caixa.replaceChildren(el("div", { className: "lectura-comentari" },
			el("div", { className: "markdown", innerHTML: markdown(t.comment) }), llapis));
	}

	function edita() {
		text = el("textarea", { value: t.comment || "", maxLength: 20000, placeholder: "comentari de la sessió (markdown: **negreta**, *cursiva*, # títol, - llista, [enllaç](https://...), `codi`)" });
		const vista = el("div", { className: "markdown" });
		const pinta = () => { vista.innerHTML = markdown(text.value); vista.hidden = !text.value.trim(); };
		text.oninput = pinta;
		text.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) caixa.desa(); };
		caixa.enfoca = () => text.focus();
		// si ja tenia comentari, cancel·lar torna a la lectura; si no, tanca el quadre
		const surt = t.comment ? icona(NO, "cancel·la", llegeix) : icona(NO, "tanca sense desar", enTancar);
		caixa.replaceChildren(text, vista, el("p", { className: "botons-comentari" }, icona(SI, "desa", caixa.desa), surt));
		pinta();
		setTimeout(() => text.focus());
	}

	if (t.comment && t.comment.trim()) llegeix(); else edita();
	return caixa;
}

// fila sota un plat acabat, amb l'editor de comentari
function filaComentari(t) {
	const tr = el("tr", { className: "fila-comentari" });
	tr.dataset.id = clauPlat(t);
	const editor = editorComentari(t, () => {
		// actualitza la icona de la fila de dalt (si no s'està editant)
		const dalt = tr.previousElementSibling;
		if (dalt && dalt.classList.contains("plat")) refrescaPlat(t);
		tr.remove();
	}, () => tr.remove());
	tr.canvis = editor.canvis;
	tr.enfoca = editor.enfoca;
	tr.append(el("td", { colSpan: 5 }, editor));
	return tr;
}

// comentari del plat que s'està escalfant, des de la pantalla d'inici
const editorActiu = () => $("comentari-actiu").firstChild;
function tancaComentariActiu() { $("comentari-actiu").replaceChildren(); }
$("boto-comentari").onclick = () => {
	if (!enMarxa) return;
	const obert = editorActiu();
	if (obert) { if (obert.canvis()) obert.enfoca(); else tancaComentariActiu(); return; }
	$("comentari-actiu").append(editorComentari({ ...enMarxa }, (nou) => {
		if (enMarxa && enMarxa.id === nou.id) enMarxa.comment = nou.comment;
		tancaComentariActiu();
		mostraComentariActiu();
	}, tancaComentariActiu));
};
function mostraComentariActiu() {
	$("boto-comentari").disabled = !enMarxa || /^b/.test(enMarxa.id);   // (un bloc començat sense connexió)
	$("boto-comentari").innerHTML = enMarxa && enMarxa.comment ? COMENTARI_PLE : COMENTARI;
	$("boto-comentari").title = $("boto-comentari").ariaLabel = enMarxa && enMarxa.comment ? "comentari" : "afegeix un comentari";
	// si ja no hi ha aquest plat al microones, el quadre es tanca
	const obert = editorActiu();
	// (aturat des d'un altre dispositiu amb un comentari a mig escriure: es desa)
	if (obert && (!enMarxa || obert.dataset.id !== String(enMarxa.id))) { if (obert.canvis()) obert.desa(); tancaComentariActiu(); }
}

// la icona de comentari obre o tanca el quadre (si hi ha canvis sense desar, no el tanca)
function commutaComentari(fila, t) {
	const obert = fila.nextElementSibling;
	if (obert && obert.classList.contains("fila-comentari") && obert.dataset.id === clauPlat(t)) {
		if (obert.canvis()) obert.enfoca(); else obert.remove();
		return;
	}
	fila.after(filaComentari(t));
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
	} catch (err) { error(err.message); }
}
document.addEventListener("click", (e) => { if (!e.target.closest(".tria-estrelles, .boto-valoracio")) tancaEstrelles(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") tancaEstrelles(); });
