// El que es fa en obrir l'app. Va l'últim: necessita tots els altres

// la creu dels pop-ups que no tenen capçalera (si falta el nom d'usuari, el de benvinguda no en té). Al final del pop-up,
// perquè en obrir-lo no s'emporti el focus
for (const id of ["gat-popup", "segur-repren", "tria-mode", "dibuixet-gran", "rangs", "envia-dibuixet", "info-grafica", "comentari", "benvinguda", "solapat", "segur-esborra", "plat-rebost", "tria-plat", "tria-nevera", "claus-api"]) {
	const b = el("button", { type: "button", className: "tanca-popup", title: "tanca", ariaLabel: "tanca", innerHTML: NO });
	b.onclick = () => $(id).close();
	$(id).append(b);
}

triaMenjar(menjar);
// les caixetes cap a les subpàgines, a baix de la principal
$("apartats").replaceChildren(...APARTATS.map((a) => {
	const caixa = el("a", { className: "caixa", id: "cap-a-" + a.ruta, href: a.ruta, innerHTML: a.icona }, el("span", {}, a.nom));
	// a la d'amics, quants n'hi ha escalfant ara i les sol·licituds rebudes
	if (a.ruta === "amics") caixa.append(el("span", { id: "viu-amics", hidden: true }, el("span", { className: "en-directe", ariaHidden: "true" }), el("span", { id: "n-vius" })));
	if (a.ruta === "amics") caixa.append(el("span", { className: "sense" }, "(cal connexió", el("span", {}, " a internet"), ")"));
	caixa.append(el("span", { className: "fletxa" }, ...(a.ruta === "amics" ? [el("span", { id: "insignia-amics" })] : []), "›"));
	return caixa;
}));
aplicaPantalla();
// el tema recordat en aquest dispositiu (al final: fa servir variables de les gràfiques)
// (sempre: també posa els colors de les gràfiques del mode clar o fosc)
{ let t = null; try { t = JSON.parse(localStorage.getItem("tema")); } catch {} aplicaTema(t ? t.tema : VERMELL, !!(t && t.mantenir), t && t.temaFosc); }
if (APP && APP < APP_MINIMA) { $("avis-app").hidden = false; }
// (quan ja se sap qui és i què escalfa; l'app hi pot tenir botons premuts pendents)
const carregada = pintaCopia().catch(() => {}).then(inicia).catch(diuError);
carregada.then(() => { if (soc && !connexio && apartat === "amics") obrePagina(); });
// permet instal·lar-la com a app (PWA)
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
