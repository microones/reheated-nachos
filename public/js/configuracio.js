// La configuració i el compte

// ---- configuració ----
// la teva foto, petita, al peu de la pàgina
function mostraFotoMeva(versio) {
	$("foto-meva").replaceChildren(...(versio ? [foto(soc.id, versio, 22)] : []));
}

// la foto a la configuració: el quadret (buit si no n'hi ha) i els botons
// ---- configuració: cada opció es desa sola; el perfil (nom, usuari, correu i foto), amb "desa el perfil" ----
const COMPARTITS = [["comparteix-estad", "shareStats"], ["comparteix-etiquetes", "shareLabels"], ["comparteix-viu", "shareLive"], ["es-pot-trobar", "findable"]];
let desat = null;          // el perfil tal com és al servidor
let fotoNova;              // undefined = sense canvis; null = treure-la; { blob, url } = la que s'ha triat

const estatConfig = () => ({
	nom: $("nom-config").value.trim(),
	usuari: $("usuari-config").value.trim().toLowerCase().replace(/^@/, ""),
	correu: $("correu-config").value.trim().toLowerCase(),
});
const temaTriat = () => $("color-tema").value.toLowerCase();
// en moure el selector es veu de seguida; es desa quan es tanca
function canviTema() {
	const t = temaTriat();
	$("codi-tema").textContent = t;
	// "mantenir icona original" i "torna al vermell" només tenen sentit si el color no és el vermell
	$("fila-mantenir").hidden = $("tema-original").hidden = t === VERMELL;
	aplicaTema(t, t !== VERMELL && $("mantenir-icona").checked);
}
$("color-tema").oninput = canviTema;
const desaTema = (fila) => desaOpcio(fila, { theme: temaTriat(), keepIcon: temaTriat() !== VERMELL && $("mantenir-icona").checked });
$("color-tema").onchange = () => { canviTema(); desaTema($("fila-tema")); };
$("tema-original").onclick = () => { $("color-tema").value = VERMELL; canviTema(); desaTema($("fila-tema")); };
$("mantenir-icona").onchange = () => { canviTema(); desaTema($("fila-mantenir")); };

// "desat" (o l'error) a la línia de l'opció
function diuDesat(fila, falla) {
	fila.querySelector(".desat")?.remove();
	const s = el("span", { className: "desat" + (falla ? " falla" : "") }, falla || "✓ desat");
	const control = fila.querySelector('input[role="switch"], .segments, .tria-color');
	if (falla) fila.append(s); else control.before(s);
	$("diu-desat").textContent = "";
	setTimeout(() => { $("diu-desat").textContent = falla || "desat"; }, 50);
	setTimeout(() => s.remove(), falla ? 8000 : 2500);
}
// desa una opció al compte. D'una en una i en ordre, encara que se'n toquin unes quantes de pressa; si no es pot, es
// torna a posar com era
let opcionsPendents = 0, cuaOpcions = Promise.resolve();
function desaOpcio(fila, camps) {
	opcionsPendents++;
	return cuaOpcions = cuaOpcions.then(async () => {
		let c = null, falla = "";
		try { c = await api("api/account/settings", camps); }
		catch (err) { falla = "no s'ha desat: " + err.message; }
		opcionsPendents--;
		if (c) {
			if (amics) amics.drawingPopup = c.drawingPopup;
			recordaTema(c.theme, c.keepIcon);
			recordaGrafiques(c.hiddenCharts);
			opcionsDesades = c;
			await ForaLinia.desa("api/account/settings", { de: soc.id, dades: c });
		} else if (!opcionsPendents && opcionsDesades) posaOpcions(opcionsDesades);
		diuDesat(fila, falla);
	}).catch(() => {});
}
const hiHaCanvis = () => !!desat && (fotoNova !== undefined || JSON.stringify(estatConfig()) !== JSON.stringify(desat.estat));
function marcaCanvis() { $("barra-desa").hidden = !hiHaCanvis(); }
addEventListener("beforeunload", (e) => { if (apartat === "configuracio" && hiHaCanvis()) e.preventDefault(); });

