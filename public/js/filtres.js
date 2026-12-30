// Els filtres de "tots els plats"

// ---- filtres de "tots els plats" (els valida també el servidor) ----
// els camps d'un filtre (n'hi pot haver diversos: n'hi ha prou que se'n compleixi un)
const campsDe = (filtre) => [...document.querySelectorAll(`#form-filtres .camps[data-filtre="${filtre}"] > .camp-filtre`)];
const MAX_CAMPS = 10, MAX_ETIQUETES = 50;   // (com el servidor; de les etiquetes, compta les que es trien)
const maxCamps = (filtre) => (filtre === "etiqueta" || filtre === "exclou" ? MAX_ETIQUETES : MAX_CAMPS);
const campPle = (c) => [...c.querySelectorAll("input, select")].some((x) => x.value !== "");
// el + surt a l'últim camp quan és ple; la creu, a tots menys el primer
function botonsCamps() {
	for (const caixa of document.querySelectorAll("#form-filtres .camps")) {
		const camps = [...caixa.children], max = maxCamps(caixa.dataset.filtre);
		camps.forEach((c, i) => {
			let b = c.querySelector(".botons-camp");
			if (!b) { b = el("span", { className: "botons-camp" }); c.append(b); }
			b.replaceChildren(
				...(i === camps.length - 1 && campPle(c) && camps.length < max ? [icona(MES, "afegeix-ne un altre", () => afegeixCamp(caixa))] : []),
				...(i > 0 ? [icona(NO, "treu-lo", () => { c.remove(); botonsCamps(); aplicaFiltres(); })] : []),
				...(i === max - 1 ? [el("small", {}, "com a molt " + max)] : []));
		});
	}
}
function nouCamp(caixa) {
	const nou = caixa.firstElementChild.cloneNode(true);
	nou.querySelector(".botons-camp")?.remove();
	for (const x of nou.querySelectorAll("input, select")) { x.removeAttribute("id"); x.value = ""; }
	caixa.append(nou);
	return nou;
}
function afegeixCamp(caixa) {
	const nou = nouCamp(caixa);
	botonsCamps();
	nou.querySelector("input, select").focus();
}
// treure els filtres també treu els camps de més
function treuCampsDeMes() {
	for (const caixa of document.querySelectorAll("#form-filtres .camps")) while (caixa.children.length > 1) caixa.lastElementChild.remove();
	botonsCamps();
}

