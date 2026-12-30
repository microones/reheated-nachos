// Service worker: perquè l'app es pugui instal·lar, perquè s'obri sense internet i per a la notificació del plat en marxa.
self.addEventListener("install", (e) => e.waitUntil(desaFitxers().then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

// ---- sense internet ----
// Es desa la pàgina (amb l'estil i el codi), les imatges i els sons. Amb connexió, sempre primer la xarxa (es veu la versió nova); la còpia
// només surt si la xarxa falla. Les respostes de l'API no es desen mai aquí: les dades, les desa la pàgina (fora-linia.js).
const COPIA = "app";
const FITXERS = ["manifest.webmanifest", "so-ding.mp3", "so-acabat.mp3", "favicon.png", "favicon.ico", "icona-192.png",
	"fum.svg", "natxo.svg", "icona.svg", "natxos.png", "natxos-color.png", "natxos-color-fosc.png", "tomaquet.png", "tomaquet-color.png",
	"crispetes.png", "crispetes-color.png", "crispetes-color-fosc.png", "gat-actually.png", "microones-a-ma-bw-1.webp", "microones-reheating-nachos-a-ma-bw-1.webp",
	"microones-reheating-pomodoro-a-ma-bw-1.webp", "microones-reheating-crispetes-1.webp", "microones-reheating-crispetes-2.webp", "microones-reheating-crispetes-3.webp",
	"raim.png", "raim-color.png", "raim-color-fosc.png", "microones-reheating-raim.webp", "raim-fosc.png", "microones-reheating-raim-fosc.webp",
	"monster.png", "monster-color.png", "monster-color-fosc.png", "microones-reheating-monster.webp",
	"microones-reheating-raim-silueta.webp", "microones-reheating-monster-silueta.webp",
	"nevera-petita-tancada.png", "nevera-petita-mig-oberta.png", "nevera-oberta.webp", "nevera-zona-llum.png", "nevera-zona-calaix.png", "nevera-zona-dins-calaix.png", "nevera-zona-begudes.png"];
async function desaFitxers() {
	const copia = await caches.open(COPIA);
	await Promise.allSettled([fetch("./").then((r) => r.ok && !r.redirected && desaPagina(r)), ...FITXERS.map((f) => copia.add(f))]);
}
// L'estil i el codi porten la versió a l'adreça (?v=...; web.ts). La pàgina només es desa quan ja els té tots, i així la
// còpia sempre és sencera i d'una sola versió. Es treuen els d'abans, menys els de la pàgina que hi havia: pot ser oberta
const codiDe = (html) => [...html.matchAll(/(?:src|href)="([\w/-]+\.(?:js|css)(?:\?v=\w+)?)"/g)].map((m) => url(m[1]));
async function desaPagina(r) {
	const copia = await caches.open(COPIA), vella = await copia.match("./");
	const nous = codiDe(await r.clone().text()), abans = vella ? codiDe(await vella.text()) : [];
	await Promise.all(nous.map(async (u) => {
		if (await copia.match(u, { ignoreVary: true })) return;
		const c = await fetch(u);
		if (!c.ok) throw new Error("no hi ha " + u);
		await copia.put(u, c);
	}));
	await copia.put("./", r);
	for (const k of await copia.keys()) if (/\.(js|css)$/.test(new URL(k.url).pathname) && !nous.includes(k.url) && !abans.includes(k.url)) await copia.delete(k);
}
let trencada = 0;   // quan ha faltat un fitxer del codi: la pàgina es torna a carregar (index.html), i llavors surt la còpia
async function codi(req) {
	const copia = await caches.open(COPIA), guardat = await copia.match(req, { ignoreVary: true });
	if (guardat) return guardat;
	try {
		// (si no contesta i hi ha una pàgina desada, no s'espera més)
		const massa = (await copia.match("./")) ? [new Promise((si) => setTimeout(si, 8000))] : [];
		const r = await Promise.race([fetch(req), ...massa]);
		if (r && r.ok) return r;
	} catch {}
	trencada = Date.now();
	return Response.error();
}
const caiguda = (r) => r.status >= 502 && r.status <= 504;   // nginx hi és, però l'app no
let deCopia = 0;   // quan s'ha servit la pàgina desada: els seus fitxers també surten de la còpia, sense tornar a esperar la xarxa
async function pagina(e) {
	const req = e.request, copia = await caches.open(COPIA), guardada = await copia.match("./");
	if (guardada && Date.now() - trencada < 10000) { deCopia = Date.now(); return guardada; }
	// una connexió que no contesta: al cap de 4 segons, la còpia
	const massa = guardada && new Promise((si) => setTimeout(() => si(null), 4000));
	try {
		const xarxa = fetch(req);
		e.waitUntil(xarxa.then((r) => {
			if (r.ok && !r.redirected && (r.headers.get("content-type") || "").startsWith("text/html")) return desaPagina(r.clone());
		}).catch(() => {}));
		const r = await (massa ? Promise.race([xarxa, massa.then((x) => { xarxa.catch(() => {}); return x; })]) : xarxa);
		if (r && !(guardada && caiguda(r))) return r;
		deCopia = Date.now();
		return guardada;
	} catch (err) { if (guardada) { deCopia = Date.now(); return guardada; } throw err; }
}
async function fitxer(req) {
	const copia = await caches.open(COPIA), guardat = await copia.match(req, { ignoreSearch: true, ignoreVary: true });
	if (guardat && Date.now() - deCopia < 10000 && !req.headers.has("range")) return guardat;
	try {
		const xarxa = fetch(req).then((r) => { if (r.status === 200) copia.put(req.url.split("?")[0], r.clone()); return r; });
		xarxa.catch(() => {});
		// (com la pàgina: si no contesta, la còpia)
		const r = await (guardat ? Promise.race([xarxa, new Promise((si) => setTimeout(si, 4000))]) : xarxa);
		if (r && !caiguda(r)) return r;
	} catch {}
	const tros = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get("range") || "");
	if (!guardat || !tros) return guardat || Response.error();
	// els sons es demanen a trossos
	const tot = await guardat.arrayBuffer(), des = Number(tros[1]), fins = tros[2] ? Math.min(Number(tros[2]), tot.byteLength - 1) : tot.byteLength - 1;
	return new Response(tot.slice(des, fins + 1), { status: 206, headers: { "content-type": guardat.headers.get("content-type"), "content-range": `bytes ${des}-${fins}/${tot.byteLength}`, "accept-ranges": "bytes" } });
}
const ENTRADA = ["entra", "registre", "recupera", "contrasenya-nova"];
async function entrada(req) {
	const guardada = () => caches.open(COPIA).then((c) => c.match("./"));
	try { const r = await fetch(req); if (!caiguda(r) || !(await guardada())) return r; } catch {}
	return (await guardada()) ? Response.redirect(url("./")) : Response.error();
}
self.addEventListener("fetch", (e) => {
	const u = new URL(e.request.url), arrel = new URL(self.registration.scope);
	if (e.request.method !== "GET" || u.origin !== arrel.origin || !u.pathname.startsWith(arrel.pathname)) return;
	const ruta = u.pathname.slice(arrel.pathname.length);
	if (ruta.startsWith("api/") || ruta.startsWith("demo") || ruta === "privacitat" || ruta === "api") return;
	// entrar, registrar-se...: pàgines a part, que no es desen (entrada.ts). Sense xarxa, l'app diu que cal connexió
	if (ENTRADA.includes(ruta)) { if (e.request.mode === "navigate") e.respondWith(entrada(e.request)); return; }
	if (e.request.mode === "navigate") e.respondWith(pagina(e));
	else if (u.searchParams.has("v") && /\.(js|css)$/.test(ruta)) e.respondWith(codi(e.request));
	else if (/^[\w-]+\.\w+$/.test(ruta)) e.respondWith(fitxer(e.request));
});

// ---- notificació del plat que s'està escalfant ----
// La pàgina hi envia l'estat del cronòmetre ({ tipus: "crono", crono, nomesSiHiEs }); aquí es construeix la
// notificació, que en té una de sola (etiqueta "crono") i es va substituint sense fer soroll.
// Els botons (Chrome; Firefox i Safari no en tenen) pausen, continuen o aturen el plat sense obrir l'app.
const ETIQUETA = "crono";
const url = (ruta) => new URL(ruta, self.registration.scope).href;
const NOMS = { natxos: "natxos", pomodoro: "tomàquet", crispetes: "crispetes", raim: "raïm", monster: "monster" };
const dos = (n) => String(n).padStart(2, "0");
const hora = (ms) => { const d = new Date(ms); return dos(d.getHours()) + ":" + dos(d.getMinutes()); };
// "42 min", "1 h 05 min"
const temps = (ms) => { const m = Math.floor(ms / 60000); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + dos(m % 60) + " min"; };

// l'estat que dona api/timers, com el que envia la pàgina: el plat en marxa (amb el pomodoro) o el descans
// (un de temporada, fins que no s'ha desbloquejat, no diu què és)
const DE_TEMPORADA = ["raim", "monster"], esSecret = (estat, food) => DE_TEMPORADA.includes(food) && !(estat.unlocked || []).includes(food);
const cronoDe = (estat) => estat.running ? { ...estat.running, pomodoro: estat.pomodoro, secret: esSecret(estat, estat.running.food) }
	: estat.pomodoro ? { descans: true, food: estat.pomodoro.food, label: estat.pomodoro.label, pomodoro: estat.pomodoro } : null;

// avisa = el bloc o les crispetes acaben d'arribar al seu temps, o s'ha acabat el descans: aquest cop amb so
async function mostra(crono, nomesSiHiEs, avisa) {
	const obertes = await self.registration.getNotifications({ tag: ETIQUETA });
	if (!crono) { for (const n of obertes) n.close(); return; }
	// si qui la mirava l'ha tancada, només torna a sortir quan el plat canvia d'estat (pausa, continua...)
	if (nomesSiHiEs && !obertes.length) return;
	const plat = crono.secret ? "???" : NOMS[crono.food] || crono.food || "natxos";
	const p = crono.pomodoro;
	const comuns = { tag: ETIQUETA, icon: url("icona-192.png"), badge: url("insignia-96.png"), renotify: !!avisa, silent: !avisa, requireInteraction: true };
	// pomodoro en descans: fins quan; quan ja ha passat el temps, es pot tornar a escalfar
	if (crono.descans) {
		const deMes = Date.now() - p.breakEndsAt, despres = "després, bloc " + (p.done + 1) + " de " + p.blocks;
		await self.registration.showNotification("descans" + (crono.label ? " | " + crono.label : ""), {
			...comuns,
			body: (deMes < 0 ? "fins a les " + hora(p.breakEndsAt) : "+" + temps(deMes)) + " | " + despres,
			timestamp: p.breakEndsAt,
			data: { crono },
			actions: [...(deMes < 0 ? [] : [{ action: "escalfa", title: "torna a escalfar" }]), { action: "atura", title: "atura" }],
		});
		return;
	}
	const pausat = !!crono.pausedAt;
	const fet = (crono.pausedAt ?? Date.now()) - crono.startedAt - crono.pausedMs;
	// pomodoro: quin bloc és i quant en queda
	// allargat: ja ha passat del temps que tenia
	const cos = crono.overMs != null
		? (p ? "bloc " + (p.done + 1) + " de " + p.blocks + " | " : "") + temps(fet) + " (+" + temps(Math.max(0, fet - crono.overMs)) + ")"
		: crono.targetMs
		? "en queden " + temps(Math.max(0, crono.targetMs - fet) + 59_999)
		: p
		? "bloc " + (p.done + 1) + " de " + p.blocks + " | " + "en queden " + temps(Math.max(0, p.blockMs - fet) + 59_999)
		: pausat ? temps(fet) + " escalfat" : "des de les " + hora(crono.startedAt) + " | " + temps(fet);
	await self.registration.showNotification((pausat ? "en pausa: " : "escalfant ") + plat + (crono.label ? " | " + crono.label : ""), {
		...comuns,
		body: cos,
		timestamp: crono.startedAt,
		data: { crono },
		actions: [
			pausat ? { action: "continua", title: "continua" } : { action: "pausa", title: "pausa" },
			{ action: "atura", title: "atura" },
		],
	});
}

self.addEventListener("message", (e) => {
	if (e.data && e.data.tipus === "crono") e.waitUntil(mostra(e.data.crono, e.data.nomesSiHiEs, e.data.avisa));
});

// avisa les pàgines obertes perquè es tornin a carregar l'estat
async function avisaPagines() {
	for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ tipus: "crono-canviat" });
}

self.addEventListener("notificationclick", (e) => {
	const n = e.notification;
	e.waitUntil((async () => {
		const ruta = { pausa: "api/timers/pause", continua: "api/timers/resume", atura: "api/timers/stop", escalfa: "api/timers/block" }[e.action];
		if (!ruta) {
			// tocar la notificació obre l'app (o la porta al davant si ja és oberta)
			n.close();
			const finestres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
			const app = finestres.find((c) => c.url.startsWith(self.registration.scope));
			return app ? app.focus() : self.clients.openWindow(self.registration.scope);
		}
		try {
			// en aturar, l'etiqueta es manté tal com és ara al servidor (es pot haver canviat des de la pàgina)
			let cos = {};
			if (e.action === "atura") {
				const ara = await (await fetch(url("api/timers?limit=1"), { credentials: "same-origin" })).json();
				cos = { label: (ara.running && ara.running.label) || (ara.pomodoro && ara.pomodoro.label) || "" };
			}
			await fetch(url(ruta), { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(cos) });
			const estat = await (await fetch(url("api/timers?limit=1"), { credentials: "same-origin" })).json();
			await mostra(cronoDe(estat), false);
		} catch {
			n.close();
		}
		await avisaPagines();
	})());
});
