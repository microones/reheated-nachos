// Entrar i sortir, el nom d'usuari, registrar-se i la contrasenya oblidada

// ---- sessió ----
// contrasenya amb què s'acaba d'entrar: així no cal tornar-la a escriure per canviar-la
let contrasenyaLogin = null;

function mostraVista(nom) {
	for (const v of ["login", "contrasenya", "nova-contrasenya", "app", ...PAGINES]) $("vista-" + v).hidden = v !== nom;
	if (!PAGINES.includes(nom)) $("franja").hidden = true;
}

// (que no hi ha connexió ja ho diu l'avís de dalt)
const diuError = (err) => { if (!(err instanceof SenseXarxa)) error(err.message); };
// En obrir l'app, primer es pinta el que hi ha desat en aquest dispositiu (com estava l'últim cop) i, quan el
// servidor contesta, es posa al dia. Mentre és provisional no sona res ni es toca la notificació, i els botons
// del plat esperen la resposta (alDia)
let provisional = false, jaAlDia, jaSessio = () => {};
const dadesFresques = new Promise((r) => { jaAlDia = r; });
async function pintaCopia() {
	if (apartat === "admin" || tokenContrasenya) return;
	const [s, estat, tots, seus, preferits, config] = await Promise.all(["api/auth/get-session", "api/timers", "api/timers/all", AMICS_DESATS, "api/recipes", "api/account/settings"].map((c) => ForaLinia.llegeix(c)));
	const u = s && s.dades.user, meva = (c) => c && c.de === u.id;
	if (!u || u.mustChangePassword || !meva(estat) || !meva(tots)) return;
	const ara = ForaLinia.aplica(estat.dades, tots.dades, await ForaLinia.accions(u.id), Date.now());
	soc = u;
	provisional = true;
	sessioVista = new Promise((r) => { jaSessio = r; });
	pintaSessio();
	mostraVista(apartat || "app");
	pintaDades({ estat: ara.dades, tots: ara.tots, filtrats: null, perData: null });
	if (esDemo()) return;
	if (meva(preferits)) { receptes = preferits.dades; pintaReceptes(); }
	// (qui escalfava aleshores potser ja no: això no es diu fins que se sap)
	if (meva(seus)) { amics = { ...seus.dades, drawings: [], friends: seus.dades.friends.map((f) => ({ ...f, live: null })) }; mostraFotoMeva(amics.avatar); insignia(amics.received.length); if (!amicObert) pintaAmics(); }
	if (apartat === "configuracio" && meva(config)) posaDesat(config.dades);
	vesAlsPlats();
}
const vesAlsPlats = () => { if (apartat === "estadistiques" && location.hash === "#plats") $("tots-els-plats").scrollIntoView(); };
// si el que es veu encara és la còpia, espera el servidor; fals si el plat ja no és el que es veia (i no s'ha de fer res)
async function alDia() {
	if (!provisional) return true;
	const clau = clauPlatActual();
	await dadesFresques;
	return !!soc && clau === clauPlatActual();
}
function pintaSessio() {
	// l'admin pot clicar el seu correu per obrir el panell
	$("avis-demo").hidden = !esDemo();
	$("correu").textContent = soc.isAdmin ? "" : soc.email;
	$("correu-admin").textContent = soc.email;
	$("correu-admin").hidden = !soc.isAdmin || !!soc.mustChangePassword;
	$("qui").hidden = false;
	for (const i of document.querySelectorAll(".usuari-ocult")) i.value = soc.email;
	// amics i configuració no hi són al compte demo (és compartit per tothom)
	for (const a of APARTATS) $("cap-a-" + a.ruta).hidden = esDemo() && !a.demo;
}

// ---- nom d'usuari: qui no en té, l'ha de triar en obrir l'app ----
// els comptes d'abans d'aquest dia veien els correus dels amics: als nous no cal dir-los que ja no es veuen
const SENSE_CORREUS = new Date("2027-01-01");
function demanaUsuari() {
	const cal = !!soc && !soc.username && !soc.mustChangePassword && !esDemo(), d = $("tria-usuari");
	if (cal) $("gat-correus").hidden = new Date(soc.createdAt) >= SENSE_CORREUS;
	if (cal && !d.open) d.showModal();
	if (!cal && d.open) d.close();
}
// (la @ ja hi és: si també s'escriu o s'enganxa, es treu)
for (const i of document.querySelectorAll(".amb-arrova input")) i.addEventListener("input", () => { if (i.value.includes("@")) i.value = i.value.replace(/^\s*@+/, ""); });
// (Esc no el tanca; si el navegador el tanca igualment, torna a sortir)
$("tria-usuari").oncancel = (e) => e.preventDefault();
$("tria-usuari").onclose = () => { if (connexio) demanaUsuari(); };
$("form-usuari").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target, b = f.querySelector("button");
	$("error-usuari").textContent = "";
	b.disabled = true;
	try {
		const c = await api("api/account/settings", { username: f.usuari.value });
		soc.username = c.username;
		f.reset();
		demanaUsuari();
		if (apartat === "configuracio") await carregaConfiguracio();
		avis("ja tens nom d'usuari: @" + c.username);
	} catch (err) { $("error-usuari").textContent = err.message; }
	finally { b.disabled = false; }
};
$("surt-usuari").onclick = async () => {
	$("error-usuari").textContent = "";
	await $("sortir").onclick();
	$("error-usuari").textContent = $("error").textContent;
};