// la foto (la desada o la que s'ha triat i encara no s'ha desat), amb les accions a sota del nom
function pintaFotoConfig() {
	const versio = desat && desat.avatar;
	const url = fotoNova ? fotoNova.url : fotoNova === null ? null : versio ? "api/avatar/" + encodeURIComponent(soc.id) + "?v=" + versio : null;
	const quadret = url
		? el("img", { className: "foto", src: url, alt: "la teva foto", width: 96, height: 96 })
		: el("span", { className: "foto buida", style: "width:96px;height:96px", innerHTML: '<svg viewBox="0 0 24 24" fill="none" stroke="#bbb" stroke-width="1.4" aria-hidden="true"><circle cx="12" cy="9" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>' });
	quadret.onclick = () => $("tria-foto").click();
	$("foto-config").replaceChildren(quadret);
	$("accions-foto").replaceChildren(
		boto(url ? "canvia la foto" : "tria una foto", () => $("tria-foto").click()),
		...(url ? [" | ", boto("treu-la", () => { if (fotoNova) URL.revokeObjectURL(fotoNova.url); fotoNova = versio ? null : undefined; pintaFotoConfig(); marcaCanvis(); })] : []));
}

// retalla el centre de la imatge en quadrat i la redueix a 256x256; es puja en desar
$("tria-foto").onchange = async () => {
	const fitxer = $("tria-foto").files[0];
	$("tria-foto").value = "";
	if (!fitxer) return;
	error();
	try {
		const bmp = await createImageBitmap(fitxer);
		const c = Math.min(bmp.width, bmp.height);
		const canvas = el("canvas", { width: 256, height: 256 });
		const ctx = canvas.getContext("2d");
		ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 256, 256);
		ctx.drawImage(bmp, (bmp.width - c) / 2, (bmp.height - c) / 2, c, c, 0, 0, 256, 256);
		let blob = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.85));
		if (!blob || blob.type !== "image/webp") blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.85));
		if (fotoNova) URL.revokeObjectURL(fotoNova.url);
		fotoNova = { blob, url: URL.createObjectURL(blob) };
		pintaFotoConfig();
		marcaCanvis();
	} catch (err) { error("No s'ha pogut llegir aquesta imatge."); }
};

