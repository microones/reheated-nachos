// Service worker: perquè l'app es pugui instal·lar i per a la notificació del plat en marxa.
// No desa res: totes les peticions van a la xarxa com sempre, així mai no es veuen dades velles.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});

// ---- notificació del plat que s'està escalfant ----
// La pàgina hi envia l'estat del cronòmetre ({ tipus: "crono", crono, nomesSiHiEs }); aquí es construeix la
// notificació, que en té una de sola (etiqueta "crono") i es va substituint sense fer soroll.
// Els botons (Chrome; Firefox i Safari no en tenen) pausen, continuen o aturen el plat sense obrir l'app.
const ETIQUETA = "crono";
const url = (ruta) => new URL(ruta, self.registration.scope).href;
const NOMS = { natxos: "natxos", pomodoro: "tomàquet", crispetes: "crispetes" };
const dos = (n) => String(n).padStart(2, "0");
const hora = (ms) => { const d = new Date(ms); return dos(d.getHours()) + ":" + dos(d.getMinutes()); };
// "42 min", "1 h 05 min"
const temps = (ms) => { const m = Math.floor(ms / 60000); return m < 60 ? m + " min" : Math.floor(m / 60) + " h " + dos(m % 60) + " min"; };

// l'estat que dona api/timers, com el que envia la pàgina: el plat en marxa (amb el pomodoro) o el descans
const cronoDe = (estat) => estat.running ? { ...estat.running, pomodoro: estat.pomodoro }
	: estat.pomodoro ? { descans: true, food: estat.pomodoro.food, label: estat.pomodoro.label, pomodoro: estat.pomodoro } : null;

// avisa = en un pomodoro, s'acaba de passar d'un bloc al descans o al revés: aquest cop amb so
async function mostra(crono, nomesSiHiEs, avisa) {
	const obertes = await self.registration.getNotifications({ tag: ETIQUETA });
	if (!crono) { for (const n of obertes) n.close(); return; }
	// si qui la mirava l'ha tancada, només torna a sortir quan el plat canvia d'estat (pausa, continua...)
	if (nomesSiHiEs && !obertes.length) return;
	const plat = NOMS[crono.food] || crono.food || "natxos";
	const p = crono.pomodoro;
	const comuns = { tag: ETIQUETA, icon: url("icona-192.png"), badge: url("insignia-96.png"), renotify: !!avisa, silent: !avisa, requireInteraction: true };
	// les crispetes s'han acabat soles (el temporitzador ha arribat a zero)
	if (crono.fetes) {
		await self.registration.showNotification(plat + " fetes" + (crono.label ? " | " + crono.label : ""), {
			...comuns, requireInteraction: false, body: temps(crono.targetMs), data: { crono },
			actions: [{ action: "segueix", title: "segueix escalfant" }],
		});
		return;
	}
	// pomodoro en descans: quan torna a començar; només es pot aturar
	if (crono.descans) {
		await self.registration.showNotification("descans" + (crono.label ? " | " + crono.label : ""), {
			...comuns,
			body: "el bloc " + (p.done + 1) + " de " + p.blocks + " comença a les " + hora(p.breakEndsAt),
			timestamp: p.breakEndsAt,
			data: { crono },
			actions: [{ action: "segueix", title: "segueix escalfant" }, { action: "atura", title: "atura" }],
		});
		return;
	}
	const pausat = !!crono.pausedAt;
	const fet = (crono.pausedAt ?? Date.now()) - crono.startedAt - crono.pausedMs;
	// pomodoro: quin bloc és i quant en queda
	// allargat: ja ha passat del temps que tenia
	const cos = crono.overMs != null
		? (p ? "bloc " + (p.done + 1) + " de " + p.blocks + " | " : "") + (pausat ? "en pausa, " : "") + temps(fet) + " (+" + temps(Math.max(0, fet - crono.overMs)) + ")"
		: crono.targetMs
		? (pausat ? "en pausa, " : "") + "en queden " + temps(Math.max(0, crono.targetMs - fet) + 59_999)
		: p
		? "bloc " + (p.done + 1) + " de " + p.blocks + " | " + (pausat ? "en pausa, " : "") + "en queden " + temps(Math.max(0, p.blockMs - fet) + 59_999)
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
		const ruta = { pausa: "api/timers/pause", continua: "api/timers/resume", atura: "api/timers/stop", segueix: "api/timers/go-on" }[e.action];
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
