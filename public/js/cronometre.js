// El rellotge del plat en marxa i els botons: començar, aturar, pausa i descans

// ---- cronòmetre ----
let demanatEnAcabar = 0;
function pinta() {
	// el temps en pausa no compta; si està en pausa, el rellotge es queda on era
	const fet = enMarxa ? (enMarxa.pausedAt ?? Date.now()) - enMarxa.startedAt - enMarxa.pausedMs : 0;
	// pomodoro: compte enrere del bloc o del descans
	// crispetes: compte enrere del temporitzador
	const passat = descansPassat();
	const queda = allargat() || passat ? null : enMarxa && enMarxa.targetMs ? enMarxa.targetMs - fet
		: !pomodoro ? null : enMarxa ? pomodoro.blockMs - fet : pomodoro.breakEndsAt - Date.now();
	// la bossa de crispetes s'unfla
	const im = imatgeEscalfant();
	if (im && $("microones").dataset.escalfant !== im) { $("microones").dataset.escalfant = im; $("microones").src = srcIcona(im); }
	// allargat (el plat o el descans): només el temps de més, "+03:12" (les hores, quan n'hi ha)
	const deMes = allargat() ? fet - enMarxa.overMs : passat ? Date.now() - pomodoro.breakEndsAt : null;
	$("rellotge").textContent = deMes !== null ? "+" + duracio(Math.max(0, deMes)).replace(/^00:/, "") : duracio(queda === null ? fet : Math.max(0, Math.ceil(queda / 1000) * 1000));
	// en arribar a zero, es demana l'estat al servidor (com a molt un cop cada 3 s): el bloc i les
	// crispetes segueixen sumant minuts. El descans també, sense preguntar res: només s'acaba quan es demana
	// una mica abans del final es demana l'estat, per no sonar si s'ha aturat o canviat des d'un altre lloc.
	// Els pips comencen 2 segons abans que s'acabi el temps; el ding del descans, just al final
	if (provisional) { /* encara no se sap si segueix en marxa */ }
	else if (queda !== null && queda <= REVISA_MS && clauFinal() !== revisatPer) {
		revisatPer = clauFinal();
		revisant = true;
		carrega().catch(() => {}).finally(() => { revisant = false; pinta(); programaAvis(); });
	} else if (enMarxa && queda !== null && !revisant && queda <= PIPS_MS && queda > -RECENT_MS) sonaFinal(clauFinal(), "acabat");
	else if (passat && !revisant && deMes < RECENT_MS && clauFinal() !== sonatPer) {
		sonaFinal(clauFinal(), "ding");
		if (!APP) actualitzaNotificacio();   // (a l'app, el guió ja ho porta)
	}
	pintaRellotgeParat();
	pintaAccio();
	$("franja-temps").textContent = (enDescans() ? "descans | " : enMarxa && enMarxa.pausedAt ? "en pausa | " : "") + $("rellotge").textContent;
	const ara = pomodoro && enMarxa && $("pomodoro-estat").querySelector(".ara");
	if (ara) ara.style.setProperty("--ple", Math.min(1, fet / pomodoro.blockMs).toFixed(3));
	if (!provisional && queda !== null && queda <= 0 && Date.now() - demanatEnAcabar > 3000) {
		demanatEnAcabar = Date.now();
		carrega().catch(() => {});
	}
}
// el botó que surt quan ha passat el temps: d'un bloc, el descans (o el bloc següent, sense descansos); del descans, tornar a escalfar
const accioBloc = () => descansPassat() ? "escalfa" : allargat() && pomodoro && pomodoro.done + 1 < pomodoro.blocks ? (pomodoro.breakMs > 0 ? "descans" : "seguent") : "";
function pintaAccio() {
	const que = accioBloc(), b = $("boto-descans");
	$("accio-bloc").hidden = !que;
	if (!que || b.dataset.que === que) return;
	b.dataset.que = que;
	if (que === "escalfa") b.replaceChildren(imgFum(), el("span", {}, "torna a escalfar"));
	else b.innerHTML = que === "descans" ? DESCANS + "<span>descans</span>" : PLAY + "<span>bloc següent</span>";
}
let avisFi = null;   // per pintar (i sonar) just quan toca, encara que la pàgina sigui en segon pla
// el pròxim moment que compta: revisar l'estat, els pips o el final
// (en segon pla, els intervals van molt més lents; un sol temporitzador, no)
function programaAvis() {
	clearTimeout(avisFi);
	if ((enMarxa && enMarxa.pausedAt) || allargat() || descansPassat()) return;
	const fet = enMarxa ? Date.now() - enMarxa.startedAt - enMarxa.pausedMs : 0;
	const queda = enMarxa && enMarxa.targetMs ? enMarxa.targetMs - fet : pomodoro ? (enMarxa ? pomodoro.blockMs - fet : pomodoro.breakEndsAt - Date.now()) : null;
	const quan = queda === null ? undefined : [REVISA_MS, ...(enMarxa ? [PIPS_MS] : []), 0].find((ms) => queda > ms);
	if (quan !== undefined) avisFi = setTimeout(() => { pinta(); programaAvis(); }, queda - quan + 20);
}
function atura() { clearInterval(tic); tic = null; clearTimeout(avisFi); }

