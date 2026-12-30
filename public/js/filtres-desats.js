// Els filtres desats: cadascú se'n desa amb un nom, i es posen, es canvien i s'esborren

// ---- a sobre de "filtres" hi ha els desats. Clicant-ne un es posa; tornant-hi, es treu ----
// Es desen al compte tal com es trien (filtres.ts): "aquesta setmana" sempre és la d'ara
let filtresDesats = [], filtreObert = null, modeFiltre = null;   // obert: l'id de l'últim que s'ha posat; mode: "nou", "edita" o null
async function carregaFiltres() { if (!esDemo()) { filtresDesats = await api("api/filters"); pintaFiltresDesats(); } }

// el que hi ha triat ara a la pàgina
function filtreAra() {
	const p = parametresFiltres(), d = {}, drecera = dreceraActual();
	const dates = campsDe("data").map((c) => c.querySelector('[name="des"]').value + "~" + c.querySelector('[name="fins"]').value).filter((v) => v !== "~");
	if (dates.length) d.data = drecera ? [drecera] : dates;
	// (de cada etiqueta, un sol nom: les majúscules no compten)
	for (const k of ["etiqueta", "exclou"]) if (p.has(k)) d[k] = etiquetesDe(k).map((e) => e.nom);
	for (const k of ["plat", "temps", "estrelles"]) if (p.has(k)) d[k] = [...new Set(p.getAll(k))];
	for (const k of ["comentari", "text"]) if (p.has(k)) d[k] = p.get(k);
	return d;
}
const clauFiltre = (d) => JSON.stringify(Object.keys(d).sort().map((k) => [k, !Array.isArray(d[k]) ? d[k] : k === "etiqueta" || k === "exclou" ? [...new Set(d[k].map(clauDe))].sort() : [...d[k]].sort()]));
function buidaFiltres() {
	treuCampsDeMes();
	for (const x of $("form-filtres").querySelectorAll("input, select")) x.value = "";
}
function posaFiltre(d) {
	buidaFiltres();
	const omple = (filtre, posa) => (d[filtre] || []).forEach((v, i) => {
		const caixa = document.querySelector(`#form-filtres .camps[data-filtre="${filtre}"]`);
		posa(i ? nouCamp(caixa) : caixa.firstElementChild, v);
	});
	const parella = (a, b) => (c, v) => { const [x, y] = v.split("~"); c.querySelector(`[name="${a}"]`).value = x; c.querySelector(`[name="${b}"]`).value = y; };
	if (d.data && !d.data[0].includes("~")) posaDrecera(d.data[0]); else omple("data", parella("des", "fins"));
	omple("temps", parella("mesDe", "menysDe"));
	for (const k of ["plat", "estrelles"]) omple(k, (c, v) => { c.querySelector("select").value = v; });
	for (const k of ["etiqueta", "exclou"]) omple(k, () => {});
	omplEtiquetesFiltre([...(d.etiqueta || [null]), ...(d.exclou || [null])]);
	$("form-filtres").comentari.value = d.comentari || "";
	$("form-filtres").text.value = d.text || "";
	botonsCamps();
}
// el desat que és igual que el que hi ha triat ara (si n'hi ha)
const filtreIgual = () => { const ara = clauFiltre(filtreAra()); return filtresDesats.find((f) => clauFiltre(f.dades) === ara); };