const INFO = svg('<circle cx="8" cy="8" r="6.4"/><path d="M8 7.2v4M8 4.6v.6"/>');
$("tria-grafiques").replaceChildren(...GRAFIQUES.map(([id, nom, dibuix]) => {
	const b = el("input", { type: "checkbox", id: "grafica-" + id });
	b.setAttribute("role", "switch");
	b.dataset.grafica = id;
	const text = el("label", { className: "text-op", htmlFor: b.id }, nom);
	const fila = el("div", { className: "op", innerHTML: '<svg class="icona-op" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">' + dibuix + "</svg>" });
	const info = icona(INFO, "com és: " + nom, () => mostraGrafica(id));
	info.classList.add("info");
	fila.append(text, info, b);
	b.onchange = () => desaOpcio(fila, { hiddenCharts: [...document.querySelectorAll("#tria-grafiques input")].filter((x) => !x.checked).map((x) => x.dataset.grafica) });
	return fila;
}));
// com és cada gràfica: un exemple inventat, amb els colors del tema d'ara, i què diu
const EXEMPLES = {
	temps: ["cada barra és un dia (o una hora, o un mes) i fa el temps que has escalfat, repartit per etiquetes. la ratlleta marca fins on vas arribar el període anterior.", (T) => {
		const d = [[30, 14, 0], [18, 0, 12], [42, 16, 8], [0, 0, 0], [24, 22, 0], [12, 0, 0], [20, 10, 14]], abans = [30, 40, 38, 16, 34, 0, 26];
		return ["dl", "dt", "dc", "dj", "dv", "ds", "dg"].map((n, i) => {
			const x = 14 + i * 34; let y = 90;
			return d[i].map((h, k) => h ? `<rect x="${x}" y="${y -= h}" width="22" height="${h}" fill="${T[k]}"/>` : "").join("") + (abans[i] ? `<path d="M${x - 3} ${90 - abans[i]}h28" stroke="${COLOR_ANTERIOR}" stroke-width="2"/>` : "") + `<text x="${x + 11}" y="104" text-anchor="middle">${n}</text>`;
		}).join("") + `<path d="M8 90.5h238" stroke="${COLOR_GRAELLA}"/>`;
	}],
	plats: ["quin plat has escalfat més estona: natxos, tomàquet, crispetes o els de temporada.", (T) => formatgetExemple(T, [["natxos", 0.5], ["tomàquet", 0.3], ["crispetes", 0.2]])],
	etiquetes: ["en què se te'n va el temps: una porció per etiqueta.", (T) => formatgetExemple(T, [["estudiar", 0.45], ["llegir", 0.35], ["projecte", 0.2]])],
	calendari: ["un quadret per dia de l'any: com més intens, més estona has escalfat aquell dia. així es veu si hi ets constant.", () => {
		let r = "";
		for (let s = 0; s < 19; s++) for (let d = 0; d < 7; d++) { const n = (s * 37 + d * 61 + s * d * 13) % 11; r += `<rect x="${6 + s * 13}" y="${8 + d * 13}" width="11" height="11" fill="${CALOR[n < 5 ? 0 : 1 + n % 4]}"/>`; }
		return r;
	}],
};
function formatgetExemple(T, parts) {
	let a = -Math.PI / 2, r = "";
	const p = (x) => (58 + 46 * Math.cos(x)).toFixed(1) + " " + (55 + 46 * Math.sin(x)).toFixed(1);
	parts.forEach(([nom, f], i) => {
		const b = a + f * 2 * Math.PI;
		r += `<path d="M58 55L${p(a)}A46 46 0 ${f > 0.5 ? 1 : 0} 1 ${p(b)}z" fill="${T[i]}" stroke="${COLOR_FONS}" stroke-width="1.5"/><rect x="128" y="${30 + i * 20}" width="10" height="10" fill="${T[i]}"/><text x="145" y="${39 + i * 20}">${nom}, ${Math.round(f * 100)} %</text>`;
		a = b;
	});
	return r;
}
function mostraGrafica(id) {
	const [text, dibuixa] = EXEMPLES[id];
	$("titol-info").textContent = GRAFIQUES.find((g) => g[0] === id)[1];
	$("text-info").textContent = text;
	$("mostra-grafica").innerHTML = '<svg viewBox="0 0 254 110">' + dibuixa([COLOR_ACTUAL, barreja(COLOR_ACTUAL, COLOR_FONS, 0.45), barreja(COLOR_ACTUAL, COLOR_FONS, 0.75)]) + "</svg>";
	$("info-grafica").showModal();
}
$("info-grafica").onclick = (e) => { if (e.target === $("info-grafica")) $("info-grafica").close(); };