let etiquetaPintada = {};
function mostraEstat() {
	pintaNoMolestar();
	atura();
	const pausa = !!(enMarxa && enMarxa.pausedAt), descans = enDescans(), actiu = !!(enMarxa || pomodoro);
	$("rellotge").classList.toggle("en-marxa", !!enMarxa && !pausa);
	$("rellotge").classList.toggle("en-pausa", pausa);
	$("rellotge").classList.toggle("en-descans", descans);
	// en pausa i al descans del pomodoro, el plat es queda al microones en blanc i negre
	$("microones").classList.toggle("en-pausa", pausa || descans);
	$("pomodoro-estat").hidden = !pomodoro;
	// un tomàquet (o el plat que sigui) per bloc: plens els fets; el d'ara l'omple pinta()
	if (pomodoro) {
		const que = descans ? "descans; després, bloc " + (pomodoro.done + 1) + " de " + pomodoro.blocks : "bloc " + (pomodoro.done + 1) + " de " + pomodoro.blocks;
		const tom = menjarDe(pomodoro.food);
		$("pomodoro-estat").replaceChildren(...(descans ? ["descans"] : []), el("span", { className: "tira-blocs", title: que, role: "img", ariaLabel: que },
			...Array.from({ length: pomodoro.blocks }, (_, n) => {
				const i = el("i", { className: n < pomodoro.done ? "fet" : n === pomodoro.done && !descans ? "ara" : "" },
					el("img", { src: tom.icona, alt: "" }), el("img", { src: tom.color, alt: "" }));
				i.style.setProperty("--ple", n < pomodoro.done ? 1 : 0);
				return i;
			})));
	}
	// en pausa, el botó de pausa passa a ser el play que reprèn
	$("boto-pausa").innerHTML = pausa ? PLAY : PAUSA;
	$("boto-pausa").title = $("boto-pausa").ariaLabel = pausa ? "continua" : "pausa";
	$("boto-pausa").disabled = !enMarxa;
	// el stop també acaba un pomodoro abans d'hora (també durant el descans)
	$("boto-crono").innerHTML = actiu ? STOP : PLAY;
	$("boto-crono").title = $("boto-crono").ariaLabel = actiu ? "atura" : "comença";
	const plat = actiu ? menjarDe(enMarxa ? enMarxa.food : pomodoro.food) : null;
	$("microones").dataset.escalfant = plat ? imatgeEscalfant() : "";
	$("microones").src = srcIcona(plat ? imatgeEscalfant() : MICROONES_BUIT);
	$("microones").alt = plat ? "Un microones dibuixat a mà escalfant " + (esSecret(plat) ? "un plat secret" : plat.dins) : "Un microones buit dibuixat a mà";
	// mentre escalfa, no es pot canviar el menjar (i el selector mostra el que s'escalfa)
	triaMenjar(plat ? plat.id : menjar);
	$("menjar").disabled = actiu;
	// a les subpàgines, la franja amb el plat i el temps
	$("franja").hidden = !apartat || !actiu;
	$("franja").classList.toggle("quiet", pausa || descans);
	if (plat) {
		$("franja").querySelector("img").src = esSecret(plat) ? plat.ple : plat.color;
		$("franja").querySelector("img").classList.toggle("silueta", esSecret(plat));
		$("franja-nom").textContent = (enMarxa || pomodoro).label || nomPlat(plat);
	}
	if (actiu) tancaMenjars();
	// (si s'hi està escrivint i el plat és el mateix, no es trepitja)
	if (actiu && !(document.activeElement === $("etiqueta") && $("etiqueta").value !== etiquetaPintada.text && etiquetaPintada.plat === clauPlatActual())) {
		$("etiqueta").value = enMarxa ? enMarxa.label : pomodoro.label;
		etiquetaPintada = { text: $("etiqueta").value, plat: clauPlatActual() };
	}
	mostraConfigPomodoro();
	if ((enMarxa && !pausa) || descans) tic = setInterval(pinta, 250);
	programaAvis();
	pintaPreferit();
	mostraComentariActiu();
	pinta();
}

