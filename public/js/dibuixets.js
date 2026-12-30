// Els dibuixets que s'envien els amics

// ---- dibuixets: els que t'envien els amics mentre escalfes ----
// surten a la principal, sense so ni notificació, i s'hi queden fins que es tanquen amb la creu
const DIBUIXETS = { "cor-verd": "un cor verd", "cor-vermell": "un cor vermell", flama: "una flama", "gat-actually": "un gat amb ulleres", "gat-bracos": "un gat amb els braços enlaire" };
const imgDibuixet = (id, alt) => el("img", { src: id + ".png", alt, width: 42, height: 42 });
const dibuixetsVistos = new Set(), dibuixetsOberts = new Set();
let dibuixetsPintats = "";
// "llegir més" només surt si el missatge no hi cap (també en girar el mòbil)
const midaDibuixets = new ResizeObserver((canvis) => { for (const { target: p } of canvis) if (p.clientWidth) p.nextElementSibling.hidden = !p.classList.contains("sencer") && p.scrollHeight <= p.clientHeight + 1; });
// quan s'ha enviat: "10:34", "ahir 10:34", "dj. 10:34" (els darrers dies) o "12/12/2026 10:34"
function horaDibuixet(ms) {
	const d = new Date(ms), ara = new Date(), dos = (n) => String(n).padStart(2, "0"), hora = dos(d.getHours()) + ":" + dos(d.getMinutes());
	const dies = Math.round((new Date(ara.getFullYear(), ara.getMonth(), ara.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
	if (dies <= 0) return hora;
	if (dies === 1) return "ahir " + hora;
	if (dies < 7) return ["dg.", "dl.", "dt.", "dc.", "dj.", "dv.", "ds."][d.getDay()] + " " + hora;
	return dos(d.getDate()) + "/" + dos(d.getMonth() + 1) + "/" + d.getFullYear() + " " + hora;
}
const tdHora = (d) => el("span", { className: "hora-dibuixet" }, horaDibuixet(d.sentAt) + " ");
// la línia d'un missatge; clicant-la, s'obre en gran. El missatge i el nom són sempre text: no s'hi interpreta res
function liniaDibuixet(d) {
	const p = el("p", { className: "curt-dibuixet", tabIndex: 0, role: "button", title: "mostra'l en gran" },
		tdHora(d), ...quiEnvia(d), " t'envia ", imgDibuixet(d.icon, DIBUIXETS[d.icon]), ...(d.message ? [": ", el("bdi", {}, d.message)] : []));
	// (seleccionar el text no l'obre)
	p.onclick = () => { if (getSelection().isCollapsed) mostraDibuixetGran(d); };
	p.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); mostraDibuixetGran(d); } };
	return p;
}