$("nom-config").oninput = marcaCanvis;
$("usuari-config").addEventListener("input", marcaCanvis);
$("correu-config").oninput = marcaCanvis;
for (const [id, camp] of COMPARTITS) $(id).onchange = () => desaOpcio($(id).closest(".op"), { [camp]: $(id).checked });
$("dibuixets-linia").onchange = $("dibuixets-popup").onchange = () => desaOpcio($("fila-dibuixets"), { drawingPopup: $("dibuixets-popup").checked });
// les d'aquest dispositiu
$("pantalla-encesa").onchange = () => {
	if ($("pantalla-encesa").checked) localStorage.setItem("pantalla-encesa", "1"); else localStorage.removeItem("pantalla-encesa");
	aplicaPantalla();
	diuDesat($("pantalla-encesa").closest(".op"));
};
// en encendre'l, se sent el ding (i la icona canvia de seguida)
$("so").onchange = () => {
	const si = $("so").checked;
	$("icona-so").innerHTML = si ? SO_ENCES : SO_APAGAT;
	if (si) { localStorage.removeItem("so"); SONS.ding.currentTime = 0; SONS.ding.play().catch(() => {}); } else localStorage.setItem("so", "0");
	if (APP) enviaGuio();
	diuDesat($("so").closest(".op"));
};
// les notificacions: cal el permís del navegador (o del mòbil)
$("notificacions").onchange = async () => {
	const si = $("notificacions").checked, fila = $("notificacions").closest(".op");
	let falla = "";
	if (APP) {
		if (si) localStorage.removeItem("notificacions"); else localStorage.setItem("notificacions", "0");
		if (si && !permisosApp.notificacions) { enviaApp({ tipus: "demana", que: "notificacions" }); falla = "cal permetre les notificacions al mòbil."; }
	} else if (!si) localStorage.removeItem("notificacions");
	else {
		const permis = await Notification.requestPermission();
		if (permis === "granted") localStorage.setItem("notificacions", "1");
		else falla = permis === "denied" ? "el navegador té les notificacions bloquejades per a aquesta web. les pots permetre a la configuració del navegador." : "cal permetre les notificacions.";
	}
	$("notificacions").checked = notificacionsActives();
	diuDesat(fila, falla);
	pintaAjustosApp();
	// sense esperar: el service worker pot trigar a estar a punt
	enviaNotificacio(false).catch(() => {});
};

$("desa-config").onclick = async () => {
	const diu = (text, falla) => { $("estat-perfil").textContent = text; $("estat-perfil").classList.toggle("falla", !!falla); };
	diu("");
	const ara = estatConfig();
	if (!ara.nom) return diu("cal un nom.", true);
	const correuNou = ara.correu !== desat.estat.correu ? ara.correu : null;
	if (correuNou !== null && !$("correu-config").checkValidity()) return diu("el correu no és vàlid.", true);
	const botoDesa = $("desa-config");
	botoDesa.disabled = true;
	try {
		const c = await api("api/account/settings", { name: ara.nom, ...(ara.usuari !== desat.estat.usuari ? { username: ara.usuari } : {}) });
		// la foto
		if (fotoNova === null) {
			const r = await fetch("api/account/avatar", { method: "DELETE", credentials: "same-origin" });
			if (!r.ok) throw new Error((await r.json()).error);
			c.avatar = null;
		} else if (fotoNova) {
			const r = await fetch("api/account/avatar", { method: "POST", credentials: "same-origin", headers: { "content-type": fotoNova.blob.type }, body: fotoNova.blob });
			const d = await r.json();
			if (!r.ok) throw new Error(d.error);
			URL.revokeObjectURL(fotoNova.url);
			c.avatar = d.avatar;
		}
		fotoNova = undefined;
		mostraFotoMeva(c.avatar);
		// el correu nou: l'enllaç hi va, i no canvia fins que s'hi clica (fins llavors, es queda el d'ara)
		if (correuNou) await api("api/auth/change-email", { newEmail: correuNou, callbackURL: location.pathname + "?correu=canviat" });
		posaPerfil(c);
		await ForaLinia.desa("api/account/settings", { de: soc.id, dades: c });
		diu(correuNou ? "✓ desat. t'hem enviat un enllaç a " + correuNou + " per confirmar-lo; fins llavors, el correu és el d'ara." : "✓ desat");
		if (!correuNou) setTimeout(() => { if ($("estat-perfil").textContent === "✓ desat") diu(""); }, 4000);
	} catch (err) { diu(err.message, true); }
	finally { botoDesa.disabled = false; marcaCanvis(); }
};

