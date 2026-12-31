// La notificació del plat en marxa, i el que es diuen la pàgina i l'app d'Android

// ---- l'app d'Android (carpeta android/) ----
// L'app és aquesta mateixa pàgina dins d'un WebView. En carregar-se, l'app li dona un canal per parlar-hi:
//   de la pàgina a l'app: { tipus: "guio", fases, color, so, pendents, vist } què ha de mostrar la notificació (fora-linia.js);
//                         { tipus: "demana", que } demana un permís o n'obre els ajustos
//   de l'app a la pàgina: { tipus: "permisos", ... } i { tipus: "botons", llista } els botons premuts a la notificació,
//                         amb l'hora; es repeteixen fins que un guió els dona per vistos
// Si l'app instal·lada és massa vella per a aquesta pàgina, es demana que s'actualitzi (APP_MINIMA).
const APP_MINIMA = 1;
let canal = null, permisosApp = { notificacions: false, directe: false, bateria: false }, botoVist = 0;
const enviaApp = (m) => { if (canal) canal.postMessage(JSON.stringify({ vist: botoVist, ...m })); };
// el dibuix del plat per a la notificació: petit, transparent i amb l'interior blanc (es veu sobre qualsevol fons)
const dibuixosGuio = {};
async function dibuixGuio(food) {
	if (!food) return "";
	const m = menjarDe(food), secret = esSecret(m), src = m.iconaFosc && !secret ? m.color : m.colorFosc || m.color;   // (el raïm, el del mode d'ara)
	return dibuixosGuio[src + secret] ??= await (async () => {
		const i = new Image();
		i.src = src;
		await i.decode();
		const c = el("canvas", { width: 144, height: 144 }), k = Math.min(144 / i.width, 144 / i.height);
		c.getContext("2d").drawImage(i, (144 - i.width * k) / 2, (144 - i.height * k) / 2, i.width * k, i.height * k);
		if (secret) { const x = c.getContext("2d"); x.globalCompositeOperation = "source-in"; x.fillStyle = COLOR_ACTUAL; x.fillRect(0, 0, 144, 144); }   // (només la silueta)
		return c.toDataURL("image/png").split(",")[1];
	})().catch(() => undefined) ?? "";
}
async function enviaGuio() {
	if (!canal || !soc || provisional) return;
	const pendents = (await ForaLinia.accions(soc.id)).length;   // si en queden, l'app obrirà la pàgina en segon pla quan hi hagi xarxa
	const plat = (enMarxa || pomodoro)?.food, dibuix = await dibuixGuio(plat);
	if (plat !== (enMarxa || pomodoro)?.food) return enviaGuio();   // ha canviat mentrestant
	enviaApp({ tipus: "guio", dibuix, color: COLOR_ACTUAL, so: soActiu(), pendents,
		fases: notificacionsActives() ? ForaLinia.guio({ running: enMarxa, pomodoro, secrets: MENJARS.filter(esSecret).map((m) => m.id) }, Date.now()) : [] });
}
// el primer cop que s'engega un plat, el permís de les notificacions
function demanaPermisApp() {
	if (!APP || permisosApp.notificacions || localStorage.getItem("permis-demanat")) return;
	localStorage.setItem("permis-demanat", "1");
	enviaApp({ tipus: "demana", que: "notificacions" });
}
function pintaAjustosApp() {
	const falten = !APP || !permisosApp.notificacions ? [] : [["alarmes", "permet que soni a l'hora justa"], ["directe", "permet les notificacions en directe"], ["bateria", "treu el límit de bateria"]].filter(([que]) => permisosApp[que] === false);
	$("ajustos-app").hidden = !falten.length;
	$("ajustos-app").replaceChildren(...falten.map(([que, text]) => boto(text, () => enviaApp({ tipus: "demana", que }))));
}
// l'enrere del mòbil: l'app ho pregunta aquí abans de tornar a la pàgina d'abans. Si hi ha un pop-up, el tanca, com Esc (que
// no tanca un comentari a mig escriure), i diu que ja està fet
function enrereApp() {
	const d = document.activeElement?.closest("dialog[open]") || [...document.querySelectorAll("dialog[open]")].at(-1);
	if (!d || d.id === "tria-nevera") return false;   // (el de la nevera ja va amb l'historial)
	if (d.dispatchEvent(new Event("cancel", { cancelable: true }))) d.close();
	else if (d.id === "benvinguda") return false;   // (no es pot tancar, però de l'app se n'ha de poder sortir)
	return true;
}
async function missatgeApp(m) {
	if (m.tipus === "permisos") {
		const abans = notificacionsActives();
		permisosApp = m;
		if (typeof m.fosc === "boolean") { sistemaApp = m.fosc; aplicaAparenca(); }
		pintaAjustosApp();
		if (desat && notificacionsActives() !== abans) { $("notificacions").checked = notificacionsActives(); }
		await carregada;
		if (soc) enviaGuio();
	}
	if (m.tipus === "botons") {
		await carregada;
		// (el mateix botó pot arribar dues vegades: l'identificador fa que només compti un cop)
		for (const b of m.llista) {
			const [tipus, clau] = b.id.split("|");
			if (soc && b.n > botoVist) await ForaLinia.afegeix({ de: soc.id, uid: b.uid, tipus, clau, at: b.at });
			botoVist = Math.max(botoVist, b.n);
		}
		if (soc) await carrega().catch(() => {});
		else enviaApp({ tipus: "guio", fases: [] });
	}
}
// "hola" també diu de quin color és la pàgina, perquè l'app hi posi igual les barres del mòbil: es torna a dir cada
// cop que canvia el mode (també ho entenen les apps ja instal·lades)
function diuAspecte() { if (canal) canal.postMessage(JSON.stringify({ tipus: "hola", fons: getComputedStyle(document.documentElement).backgroundColor, fosc: esFosc() })); }
if (APP) addEventListener("message", (e) => {
	// el canal només el pot donar l'app (que no té ni origen ni finestra), i un sol cop
	if (canal || e.source || e.origin || !e.ports[0]) return;
	canal = e.ports[0];
	canal.onmessage = (x) => missatgeApp(JSON.parse(x.data)).catch(() => {});
	diuAspecte();
});
document.addEventListener("visibilitychange", () => { if (APP && soc && document.visibilityState === "visible") enviaGuio(); });

