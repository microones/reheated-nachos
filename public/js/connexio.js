// Les peticions al servidor, i què es fa quan no hi ha connexió (amb fora-linia.js)

// ---- connexió ----
// si la xarxa falla (o nginx diu que l'app no hi és), no vol dir que la sessió hagi caducat: es continua amb
// el que hi ha desat en aquest dispositiu (fora-linia.js), i els canvis s'envien en tornar la connexió
let connexio = true;
let manteniment = false;   // (el servidor hi és, però de moment no hi deixa entrar: es continua igual que sense connexió)
// el que ja s'ha demanat (versions del servidor, vegeu "en directe"), quan, i si hi ha una versió nova de la web
const versions = {};
let amicsDemanats = 0, webNova = false;
class SenseXarxa extends Error { constructor() { super("Ara no hi ha connexió."); } }
function posaConnexio(si) {
	if (si === connexio) return;
	connexio = si;
	document.body.classList.toggle("sense-xarxa", !si);
	// (sense adreça, l'enllaç no porta enlloc ni s'hi arriba amb el tabulador)
	const a = $("cap-a-amics");
	if (si) { a.href = "amics"; a.removeAttribute("aria-disabled"); } else { a.removeAttribute("href"); a.ariaDisabled = "true"; }
	// (ni dibuixets, ni el "no molestar": tot el que és dels amics necessita el servidor)
	if (!si) for (const d of ["envia-dibuixet", "dibuixet-gran", "historial"]) if ($(d).open) $(d).close();
	pintaNoMolestar();
	pintaConnexio();
	// en tornar: el que no es podia veure (el plat i els canvis pendents ja els porta qui l'ha notat)
	if (si && soc && !esDemo()) setTimeout(() => { carregaAmics().catch(() => {}); carregaReceptes().catch(() => {}); carregaFiltres().catch(() => {}); if (apartat === "configuracio" && !desat) carregaConfiguracio().catch(() => {}); });
}
async function pintaConnexio() {
	const n = soc ? (await ForaLinia.accions(soc.id)).length : 0;
	$("avis-xarxa").hidden = connexio;
	$("avis-xarxa").replaceChildren(...(manteniment ? ["l'app és en manteniment"] : [iconaSenseWifi(), "sense connexió"]), n ? " | " + n + (n === 1 ? " canvi pendent" : " canvis pendents") : "");
}
// el que es desa per quan no hi ha connexió (la llista de plats, només sense filtres)
const COPIES = ["api/auth/get-session", "api/timers/all", "api/recipes", "api/account/settings"];
const clauCopia = (path) => COPIES.includes(path) ? path : /^api\/timers\?limit=\d+&sort=\w+&dir=\w+&$/.test(path) ? "api/timers" : null;