function pintaFiltresDesats() {
	const igual = filtreIgual(), actius = filtresActius();
	if (!filtresDesats.some((f) => f.id === filtreObert)) { filtreObert = null; if (modeFiltre === "edita") modeFiltre = null; }
	if (modeFiltre !== "edita") { if (igual) filtreObert = igual.id; else if (!actius) filtreObert = null; }
	if (modeFiltre === "nou" && (!actius || igual)) modeFiltre = null;
	const obert = filtresDesats.find((f) => f.id === filtreObert);
	// a dalt de les gràfiques, l'avís que només hi ha els plats filtrats
	$("avis-filtres").hidden = !actius;
	$("text-avis-filtres").textContent = "gràfiques amb " + (igual ? `el filtre "${igual.nom}"` : actius === 1 ? "1 filtre" : actius + " filtres");
	$("filtres-desats").hidden = !filtresDesats.length;
	$("filtres-desats").replaceChildren(...filtresDesats.map((f) => {
		const es = f === obert, b = el("button", { type: "button", className: "filtre-desat", ariaPressed: String(es) }, f.nom, ...(es && f !== igual ? [el("small", {}, " (canviat)")] : []));
		b.onclick = () => {
			const treu = f === igual && es;
			modeFiltre = null;
			filtreObert = treu ? null : f.id;
			if (treu) buidaFiltres(); else posaFiltre(f.dades);
			aplicaFiltres();
		};
		return el("li", {}, b, ...(es ? [icona(LLAPIS, "edita el filtre", () => { modeFiltre = "edita"; $("filtres").open = true; pintaFiltresDesats(); $("desa-filtre").scrollIntoView({ block: "nearest" }); })] : []));
	}));

	// la caixa per desar: a sota dels filtres o, si se n'edita un, a sobre (només es torna a fer si canvia, per no perdre el nom)
	const f = $("desa-filtre"), clau = JSON.stringify([modeFiltre, filtreObert, obert && obert.nom, !!igual, actius > 0]);
	f.hidden = esDemo() || (modeFiltre !== "edita" && (!actius || !!igual));
	if (f.dataset.clau === clau) return;
	f.dataset.clau = clau;
	const escrit = f.nom && f.nom.value, mode = (m) => () => { modeFiltre = m; pintaFiltresDesats(); if (m) f.nom.focus(); };
	const enllac = (text, fes) => { const b = el("button", { type: "button", className: "enllac" }, text); b.onclick = fes; return b; };
	if (modeFiltre === "edita") $("form-filtres").before(f); else $("form-filtres").after(f);
	f.classList.toggle("edita", modeFiltre === "edita");
	if (!modeFiltre) return f.replaceChildren(...(obert ? [enllac(`desa els canvis a "${obert.nom}"`, () => desaFiltre(obert.id, obert.nom)), " | ", enllac("desa'l com a nou", mode("nou"))] : [enllac("desa aquest filtre", mode("nou"))]));
	const edita = modeFiltre === "edita";
	f.replaceChildren(el("label", {}, "nom ", el("input", { name: "nom", maxLength: 40, required: true, autocomplete: "off", value: f.dataset.mode === modeFiltre && escrit ? escrit : edita ? obert.nom : "" })),
		el("span", { className: "botons-filtre" }, el("button", {}, "desa"), enllac("cancel·la", () => {
			modeFiltre = null;
			if (edita) { posaFiltre(obert.dades); aplicaFiltres(); } else pintaFiltresDesats();
		}), ...(edita ? [icona(BROSSA, "esborra el filtre", () => canviaDesats("api/filters/" + obert.id + "/delete", {}))] : [])),
		el("p", { className: "error-filtre", role: "alert" }));
	f.dataset.mode = modeFiltre;
}
async function canviaDesats(cami, dades) {
	try {
		filtresDesats = await api(cami, dades);
		modeFiltre = null;
		$("desa-filtre").dataset.mode = "";
		pintaFiltresDesats();
	} catch (err) { const p = $("desa-filtre").querySelector(".error-filtre"); if (p) p.textContent = err.message; else diuError(err); }
}
const desaFiltre = (id, nom) => canviaDesats("api/filters" + (id === null ? "" : "/" + id), { nom, dades: filtreAra() });
$("desa-filtre").addEventListener("submit", (e) => { e.preventDefault(); if (modeFiltre) desaFiltre(modeFiltre === "edita" ? filtreObert : null, $("desa-filtre").nom.value); });