// ---- notificació del plat en marxa (per dispositiu: s'activa a la configuració) ----
// la construeix el service worker (sw.js), que també fa funcionar els botons de pausa i atura
const potNotificar = () => !!APP || "Notification" in window && "serviceWorker" in navigator;
const notificacionsActives = () => APP ? localStorage.getItem("notificacions") !== "0" && permisosApp.notificacions : potNotificar() && localStorage.getItem("notificacions") === "1" && Notification.permission === "granted";
let estatNotificat = null;   // id del plat i si està en pausa, tal com es va enviar l'últim cop
// el que es mostra a la notificació: el plat en marxa (amb el pomodoro, si en forma part) o el descans
const cronoNotificacio = () => enMarxa ? { ...enMarxa, pomodoro, secret: esSecret(menjarDe(enMarxa.food)) } : pomodoro ? { descans: true, food: pomodoro.food, label: pomodoro.label, pomodoro } : null;
async function enviaNotificacio(nomesSiHiEs, avisa = false) {
	if (APP) return enviaGuio();
	if (!potNotificar()) return;
	const reg = await navigator.serviceWorker.ready;
	if (reg.active) reg.active.postMessage({ tipus: "crono", crono: notificacionsActives() ? cronoNotificacio() : null, nomesSiHiEs, avisa });
}
// surt (o canvia) quan el plat comença, es pausa o continua; desapareix quan s'atura.
// En obrir la pàgina només es refresca si ja hi era (si l'havies tancat, no torna a sortir)
function actualitzaNotificacio() {
	if (APP) return enviaGuio();
	const clau = enMarxa ? enMarxa.id + (enMarxa.pausedAt ? "p" : "r") + (allargat() ? "+" : "") : pomodoro ? "descans" + pomodoro.done + (descansPassat() ? "+" : "") : "";
	const primer = estatNotificat === null;
	if (!primer && clau === estatNotificat) return;
	// quan un bloc, les crispetes o el descans arriben al seu temps (i segueixen), la notificació avisa (amb so)
	const haAcabat = !primer && clau !== "" && clau === estatNotificat + "+";
	estatNotificat = clau;
	enviaNotificacio(primer && !!(enMarxa || pomodoro), haAcabat && document.visibilityState !== "visible").catch(() => {});
}
// el temps escalfat de la notificació s'actualitza cada minut mentre la pàgina és oberta
setInterval(() => { if (!APP && ((enMarxa && !enMarxa.pausedAt) || pomodoro) && notificacionsActives()) enviaNotificacio(true).catch(() => {}); }, 60000);
// pomodoro amb la pàgina en segon pla: els temporitzadors van lents, però cada minut es mira si ha
// acabat el bloc o el descans, perquè la notificació avisi
setInterval(() => { if ((pomodoro || (enMarxa && enMarxa.targetMs)) && document.visibilityState !== "visible") pinta(); }, 30000);
if ("serviceWorker" in navigator) {
	// s'ha fet servir un botó de la notificació: es torna a carregar l'estat
	navigator.serviceWorker.addEventListener("message", (e) => { if (e.data && e.data.tipus === "crono-canviat" && soc) carrega().catch(() => {}); });
}
// en tornar a la pàgina, l'estat pot haver canviat des d'un altre lloc (o pot haver acabat un bloc)
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && soc && !soc.mustChangePassword) carrega(true).catch(() => {}); });

// en tornar la connexió, i cada 20 segons mentre no n'hi ha, es prova d'enviar el que hi ha pendent
// (en perdre la xarxa també: la petició falla i de seguida es veu que no n'hi ha)
for (const que of ["online", "offline"]) addEventListener(que, () => { if (soc) carrega(true).catch(() => {}); });
setInterval(() => { if (!connexio && soc && document.visibilityState === "visible") carrega(true).catch(() => {}); }, 20000);

// ---- l'avís dels admins per a tothom: una línia a dalt, fins que s'acaba o es tanca (en aquest dispositiu) ----
let fiAvis = null;
function pintaAvisGeneral(a) {
	const p = $("avis-general"), si = !!a && a.fins > Date.now() && localStorage.getItem("avis-tancat") !== a.id;
	clearTimeout(fiAvis);
	p.hidden = !si;
	if (!si) return;
	p.replaceChildren(el("span", {}, a.text), icona(NO, "tanca", () => { localStorage.setItem("avis-tancat", a.id); p.hidden = true; }));
	fiAvis = setTimeout(() => { p.hidden = true; }, Math.min(a.fins - Date.now(), 2 ** 31 - 1));
}