async function inicia() {
	try { await iniciaSessio(); }
	finally { deixaPassar(); provisional = false; jaAlDia(); directe(); }
}
const deixaPassar = () => { sessioVista = null; jaSessio(); };
async function iniciaSessio() {
	if (!provisional) soc = null;
	let falla = false;
	const s = await api("api/auth/get-session").catch((err) => { falla = true; if (err instanceof SenseXarxa) error("Per entrar cal connexió a internet."); return null; });
	if (s && s.user) {
		if (soc && soc.id !== s.user.id) amics = null;
		soc = s.user;
		deixaPassar();
		pintaSessio();
		if (s.user.mustChangePassword) {
			// compte creat amb crea-usuari.ts: primer cal triar una contrasenya nova
			$("camp-actual").hidden = !!contrasenyaLogin;
			$("form-contrasenya").actual.required = !contrasenyaLogin;
			mostraVista("contrasenya");
			atura();
			return;
		}
		contrasenyaLogin = null;   // ja no cal: no la guardem més del necessari
		if (connexio) demanaUsuari();
		// (el servidor ja no serveix /app/admin a qui no és admin; per si de cas)
		if (apartat === "admin" && !s.user.isAdmin) { apartat = ""; history.replaceState(null, "", "./"); }
		const pintada = provisional;
		mostraVista(apartat || "app");
		// tot alhora: cap consulta n'espera una altra
		const altres = esDemo() ? [] : [carregaReceptes().catch(diuError), carregaAmics().catch(diuError)];
		await carrega(true);
		if (!pintada) vesAlsPlats();
		// el tema desat al compte (el demo, que és de tothom, sempre té el de sempre)
		if (esDemo()) { if (temaActual.tema !== VERMELL || temaActual.mantenir) aplicaTema(VERMELL, false); }
		else if (apartat !== "configuracio") api("api/account/settings").then((c) => { recordaRangs(c.heatRanges); recordaGrafiques(c.hiddenCharts); recordaTema(c.theme, c.keepIcon); if (c.theme !== temaActual.tema || c.keepIcon !== temaActual.mantenir) aplicaTema(c.theme, c.keepIcon); }).catch(() => {});
		if (apartat === "configuracio") altres.push(carregaConfiguracio().catch(diuError));
		if (apartat === "admin") altres.push(carregaAdmin().catch(diuError));
		await Promise.all(altres);
		if (!amicObert) pintaAmics();   // (el que heu escalfat entre tots compta els teus plats)
	} else {
		// la sessió s'ha acabat: el que hi havia desat ja no s'ha de tornar a pintar
		if (!falla) await ForaLinia.oblidaCopies();
		soc = enMarxa = pomodoro = amics = null;
		pintaDibuixets();
		pintaNoMolestar();
		demanaUsuari();
		$("qui").hidden = true;
		$("avis-demo").hidden = true;
		mostraVista(tokenContrasenya ? "nova-contrasenya" : "login");
		atura();
	}
}

