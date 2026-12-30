// La pàgina principal i les subpàgines: quina es veu i com s'hi va

// ---- pàgines: la principal i les subpàgines ----
// cadascuna és a /app/<ruta> (el servidor serveix aquesta mateixa pàgina): un <section id="vista-<ruta>">
// i la ruta a SECTIONS de server.ts. Les d'APARTATS tenen una caixeta a la principal
const APARTATS = [
	{ ruta: "estadistiques", nom: "estadístiques", demo: true, icona: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3 21h18M6 21v-7M11 21V8M16 21v-10M21 21V4"/></svg>' },
	{ ruta: "rebost", nom: "el rebost", demo: true, icona: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3.5 3.5h17v17h-17zM3.5 12h17"/><path d="M7 12V8.5h3V12M14 12V7h3v5M7 20.5V17h3v3.5M14 20.5v-5h3v5"/></svg>' },
	{ ruta: "amics", nom: "amics", icona: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5"/><circle cx="17" cy="9" r="2.8"/><path d="M16 13.6c3.2-.4 5.5 2.4 5.5 5.4"/></svg>' },
	{ ruta: "configuracio", nom: "configuració", icona: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>' },
];
const PAGINES = [...APARTATS.map((a) => a.ruta), "canvia-contrasenya", "admin"];
// quin apartat diu l'adreça ("" = la principal). /app/amics és la llista; amb ?amic=<id>, el perfil d'un amic
let apartat, amicObert;
function llegeixAdreca() {
	apartat = location.pathname.replace(/\/$/, "").split("/").pop();
	if (!PAGINES.includes(apartat)) apartat = "";
	amicObert = apartat === "amics" ? new URLSearchParams(location.search).get("amic") : null;
	$("pagina-amics").hidden = !!amicObert;
	$("perfil-amic").hidden = !amicObert;
	$("perfil-amic").classList.remove("nomes-rebost");
}
// quan eren desplegables de la principal, s'hi arribava amb #amics i #estadistiques
if (["#amics", "#estadistiques"].includes(location.hash)) history.replaceState(null, "", location.hash.slice(1));
llegeixAdreca();

// Anar d'una pàgina a l'altra no torna a carregar res: es mostra de seguida amb el que ja se sap, i mentrestant es
// demana si hi ha res de nou. (Si fa més d'una hora que és oberta, es carrega sencera, per tenir la versió nova.)
const VELLA_MS = 3600_000;
function ves(adreca, substitueix) {
	history[substitueix ? "replaceState" : "pushState"](null, "", adreca);
	obrePagina();
	const plats = apartat === "estadistiques" && location.hash === "#plats";
	if (plats) $("tots-els-plats").scrollIntoView(); else if (location.hash !== "#grafiques") scrollTo(0, 0);
}
function obrePagina() {
	llegeixAdreca();
	// sense connexió, als amics no s'hi pot entrar de cap manera (l'adreça, enrere...): es va a la principal
	if (!connexio && apartat === "amics") { history.replaceState(null, "", aqui()); llegeixAdreca(); }
	error();
	if ($("preferits").open) $("preferits").close();
	if ($("envia-dibuixet").open) $("envia-dibuixet").close();
	if ($("gat-popup").open) $("gat-popup").close();
	if ($("segur-repren").open) $("segur-repren").close();
	if ($("tria-mode").open) $("tria-mode").close();
	if ($("rangs").open) $("rangs").close();
	if ($("dibuixet-gran").open) $("dibuixet-gran").close();
	if ($("historial").open) $("historial").close();
	if ($("plat-rebost").open) $("plat-rebost").close();
	for (const d of ["tria-plat", "tria-nevera"]) if ($(d).open) $(d).close();
	if ($("claus-api").open) $("claus-api").close();
	// les gràfiques tornen del perfil d'un amic
	if (mirant) { mirant = null; triadesAmic.clear(); despl = 0; vistaTriada = false; $("lloc-estad").append($("bloc-estad")); }
	obert = confirmantDeixar = editantNickname = null;
	$("lloc-estad-amic").hidden = true;
	mostraVista(apartat || "app");
	mostraEstat();
	if (apartat === "estadistiques") mostraEstadistiques();
	if (apartat === "rebost") pintaMeuRebost();
	if (amicObert && amics) buidaPerfil();
	pintaAmics();
	carrega(true).catch(diuError);
	if (!esDemo() && !amicObert) carregaAmics().catch(diuError);
	if (apartat === "configuracio") carregaConfiguracio().catch(diuError);
}
document.addEventListener("click", (e) => {
	const a = e.target.closest("a[href]");
	if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.hasAttribute("download")) return;
	const u = new URL(a.href), ruta = u.pathname.startsWith(aqui()) ? u.pathname.slice(aqui().length) : null;
	if (u.origin !== location.origin || (ruta !== "" && !PAGINES.includes(ruta)) || ruta === "admin" || apartat === "admin") return;
	// (amb canvis de la configuració sense desar, el navegador ho pregunta)
	if (!soc || soc.mustChangePassword || performance.now() > VELLA_MS || webNova || (apartat === "configuracio" && hiHaCanvis())) return;
	e.preventDefault();
	ves(u.href);
});
// enrere i endavant
addEventListener("popstate", () => {
	if (!soc || soc.mustChangePassword) return;
	const abans = apartat, amicAbans = amicObert;
	llegeixAdreca();
	if (abans === apartat && amicAbans === amicObert) {
		// (la nevera: sencera o acostada; també la del pop-up per triar què s'escalfa)
		enrereTria();
		for (const d of ["plat-rebost", "tria-plat"]) if ($(d).open) $(d).close();
		return repinta();
	}
	if (abans === "configuracio" && hiHaCanvis()) {
		if (confirm("Hi ha canvis sense desar. Vols sortir?")) { desat = null; return location.reload(); }
		history.pushState(null, "", "configuracio");
		return llegeixAdreca();
	}
	if (abans === "admin" || apartat === "admin") return location.reload();
	obrePagina();
});

// desplegables: cada dispositiu recorda quins tens oberts i quins tancats
// (sense res desat, com venen: "potser coneixes" obert, la resta tancats)
for (const nom of ["dades-grafica", "avancades", "filtres", "tots-amics", "enviades", "suggerits"]) {
	const d = $(nom);
	const desat = localStorage.getItem("obert-" + nom);
	if (desat !== null) d.open = desat === "1";
	d.addEventListener("toggle", () => localStorage.setItem("obert-" + nom, d.open ? "1" : "0"));
}