// el que hi ha al servidor passa a ser el que es mostra
function posaPerfil(c) {
	$("nom-config").value = c.name;
	$("usuari-config").value = c.username || "";
	$("correu-config").value = c.email;
	desat = { avatar: c.avatar, estat: estatConfig() };
	pintaFotoConfig();
	marcaCanvis();
}
let opcionsDesades = null;
function posaOpcions(c) {
	opcionsDesades = c;
	for (const [id, camp] of COMPARTITS) $(id).checked = c[camp];
	$("color-tema").value = c.theme;
	$("codi-tema").textContent = c.theme;
	$("mantenir-icona").checked = c.keepIcon;
	$("fila-mantenir").hidden = $("tema-original").hidden = c.theme === VERMELL;
	if (c.theme !== temaActual.tema || c.keepIcon !== temaActual.mantenir) aplicaTema(c.theme, c.keepIcon);
	$("notificacions").checked = notificacionsActives();
	pintaAjustosApp();
	$("so").checked = soActiu();
	$("pantalla-encesa").checked = pantallaEncesa();
	$(c.drawingPopup ? "dibuixets-popup" : "dibuixets-linia").checked = true;
	$("icona-so").innerHTML = soActiu() ? SO_ENCES : SO_APAGAT;
	for (const b of document.querySelectorAll("#tria-grafiques input")) b.checked = !c.hiddenCharts.includes(b.dataset.grafica);
	recordaRangs(c.heatRanges);
	recordaGrafiques(c.hiddenCharts);
}
// (sense trepitjar el que s'està escrivint ni el que s'està desant)
function posaDesat(c) {
	if (!hiHaCanvis()) posaPerfil(c);
	if (!opcionsPendents && document.activeElement !== $("color-tema")) posaOpcions(c);
}

async function carregaConfiguracio() {
	$("notificacions").disabled = !potNotificar();
	$("sense-notificacions").hidden = potNotificar();
	// des de "més estadístiques": es va a l'apartat i, el primer cop, el gat explica on s'afegeixen
	const aGrafiques = location.hash === "#grafiques";
	if (aGrafiques) diuElGat("tutorial-grafiques", "aquí pots triar quines estadístiques vols veure. també hi ha altres opcions de configuració, fes-hi un cop d'ull ^^");
	if (location.hash) history.replaceState(null, "", location.pathname);
	const alGat = () => { if (aGrafiques) $("titol-grafiques").scrollIntoView({ block: "center" }); };
	// de seguida, el que ja se sap; el que diu el servidor no trepitja res que s'hagi començat a canviar
	if (!desat) { const c = await ForaLinia.llegeix("api/account/settings"); if (c && c.de === soc.id && !desat) posaDesat(c.dades); }
	alGat();
	const abans = JSON.stringify(desat), c = await api("api/account/settings");
	posaDesat(c);
	if (JSON.stringify(desat) !== abans) alGat();
}

// eliminar el compte: cal tornar a escriure la contrasenya
$("elimina-compte").onclick = () => { $("form-elimina").hidden = false; $("elimina-compte").hidden = true; $("form-elimina").contrasenya.focus(); };
$("cancela-elimina").onclick = () => { $("form-elimina").reset(); $("form-elimina").hidden = true; $("elimina-compte").hidden = false; };
$("form-elimina").onsubmit = async (e) => {
	e.preventDefault();
	error();
	try {
		await api("api/account/delete", { password: e.target.contrasenya.value });
		desat = null;
		await ForaLinia.treu((await ForaLinia.accions(soc.id)).map((a) => a.n));
		await ForaLinia.oblidaCopies();
		enviaApp({ tipus: "guio", fases: [] });
		location.href = "./";
	} catch (err) { error(err.message); }
};

$("form-canvia").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target;
	error();
	if (f.nova.value !== f.repeteix.value) return error("Les dues contrasenyes noves no coincideixen.");
	try { await api("api/account/password", { currentPassword: f.actual.value, newPassword: f.nova.value }); f.reset(); avis("contrasenya canviada."); }
	catch (err) { error(err.message); }
};