// ---- registre i contrasenya oblidada ----
// entra | registre | recupera: el mateix lloc, amb un formulari o un altre
function modeLogin(mode) {
	$("form-login").hidden = mode !== "entra";
	$("form-registre").hidden = mode !== "registre";
	$("form-recupera").hidden = mode !== "recupera";
	for (const x of document.querySelectorAll(".peu-login [data-mode]")) x.hidden = !x.dataset.mode.split(" ").includes(mode);
	const f = { entra: "form-login", registre: "form-registre", recupera: "form-recupera" }[mode];
	// el correu ja escrit passa d'un formulari a l'altre
	const camps = [$("form-login").username, $("form-registre").email, $("form-recupera").email];
	const escrit = camps.map((x) => x.value.trim()).find((v) => v.indexOf("@") > 0), camp = $(f).username || $(f).email;
	if (escrit && !camp.value) camp.value = escrit;
	$(f).querySelector("input").focus();
}
for (const b of document.querySelectorAll("[data-ves]")) b.onclick = () => { error(); modeLogin(b.dataset.ves); };
// els que envien correu: el que hi hagi al camp parany va en una capçalera (el servidor bloqueja la IP)
async function apiParany(path, body, parany) {
	const res = await fetch(path, { method: "POST", credentials: "same-origin",
		headers: { "content-type": "application/json", ...(parany ? { "x-web": parany } : {}) }, body: JSON.stringify(body) });
	const data = await res.json().catch(() => null);
	if (!res.ok) throw new Error((data && (missatges[data.code] || data.error || data.message)) || "Hi ha hagut un error (" + res.status + ")");
	return data;
}
const aqui = () => location.pathname.replace(/[^/]*$/, "");   // /app/
$("form-registre").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target;
	error();
	if (f.password.value !== f.repeteix.value) return error("Les dues contrasenyes no coincideixen.");
	try {
		await apiParany("api/auth/sign-up/email", { name: f.nom.value.trim(), email: f.email.value.trim(), password: f.password.value, callbackURL: aqui() }, f.web.value);
		// la mateixa resposta tant si el correu ja té compte com si no
		f.reset();
		modeLogin("entra");
		avis("T'hem enviat un correu per confirmar l'adreça.");
	} catch (err) { error(err.message); }
};
$("form-recupera").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target;
	error();
	try {
		await apiParany("api/auth/request-password-reset", { email: f.email.value.trim(), redirectTo: aqui() }, f.web.value);
		f.reset();
		modeLogin("entra");
		avis("Si hi ha un compte amb aquest correu, t'hi hem enviat un enllaç per canviar la contrasenya.");
	} catch (err) { error(err.message); }
};
// en tornar dels enllaços del correu: ?token=... (contrasenya nova) o ?error=... (enllaç caducat)
const tornada = new URLSearchParams(location.search);
let tokenContrasenya = tornada.get("token");
if (tornada.has("token") || tornada.has("error") || tornada.has("correu")) {
	history.replaceState(null, "", location.pathname + location.hash);
	if (tornada.get("error")) setTimeout(() => error(missatges.INVALID_TOKEN));
	else if (tornada.get("correu") === "canviat") setTimeout(() => avis("Correu canviat."));
}
$("form-nova-contrasenya").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target;
	error();
	if (f.nova.value !== f.repeteix.value) return error("Les dues contrasenyes no coincideixen.");
	try {
		await api("api/auth/reset-password", { newPassword: f.nova.value, token: tokenContrasenya });
		tokenContrasenya = null;
		f.reset();
		await inicia();
		modeLogin("entra");
		avis("Contrasenya canviada. Ja pots entrar.");
	} catch (err) {
		error(err.message);
		// l'enllaç ja no serveix: se n'ha de demanar un altre
		if (/caducat/.test(err.message)) { tokenContrasenya = null; await inicia(); modeLogin("recupera"); error(err.message); }
	}
};

$("form-login").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target;
	error();
	try {
		// (si el correu no està confirmat, el servidor hi torna a enviar l'enllaç, que ha de tornar aquí)
		const qui = f.username.value.trim().replace(/^@/, "");
		if (qui.includes("@")) await api("api/auth/sign-in/email", { email: qui, password: f.password.value, callbackURL: aqui() });
		else await api("api/auth/sign-in/username", { username: qui, password: f.password.value, callbackURL: aqui() });
		contrasenyaLogin = f.password.value;
		f.reset();
		await inicia();
	} catch (err) { error(err.message); }
};

$("sortir").onclick = async () => {
	error();
	// els canvis pendents s'envien abans; sense connexió no es pot tancar la sessió al servidor
	if (soc) await sincronitza().catch(() => {});
	if (!connexio) return error("Per sortir cal connexió a internet.");
	const pendents = soc ? await ForaLinia.accions(soc.id) : [];
	if (pendents.length && !confirm("Hi ha " + pendents.length + " canvis que no s'han pogut enviar. Si surts, es perdran.")) return;
	await ForaLinia.treu(pendents.map((a) => a.n));
	await ForaLinia.oblidaCopies();
	enviaApp({ tipus: "guio", fases: [] });
	contrasenyaLogin = null;
	// sense sessió, la notificació ja no té sentit
	if (!APP && potNotificar()) navigator.serviceWorker.ready.then((reg) => reg.active && reg.active.postMessage({ tipus: "crono", crono: null })).catch(() => {});
	await api("api/auth/sign-out", {}).catch(() => {});
	recordaTema(VERMELL, false);
	recordaRangs(null);
	aplicaTema(VERMELL, false);
	await inicia();
};