// les etiquetes que surten a la llista: { clau, nom, variants }. "Física" i "física" són la mateixa, com a la taula de les
// estadístiques; el servidor les compara exactes, i per això se li envien totes les variants. Cada <select> en guarda la posició
let etiquetesFiltre = [];
const clauDe = (nom) => nom.trim().toLowerCase();
// (les de "etiqueta" i, després, les de "exclou")
const llistesEtiquetes = () => ["etiqueta", "exclou"].flatMap((f) => campsDe(f).map((c) => c.querySelector("select")));
const etiquetaDe = (sel) => (sel.value === "" ? null : etiquetesFiltre[Number(sel.value)]);
// les teves etiquetes (de més a menys usada), sense perdre les que hi ha triades (noms; null, cap)
function omplEtiquetesFiltre(noms = llistesEtiquetes().map((sel) => etiquetaDe(sel)?.nom ?? null)) {
	const sels = llistesEtiquetes(), usos = new Map(), grups = new Map();
	for (const t of totsElsCronos) usos.set(t.label, (usos.get(t.label) || 0) + 1);
	// (el nom, el de la variant més usada)
	for (const [nom, n] of [...usos].sort((a, b) => b[1] - a[1])) {
		const g = grups.get(clauDe(nom)) || { clau: clauDe(nom), nom: nom.trim(), variants: [], n: 0 };
		g.variants.push(nom); g.n += n;
		grups.set(g.clau, g);
	}
	for (const nom of noms) if (nom !== null && !grups.has(clauDe(nom))) grups.set(clauDe(nom), { clau: clauDe(nom), nom, variants: [nom], n: 0 });
	etiquetesFiltre = [...grups.values()].sort((a, b) => (a.clau === "") - (b.clau === "") || b.n - a.n || a.nom.localeCompare(b.nom, "ca"));
	sels.forEach((sel, i) => {
		sel.replaceChildren(el("option", { value: "" }, sel.name === "exclou" ? "cap" : "totes"),
			...etiquetesFiltre.map((e, j) => el("option", { value: String(j) }, e.nom || "sense etiqueta")));
		sel.value = noms[i] === null ? "" : String(etiquetesFiltre.findIndex((e) => e.clau === clauDe(noms[i])));
	});
}
// les que hi ha triades en un filtre ("etiqueta" o "exclou"), sense repetir-ne cap
const etiquetesDe = (filtre) => [...new Set(campsDe(filtre).map((c) => etiquetaDe(c.querySelector("select"))).filter(Boolean))];
// posa el filtre d'etiqueta (des de la taula de les estadístiques): un camp per etiqueta
function posaEtiquetes(claus) {
	const caixa = document.querySelector('#form-filtres .camps[data-filtre="etiqueta"]'), nomDe = (k) => etiquetesFiltre.find((e) => e.clau === k)?.nom ?? k;
	const noms = claus.length ? claus.map(nomDe) : [null], excloses = campsDe("exclou").map((c) => etiquetaDe(c.querySelector("select"))?.nom ?? null);
	while (caixa.children.length > noms.length) caixa.lastElementChild.remove();
	while (caixa.children.length < noms.length) nouCamp(caixa);
	omplEtiquetesFiltre([...noms, ...excloses]);
	botonsCamps();
}
// (els secrets no hi surten fins que es desbloquegen: vegeu esSecret)
function pintaFiltrePlats() {
	for (const s of document.querySelectorAll("#form-filtres select[name=plat], #filtre-plat")) {
		const ara = s.value;
		s.replaceChildren(el("option", { value: "" }, "tots"), ...MENJARS.filter((m) => !esSecret(m)).map((m) => el("option", { value: m.id }, m.nom)));
		s.value = ara;
	}
}
pintaFiltrePlats();
// mitjanit (hora local) d'un dia "aaaa-mm-dd", més `dies`
const migNit = (valor, dies = 0) => { const [a, m, d] = valor.split("-").map(Number); return new Date(a, m - 1, d + dies).getTime(); };
const diaInput = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
// els paràmetres dels filtres per a l'API (només els que tenen valor; els d'un mateix filtre, repetits)
function parametresFiltres() {
	const f = $("form-filtres"), p = new URLSearchParams();
	if (!connexio) return p;   // els filtres els fa el servidor
	const valor = (c, nom) => c.querySelector(`[name="${nom}"]`).value;
	for (const c of campsDe("data")) {
		const des = valor(c, "des"), fins = valor(c, "fins");
		// el dia de "fins a" hi és inclòs
		if (des || fins) p.append("periode", (des ? migNit(des) : "") + "~" + (fins ? migNit(fins, 1) : ""));
	}
	for (const k of ["etiqueta", "exclou"]) for (const e of etiquetesDe(k)) for (const v of e.variants) p.append(k, v);
	for (const c of campsDe("plat")) { const v = valor(c, "plat"); if (v) p.append("plat", v); }
	for (const c of campsDe("temps")) {
		const mes = valor(c, "mesDe"), menys = valor(c, "menysDe");
		if (mes !== "" || menys !== "") p.append("temps", mes + "~" + menys);
	}
	for (const c of campsDe("estrelles")) { const v = valor(c, "estrelles"); if (v) p.append("estrelles", v); }
	if (f.comentari.value) p.set("comentari", f.comentari.value);
	if (f.text.value.trim()) p.set("text", f.text.value.trim());
	return p;
}
// quants filtres hi ha (els camps d'un mateix filtre compten com un de sol)
function filtresActius() {
	const p = parametresFiltres();
	return ["periode", "etiqueta", "exclou", "plat", "temps", "estrelles", "comentari", "text"].filter((k) => p.has(k)).length;
}
// filtrar torna a començar per les 10 primeres
// (amb moltes etiquetes de nom molt llarg, l'adreça no hi cabria: nginx en deixa 8 KB)
const aplicaFiltres = () => {
	error();
	quants = PLATS_DE_PRIMER;
	pintaFiltresDesats();
	if (String(parametresFiltres()).length > 7000) return error("Massa etiquetes alhora. Treu-ne alguna.");
	carrega().catch((err) => error(err.message));
};
let esperaText;
$("form-filtres").addEventListener("change", () => { botonsCamps(); aplicaFiltres(); });
$("form-filtres").addEventListener("input", (e) => {
	botonsCamps();
	if (e.target.name !== "text") return;
	clearTimeout(esperaText);
	esperaText = setTimeout(aplicaFiltres, 350);
});
$("form-filtres").addEventListener("submit", (e) => e.preventDefault());
$("form-filtres").addEventListener("reset", () => setTimeout(() => { treuCampsDeMes(); aplicaFiltres(); }));
botonsCamps();
$("treu-filtres-dalt").onclick = () => $("form-filtres").reset();
// dreceres de període
for (const b of document.querySelectorAll("#form-filtres [data-periode]")) {
	b.onclick = () => { posaDrecera(b.dataset.periode); aplicaFiltres(); };
}
let dreceraTriada = null;   // (un dilluns, "avui" i "aquesta setmana" són el mateix dia: val la que s'ha triat)
function posaDrecera(nom) {
	// (el període de la drecera substitueix els que hi hagi)
	const inici = iniciPeriode(nom), caixa = campsDe("data")[0];
	while (caixa.nextElementSibling) caixa.nextElementSibling.remove();
	// "tot": sense límits de data
	caixa.querySelector('[name="des"]').value = inici ? diaInput(inici) : "";
	caixa.querySelector('[name="fins"]').value = inici ? diaInput(new Date()) : "";
	dreceraTriada = nom;
	botonsCamps();
}
function iniciPeriode(nom) {
	const avui = new Date();
	return { sempre: null, avui: avui, setmana: dilluns(avui), mes: new Date(avui.getFullYear(), avui.getMonth(), 1), any: new Date(avui.getFullYear(), 0, 1) }[nom];
}
// la drecera que correspon a les dates triades (amb diversos períodes, cap)
function dreceraActual() {
	const camps = campsDe("data");
	if (camps.length > 1) return null;
	const [des, fins] = ["des", "fins"].map((n) => camps[0].querySelector(`[name="${n}"]`).value), avui = diaInput(new Date());
	const valen = ["sempre", "avui", "setmana", "mes", "any"].filter((n) => { const inici = iniciPeriode(n); return inici ? des === diaInput(inici) && fins === avui : !des && !fins; });
	return valen.includes(dreceraTriada) ? dreceraTriada : valen[0] || null;
}
// surt marcada
function marcaDrecera() {
	const ara = dreceraActual();
	for (const b of document.querySelectorAll("#form-filtres [data-periode]")) {
		b.classList.toggle("actiu", b.dataset.periode === ara);
		b.setAttribute("aria-pressed", b.dataset.periode === ara);
	}
}

$("mostra-mes").onclick = () => { quants = (quants || PLATS_DE_PRIMER) + 10; carrega().catch((err) => error(err.message)); };
$("mostra-tots").onclick = () => { quants = 0; carrega().catch((err) => error(err.message)); };