$("form-crono").onsubmit = async (e) => {
	e.preventDefault();
	error();
	if (!(await alDia())) return;
	const label = $("etiqueta").value;
	const actiu = enMarxa || pomodoro;
	if (actiu && e.submitter !== $("boto-crono")) { $("etiqueta").blur(); return; }   // Enter: només desa l'etiqueta (onchange)
	try {
		if (actiu) {
			const curt = enMarxa && (enMarxa.pausedAt ?? Date.now()) - enMarxa.startedAt - enMarxa.pausedMs - (enMarxa.previMs || 0) < 10_000, segueix = enMarxa && enMarxa.previMs;
			const clau = clauPlatActual();
			const r = await accio("stop", { label, clau });
			if (r && !r.discarded) ofereixRepren(clau);
			sona("ding");
			if (r ? r.discarded : curt) avis(segueix ? "menys de 10 segons: el plat es queda com era." : "menys de 10 segons: aquest plat no s'ha desat.");
		}
		else if (modeDe(menjar) === "pomodoro") {
			// els números han de ser enters dins dels límits (els mateixos que comprova el servidor)
			const plan = planPomodoro(), mal = campsMalament(plan);
			if (mal) { mal.focus(); return error("Revisa els blocs del pomodoro."); }
			localStorage.setItem("pomodoro", JSON.stringify(plan));
			await accio("start", { label, food: menjar, pomodoro: plan });
		}
		else if (modeDe(menjar) === "temporitzador") {
			const minutes = llegeixHM($("crispetes-temps"));
			if (!tempsValid(minutes)) { $("crispetes-temps").querySelector("input:last-of-type").focus(); return error(MAL_TEMPS); }
			localStorage.setItem("crispetes", minutes);
			await accio("start", { label, food: menjar, minutes });
		}
		else await accio("start", { label, food: menjar });
		await carrega();
		if (!actiu) demanaPermisApp();
	} catch (err) { error(err.message); await carrega().catch(() => {}); }
};

$("boto-pausa").onclick = async () => {
	if (!enMarxa || !(await alDia()) || !enMarxa) return;
	error();
	try { await accio(enMarxa.pausedAt ? "resume" : "pause", { clau: clauPlatActual() }); }
	catch (err) { error(err.message); }
	await carrega().catch((err) => error(err.message));
};

// d'un bloc allargat al descans, o del descans al bloc següent
$("boto-descans").onclick = async () => {
	error();
	const que = accioBloc();
	if (!(await alDia()) || !que || accioBloc() !== que) return;
	$("boto-descans").disabled = true;
	try { await accio(que === "escalfa" ? "block" : "break", { clau: clauPlatActual() }); } catch (err) { error(err.message); }
	await carrega().catch((err) => error(err.message));
	$("boto-descans").disabled = false;
};

// desa l'etiqueta si es canvia mentre el cronòmetre corre
$("etiqueta").onchange = async () => {
	if (!(await alDia())) return;
	if (enMarxa || pomodoro) accio("label", { label: $("etiqueta").value, clau: clauPlatActual() })
		.then(() => {
			if (enMarxa) enMarxa.label = $("etiqueta").value.trim();
			if (pomodoro) pomodoro.label = $("etiqueta").value.trim();
			enviaNotificacio(true).catch(() => {});
		})
		.catch((err) => error(err.message));
};