// ---- l'historial: tots els rebuts, també els tancats, fins que s'esborren amb la paperera ----
let nHistorial = 0;
async function carregaHistorial() {
	const r = await api("api/friends/drawings?offset=" + nHistorial);
	nHistorial += r.drawings.length;
	$("llista-historial").append(...r.drawings.filter((d) => DIBUIXETS[d.icon]).map(filaHistorial));
	$("fila-mes-historial").hidden = !r.more;
	buitHistorial();
}
function buitHistorial(text = "encara no t'han enviat cap missatge.") {
	$("historial-buit").hidden = $("llista-historial").childElementCount > 0;
	$("historial-buit").textContent = text;
}
function filaHistorial(d) {
	const accions = el("span"), fila = el("div", { className: "dibuixet" }, el("div", { className: "cos-dibuixet" }, liniaDibuixet(d)), accions);
	const paperera = () => accions.replaceChildren(icona(BROSSA, "esborra'l per sempre", () => {
		accions.replaceChildren(icona(SI, "sí, esborra'l per sempre", async () => {
			try {
				await api("api/friends/drawings/" + d.id + "/delete", {});
				fila.remove();
				nHistorial--;
				dibuixetsVistos.add(d.id);
				pintaDibuixets();
				buitHistorial();
			} catch (err) { $("historial").close(); error(err.message); }
		}), icona(NO, "no", paperera));
	}));
	paperera();
	return fila;
}
$("obre-historial").onclick = async () => {
	error();
	nHistorial = 0;
	$("llista-historial").replaceChildren();
	try { await carregaHistorial(); $("historial").showModal(); } catch (err) { error(err.message); }
};
$("mes-historial").onclick = () => carregaHistorial().catch((err) => { $("historial").close(); error(err.message); });
$("tanca-historial").innerHTML = NO;
$("tanca-historial").onclick = () => $("historial").close();
$("historial").onclick = (e) => { if (e.target === $("historial")) $("historial").close(); };
$("historial").onclose = () => obreDibuixetsNous();
const dibuixetsRebuts = () => ((amics && amics.drawings) || []).filter((d) => DIBUIXETS[d.icon] && !dibuixetsVistos.has(d.id));
// en gran, amb el missatge a sota. Tancar-lo no l'esborra
// "la Maia", amb el nom en negreta
function quiEnvia(d) {
	const tot = Noms.amb(d.name, d.gender);
	return [tot.slice(0, tot.length - d.name.length), el("strong", {}, el("bdi", {}, d.name))];
}
function mostraDibuixetGran(d) {
	const g = $("dibuixet-gran"), img = g.querySelector("img");
	$("qui-dibuixet").replaceChildren(tdHora(d), ...quiEnvia(d), " t'envia" + (d.message ? ":" : ""));
	img.src = d.icon + ".png";
	img.alt = DIBUIXETS[d.icon];
	$("missatge-gran").textContent = d.message;
	$("missatge-gran").hidden = !d.message;
	g.showModal();
	$("missatge-gran").scrollTop = 0;
}
$("dibuixet-gran").onclick = (e) => { if (e.target === $("dibuixet-gran")) $("dibuixet-gran").close(); };
$("dibuixet-gran").onclose = () => obreDibuixetsNous();
// si s'ha triat a la configuració, els que arriben s'obren sols, un cop a cada dispositiu i d'un en un, del més
// antic al més nou. Si hi ha un altre pop-up o s'està escrivint, esperen (es torna a mirar cada 20 segons)
function obreDibuixetsNous() {
	if (!amics || !soc || esDemo() || !connexio) return;
	const clau = "dibuixet-mostrat-" + soc.id, fins = Number(localStorage.getItem(clau)) || 0;
	// (l'app d'Android també obre la pàgina un moment sense ensenyar-la: llavors no fa cap amplada)
	if (document.visibilityState !== "visible" || !innerWidth) return;
	const nous = dibuixetsRebuts().filter((d) => d.id > fins).sort((a, b) => a.id - b.id);
	if (!nous.length) return;
	// (amb l'altra opció, els que ja es veuen a la pàgina no s'obriran si després es canvia)
	if (!amics.drawingPopup) return localStorage.setItem(clau, nous.at(-1).id);
	if (document.querySelector("dialog[open]") || document.activeElement?.matches("input:not([type=checkbox], [type=radio]), textarea")) return;
	localStorage.setItem(clau, nous[0].id);
	mostraDibuixetGran(nous[0]);
}
function pintaDibuixets() {
	const nous = dibuixetsRebuts();
	// (es demanen sovint: si són els mateixos, no es toca res del que s'està llegint)
	// (l'endemà, l'hora s'escriu diferent)
	const clau = JSON.stringify([nous, clauDia(new Date())]);
	if (clau === dibuixetsPintats) return;
	dibuixetsPintats = clau;
	midaDibuixets.disconnect();
	$("dibuixets").hidden = !nous.length;
	$("dibuixets").replaceChildren(...nous.map((d) => {
		const p = liniaDibuixet(d);
		const mes = el("button", { type: "button", className: "enllac mes-dibuixet", hidden: true });
		const pinta = () => {
			const obert = dibuixetsOberts.has(d.id);
			p.className = obert ? "sencer" : "curt-dibuixet";
			p.scrollTop = 0;
			mes.textContent = obert ? "llegir menys" : "llegir més";
			mes.ariaExpanded = String(obert);
		};
		pinta();
		mes.onclick = () => { if (!dibuixetsOberts.delete(d.id)) dibuixetsOberts.add(d.id); pinta(); };
		const tanca = icona(NO, "tanca", async () => {
			dibuixetsVistos.add(d.id);
			pintaDibuixets();
			try { await api("api/friends/drawings/" + d.id + "/seen", {}); }
			catch (err) { if (err instanceof SenseXarxa) { dibuixetsVistos.delete(d.id); pintaDibuixets(); error(err.message); } }
		});
		const fila = el("div", { className: "dibuixet" }, el("div", { className: "cos-dibuixet" }, p, mes), tanca);
		midaDibuixets.observe(p);
		return fila;
	}));
}

// ---- enviar-ne un: des de "ara mateix", a qui escalfa; un per hora a cada amic ----
const AVIO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M21 3 3 10.5l7 3.5 3.5 7zM21 3 10 14"/></svg>';
let dibuixetPer = null, tancaDibuixet = null;
function botoAvio(f) {
	const b = icona(AVIO, "envia un dibuixet " + Noms.a(nomDe(f), f.gender), () => obreDibuixet(f));
	b.classList.add("avio");
	b.classList.toggle("espera", f.drawingWait > 0);
	return b;
}
function mostraDialegDibuixet(avis, enviat) {
	const d = $("envia-dibuixet");
	clearTimeout(tancaDibuixet);
	$("form-dibuixet").hidden = !!avis;
	$("avis-dibuixet").textContent = avis || "";
	d.classList.toggle("enviat", !!enviat);
	if (!d.open) d.showModal();
	if (enviat) tancaDibuixet = setTimeout(() => d.close(), 2500);
}
function obreDibuixet(f) {
	if (f.drawingWait > 0) return mostraDialegDibuixet("només es pot enviar un dibuixet per hora");
	dibuixetPer = f.id;
	$("form-dibuixet").reset();
	$("form-dibuixet").querySelector("button").disabled = true;
	$("error-dibuixet").textContent = "";
	mostraDialegDibuixet();
}
$("tria-dibuixet").append(...Object.entries(DIBUIXETS).map(([id, nom]) => el("label", { title: nom }, el("input", { type: "radio", name: "dibuix", value: id }), imgDibuixet(id, nom))));
$("tria-dibuixet").onchange = () => { $("form-dibuixet").querySelector("button").disabled = false; };
// tocar fora el tanca; els avisos, també tocant-los
$("envia-dibuixet").onclick = (e) => { if (e.target === $("envia-dibuixet") || $("form-dibuixet").hidden) $("envia-dibuixet").close(); };
$("envia-dibuixet").onclose = () => clearTimeout(tancaDibuixet);
$("form-dibuixet").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target, b = f.querySelector("button"), per = dibuixetPer;
	$("error-dibuixet").textContent = "";
	b.disabled = true;
	try {
		await api("api/friends/" + encodeURIComponent(per) + "/drawing", { icon: f.dibuix.value, message: f.missatge.value });
		mostraDialegDibuixet("dibuixet enviat correctament!", true);
		carregaAmics().catch(() => {});
	} catch (err) { $("error-dibuixet").textContent = err.message; b.disabled = false; }
};
