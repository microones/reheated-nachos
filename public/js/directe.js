// Els canvis que arriben en directe del servidor (directe.ts)

// el rellotge dels amics que escalfen corre cada segon
setInterval(refrescaVius, 1000);
const refrescaAmics = () => { if (amics && !esDemo() && (apartat === "" || apartat === "amics")) carregaAmics().catch(() => {}); };

// ---- en directe: el servidor avisa quan canvia alguna cosa (directe.ts), i llavors es demana ----
// Mentre la pàgina es veu, hi ha una connexió oberta. En segon pla, només si hi ha un plat en marxa (per a la
// notificació i els sons) i en una sola pestanya, que avisa les altres; a l'app d'Android, mai: ho fa ella
// (Feina.java). Si la connexió cau, es torna a obrir sola i, mentrestant, es pregunta cada 20 segons.
// A l'app no es pot recarregar a mà: tot el que falli aquí s'ha de recuperar sol.
let font = null, reintent = null, intents = 0, darrerBatec = 0, deixaTorn = null, webOberta = null;
const entrePestanyes = "BroadcastChannel" in window ? new BroadcastChannel("directe") : null;
const potDirecte = () => !!soc && !soc.mustChangePassword && !esDemo() && !provisional;
const esVisible = () => document.visibilityState === "visible";
const connectat = () => !!font && Date.now() - darrerBatec < 60000;
function tancaDirecte() {
	clearTimeout(reintent);
	reintent = null;
	if (font) font.close();
	font = null;
	if (deixaTorn) { deixaTorn(); deixaTorn = null; }
}
// obre, manté o tanca la connexió segons com està la pàgina
function directe() {
	if (!potDirecte()) versions.compte = undefined;
	if (!potDirecte() || (!esVisible() && (APP || !(enMarxa || pomodoro)))) return tancaDirecte();
	if (font || reintent) return;
	if (esVisible() || !navigator.locks) { if (deixaTorn) { deixaTorn(); deixaTorn = null; } return obreFont(); }
	// en segon pla: s'espera el torn, que només té una pestanya
	if (deixaTorn) return;
	const cancela = new AbortController();
	deixaTorn = () => cancela.abort();
	navigator.locks.request("directe", { signal: cancela.signal }, () => new Promise((deixa) => { deixaTorn = deixa; obreFont(); })).catch(() => {});
}
function obreFont() {
	if (font) return;
	const f = font = new EventSource("api/events");
	darrerBatec = Date.now();
	const batec = () => { darrerBatec = Date.now(); };
	f.addEventListener("batec", batec);
	f.addEventListener("hola", (e) => {
		batec();
		intents = 0;
		const v = JSON.parse(e.data);
		if (webOberta && v.web !== webOberta) webNova = true;
		webOberta ??= v.web;
		versions.compte ??= v.compte;
		// el que hagi canviat mentre no hi havia connexió
		for (const que of ["plats", "amics", "compte"]) haCanviat(que, v[que]);
		if (!connexio) carrega(true).catch(() => {});
		recarregaSiCal();
	});
	for (const que of ["plats", "amics", "compte"]) f.addEventListener(que, (e) => {
		batec();
		if (entrePestanyes) entrePestanyes.postMessage({ que, versio: e.data, de: soc && soc.id });
		haCanviat(que, e.data);
	});
	// (es torna a obrir des d'aquí, i no el navegador: si el servidor contesta un error, ell ja no ho prova més)
	f.onerror = () => { if (font === f) reobre(); };
}
function reobre() {
	if (font) font.close();
	font = null;
	clearTimeout(reintent);
	// cada cop més espaiat i a hores diferents, perquè no hi tornin tots alhora quan el servidor es reinicia
	reintent = setTimeout(() => { reintent = null; if (deixaTorn && !esVisible()) obreFont(); else directe(); }, Math.min(60000, 1000 * 2 ** intents++) * (0.5 + Math.random()));
}
if (entrePestanyes) entrePestanyes.onmessage = (e) => { if (soc && e.data.de === soc.id) haCanviat(e.data.que, e.data.versio); };
// quan canvia una cosa, s'espera un moment (el canvi pot ser d'aquesta mateixa pàgina, que ja ho està demanant) i, si
// la versió que es té no és la nova, es demana
const esperes = {}, darreres = {};   // darreres: l'última versió que ha dit el servidor
function jaEsTe(que) {
	const [a, n] = String(darreres[que]).split("."), [b, m] = String(versions[que]).split(".");
	return a === b && Number(m) >= Number(n);
}
function haCanviat(que, versio) {
	darreres[que] = versio;
	if (jaEsTe(que)) return;
	clearTimeout(esperes[que]);
	esperes[que] = setTimeout(() => {
		if (jaEsTe(que) || !potDirecte()) return;
		if (que === "plats") carrega(true).catch(() => {});
		// (en segon pla, els amics i el compte es demanaran en tornar)
		else if (!esVisible()) return;
		else if (que === "amics") carregaAmics().catch(() => {});
		else {
			versions.compte = darreres.compte;
			carregaReceptes().catch(() => {});
			if (apartat === "configuracio") carregaConfiguracio().catch(() => {});
			else api("api/account/settings").then((c) => {
				recordaRangs(c.heatRanges); recordaGrafiques(c.hiddenCharts); recordaTema(c.theme, c.keepIcon);
				if (c.theme !== temaActual.tema || c.keepIcon !== temaActual.mantenir) aplicaTema(c.theme, c.keepIcon);
			}).catch(() => {});
		}
	}, 300);
}
// si el servidor ja té una versió nova de la web, es carrega quan no molesta: ni a mig escriure, ni amb un pop-up. Al
// navegador, tampoc amb un plat en marxa: una pàgina acabada de carregar no pot sonar fins que es toca
function recarregaSiCal() {
	if (!webNova || !connexio || !esVisible() || apartat === "configuracio" || apartat === "canvia-contrasenya" || (!APP && (enMarxa || pomodoro))) return;
	if (document.querySelector("dialog[open]") || document.activeElement?.matches("input, textarea") || editantLlistes() || editorActiu() || (!enMarxa && !pomodoro && $("etiqueta").value)) return;
	ForaLinia.accions(soc.id).then((a) => { if (!a.length) location.reload(); }).catch(() => {});
}
// un cop cada 20 segons, sense demanar res al servidor si la connexió va bé (menys cada 5 minuts, per si de cas, o quan ja
// es pot tornar a enviar un dibuixet a algú)
setInterval(() => {
	if (font && !connectat()) reobre();
	directe();
	// sense connexió, es torna a provar sempre (el mòbil no avisa quan la xarxa hi era però no contestava)
	if (!connexio && soc && !soc.mustChangePassword && esVisible()) carrega(true).catch(() => {});
	if (!esVisible() || !potDirecte()) return;
	const fa = Date.now() - amicsDemanats;
	if (!connectat() || fa > 300000 || (amics && amics.friends.some((f) => f.drawingWait > 0 && f.drawingWait < fa))) refrescaAmics();
	if ((!connectat() && connexio) || (llistesPendents && !editantLlistes())) carrega(true).catch(() => {});
	// (el que s'ha avisat i no s'ha pogut demanar)
	if (connectat()) for (const que in darreres) haCanviat(que, darreres[que]);
	obreDibuixetsNous();
	if (webNova) recarregaSiCal();
}, 20000);
// en tornar a la pàgina (o la xarxa), es connecta de nou de seguida, sense esperar cap reintent
const torna = () => { intents = 0; tancaDirecte(); directe(); };
document.addEventListener("visibilitychange", () => { if (esVisible()) { refrescaAmics(); torna(); } else { tancaDirecte(); directe(); } });
addEventListener("online", torna);
addEventListener("pagehide", tancaDirecte);
// el navegador pot tornar a mostrar la pàgina tal com era (en anar enrere): també és vella
window.addEventListener("pageshow", (e) => { if (e.persisted) { refrescaAmics(); torna(); if (soc && !soc.mustChangePassword) carrega(true).catch(() => {}); } });