// els amics també es desen, però només per pintar-los de seguida en obrir l'app (sense connexió no es veuen)
const AMICS_DESATS = "api/friends";
// una xarxa que no contesta (wifi sense internet, poca cobertura) és com no tenir-ne: al cap d'uns segons es continua amb
// el que hi ha desat. Les que es poden repetir sense por (llegir i sincronitzar) esperen poc, i en obrir l'app encara menys; les altres, més.
// Just després d'una que s'ha penjat, la resta no s'hi torna a esperar (`penjada`)
let penjada = 0;
addEventListener("online", () => { penjada = 0; });
async function demanaXarxa(path, opcions) {
	const repetible = !opcions.method || path === "api/timers/sync";
	if (repetible && Date.now() < penjada) return null;
	const talla = new AbortController();
	const espera = (ms) => setTimeout(() => { if (repetible) penjada = Date.now() + 5000; talla.abort(); }, ms);
	let rellotge = espera(!repetible ? 30000 : connexio && path !== "api/auth/get-session" ? 8000 : 4000);
	try {
		const res = await fetch(path, { ...opcions, signal: talla.signal });
		// (ha contestat: el que queda per baixar pot trigar més)
		clearTimeout(rellotge);
		rellotge = espera(30000);
		return { status: res.status, ok: res.ok, text: await res.text() };
	} catch { return null; }
	finally { clearTimeout(rellotge); }
}
let sessioVista = null;   // promesa: només mentre es comprova la sessió amb la còpia ja pintada
async function api(path, body) {
	// amb la còpia pintada però sense saber encara si la sessió és la mateixa, la resta espera
	if (sessioVista && !path.startsWith("api/auth/")) { await sessioVista; if (!soc) throw new SenseXarxa(); }
	const copia = body === undefined ? clauCopia(path) : null;
	const res = await demanaXarxa(path, body === undefined
		? { credentials: "same-origin" }
		: { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
	if (!res || (res.status >= 502 && res.status <= 504)) {
		const abans = manteniment;
		try { manteniment = !!res && JSON.parse(res.text).manteniment === true; } catch { manteniment = false; }
		posaConnexio(false);
		if (abans !== manteniment) pintaConnexio();
		const c = copia && await ForaLinia.llegeix(copia);
		if (c && (!soc || c.de === soc.id)) return c.dades;
		throw new SenseXarxa();
	}
	posaConnexio(true);
	let data = null;
	try { data = JSON.parse(res.text); } catch {}
	if (res.status === 429) throw new Error("Massa intents seguits. Espera una mica i torna-ho a provar.");
	if (!res.ok) throw new Error((data && (missatges[data.code] || data.error || data.message)) || "Hi ha hagut un error (" + res.status + ")");
	if (data && soc && body === undefined && path.startsWith("api/friends?")) await ForaLinia.desa(AMICS_DESATS, { de: soc.id, dades: data });
	// (de la llista, només els més nous: són els que surten a la principal)
	if (copia && data && (copia !== "api/timers" || path.includes("sort=data&dir=desc"))) {
		// de la sessió, només qui és: el testimoni no es desa mai
		if (data.user) {
			const abans = await ForaLinia.llegeix(copia);
			if (abans && abans.de !== data.user.id) await ForaLinia.oblidaCopies();
			await ForaLinia.desa(copia, { de: data.user.id, dades: { user: data.user } });
		}
		else if (soc) await ForaLinia.desa(copia, { de: soc.id, dades: data });
	}
	return data;
}

// ---- els canvis dels plats: primer es desen aquí, amb l'hora, i després s'envien (sincro.ts) ----
// Així, si no hi ha connexió o es talla a mitja petició, no se'n perd ni se'n repeteix cap.
// Retorna la resposta del servidor, o null si s'ha quedat pendent
async function accio(tipus, dades = {}) {
	const uid = crypto.randomUUID ? crypto.randomUUID() : "c" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
	await ForaLinia.afegeix({ de: soc.id, uid, tipus, at: Date.now(), ...dades });
	let r = await sincronitza();
	if (!r.has(uid) && connexio) r = await sincronitza();   // (ja n'hi havia una a mig fer)
	const meva = r.get(uid);
	r.delete(uid);
	diuRebutjades(r);
	if (meva && !meva.ok) throw new Error(meva.error);
	return meva ? meva.data ?? {} : null;
}
// valorar, comentar, editar o esborrar un plat acabat; retorna el plat com queda
const canvia = async (t, que, cos) => (await accio("item", { ruta: "/" + ruta(t) + "/" + que, cos })) || { ...t, ...cos };
let sincronitzant = null;
function sincronitza() {
	return sincronitzant ??= (async () => {
		const fetes = new Map();
		try {
			for (;;) {
				const cua = (await ForaLinia.accions(soc.id)).slice(0, 500);
				if (!cua.length) break;
				const r = await api("api/timers/sync", { de: soc.id, ara: Date.now(), accions: cua.map(({ n, de, ...a }) => a) });
				// la còpia es posa al dia, per si es torna a tallar abans de demanar-ho tot
				const [c, t] = await Promise.all([ForaLinia.llegeix("api/timers"), ForaLinia.llegeix("api/timers/all")]);
				if (c && t) {
					const nou = ForaLinia.aplica(c.dades, t.dades, cua, Date.now());
					for (const x of [...nou.dades.recent, nou.dades.last]) if (x) delete x.pendent;
					await ForaLinia.desa("api/timers", { de: soc.id, dades: nou.dades });
					await ForaLinia.desa("api/timers/all", { de: soc.id, dades: nou.tots });
				}
				await ForaLinia.treu(cua.map((a) => a.n));
				for (const x of r.resultats) fetes.set(x.uid, x);
				// un de temporada que ha arribat quan ja no n'era
				const canviat = r.resultats.find((x) => x.data && x.data.canviat);
				if (canviat) avis(nomPlat(menjarDe(canviat.data.canviat)) + ": ja no és de temporada. El temps es desa amb un plat de sempre.");
				if (r.desats) avis("hi havia un altre plat en marxa: el d'aquest dispositiu s'ha desat.");
				if (r.solapats && r.solapats.length && !esDemo()) { llegeixSolapats(); recordaSolapats(r.solapats); setTimeout(preguntaSolapat, 600); }
			}
		} catch (err) { if (!(err instanceof SenseXarxa)) throw err; }
		finally { sincronitzant = null; pintaConnexio(); }
		return fetes;
	})();
}
// canvis de quan no hi havia connexió que ja no es poden fer (per exemple, el plat s'ha aturat des d'un altre lloc)
function diuRebutjades(r) {
	const no = [...r.values()].filter((x) => !x.ok);
	if (no.length) avis((no.length === 1 ? "1 canvi pendent no s'ha pogut fer: " : no.length + " canvis pendents no s'han pogut fer: ") + no[0].error);
}
