// El que cal per fer servir l'app sense internet, sense tocar la pàgina (public/js/ fa la resta):
// - les accions pendents d'enviar i la còpia de les dades ja carregades (IndexedDB, de cada compte);
// - el mateix que fan pomodoro.ts i server.ts amb el plat en marxa, per saber com està sense preguntar-ho;
// - el "guió" de la notificació de l'app d'Android: què ha de mostrar, a quina hora i amb quins botons.
//   L'app només el segueix: per canviar textos, botons o quan sona, es canvia aquí i es desplega la web.
const ForaLinia = (() => {
	const MIN_MS = 10_000;

	// ---- l'estat d'un plat: { running, pomodoro } com el dona api/timers, i { fets } ----
	// fets: els blocs, plats i descansos que s'han acabat i el servidor encara no té
	const clauDe = (e) => e.pomodoro ? e.pomodoro.clau || "s" + e.pomodoro.sessioId : e.running ? e.running.clau || "t" + e.running.id : null;

	let comptador = 0;
	const nouBloc = (p, ara) => ({ id: "b" + ++comptador, label: p.label, food: p.food, startedAt: ara, endedAt: null, pausedAt: null, pausedMs: 0, targetMs: null, overMs: null, comment: p.comment || "" });

	// quan canviarà sol (o null)
	function seguentCanvi(e) {
		const r = e.running, p = e.pomodoro;
		if (!r) return null;
		const llargada = r.targetMs ?? (p ? p.blockMs : null);
		return llargada === null || r.pausedAt || r.overMs != null ? null : r.startedAt + r.pausedMs + llargada;
	}
	// el bloc o les crispetes arriben al seu temps, i segueixen sumant. (El descans també segueix, fins que es torna a escalfar)
	const pas = (e) => { e.running.overMs = e.pomodoro ? e.pomodoro.blockMs : e.running.targetMs; };
	function descansa(e, t) {
		const p = e.pomodoro;
		if (p.breakMs > 0) {
			p.breakEndsAt = t + p.breakMs;
			e.fets.push({ clau: clauDe(e), descans: true, startedAt: t, endedAt: null });
		} else e.running = nouBloc(p, t);
	}
	// el descans que hi ha ara s'acaba (si va començar abans, el servidor ja el té, i aquí només se'n sap el final)
	function acabaDescans(e, t) {
		const clau = clauDe(e), startedAt = e.pomodoro.breakEndsAt - e.pomodoro.breakMs;
		const d = e.fets.find((f) => f.descans && f.clau === clau && f.endedAt === null);
		if (d) d.endedAt = Math.max(t, startedAt); else e.fets.push({ clau, descans: true, startedAt, endedAt: Math.max(t, startedAt) });
	}
	function avanca(e, ara) {
		for (let i = 0; i < 100; i++) {
			const t = seguentCanvi(e);
			if (t === null || t > ara) break;
			pas(e);
		}
	}

	// una acció, amb la seva hora (les mateixes que accepta sincro.ts)
	function fes(e, a) {
		const ara = a.at, r = e.running, p = e.pomodoro;
		const net = (v) => String(v ?? "").trim().slice(0, 100);
		if (a.tipus === "start") {
			if (r || p) return;
			const clau = "u" + a.uid, label = net(a.label);
			if (a.pomodoro) e.pomodoro = { blocks: a.pomodoro.blocks, blockMs: a.pomodoro.minutes * 60_000, breakMs: a.pomodoro.breakMinutes * 60_000, done: 0, label, food: a.food, breakEndsAt: null, clau };
			e.running = { ...nouBloc({ label, food: a.food }, ara), id: clau, clau, targetMs: a.minutes ? a.minutes * 60_000 : null };
			return;
		}
		if (a.clau && a.clau !== clauDe(e)) return;
		if (a.tipus === "stop") {
			const clau = clauDe(e);
			if (p && !r) acabaDescans(e, ara);
			if (r) {
				// (un plat que s'havia aturat i continua: el temps que ja tenia és a la seva sessió)
				const fi = (r.pausedAt ?? ara) - r.pausedMs - (r.previMs || 0), solta = !p && r.sessioId;
				if (fi - r.startedAt >= MIN_MS) e.fets.push({ clau: solta ? "s" + r.sessioId : clau, solta: !!solta, segueix: r.previMs ? 1 : 0, id: r.id, label: a.label === undefined ? r.label : net(a.label), food: r.food, startedAt: r.startedAt, endedAt: fi, sessio: !!p || !!solta });
			}
			e.running = e.pomodoro = null;
		}
		else if (a.tipus === "pause") { if (r && !r.pausedAt) r.pausedAt = ara; }
		else if (a.tipus === "resume") { if (r && r.pausedAt) { r.pausedMs += Math.max(0, ara - r.pausedAt); r.pausedAt = null; } }
		else if (a.tipus === "label") { if (r) r.label = net(a.label); if (p) p.label = net(a.label); }
		else if (a.tipus === "break" && p && r && r.overMs != null && p.done + 1 < p.blocks) {
			e.fets.push({ clau: clauDe(e), id: r.id, label: r.label, food: r.food, startedAt: r.startedAt, endedAt: (r.pausedAt ?? ara) - r.pausedMs - (r.previMs || 0), segueix: r.previMs ? 1 : 0, sessio: true });
			e.running = null;
			p.done++;
			p.label = r.label;
			descansa(e, ara);
		}
		else if (a.tipus === "block" && p && !r) {
			acabaDescans(e, ara);
			p.breakEndsAt = null;
			e.running = nouBloc(p, ara);
		}
	}

	const copia = (x) => JSON.parse(JSON.stringify(x));
	const estatDe = (dades) => ({ running: copia(dades.running ?? null), pomodoro: copia(dades.pomodoro ?? null), fets: [] });
	function repeteix(dades, accions, ara) {
		const e = estatDe(dades);
		for (const a of accions) { avanca(e, a.at); fes(e, a); }
		avanca(e, ara);
		return e;
	}

	// ---- les dades de api/timers i api/timers/all amb els canvis pendents a sobre ----
	function aplica(dades, tots, accions, ara) {
		const e = repeteix(dades, accions, ara);
		let recent = copia(dades.recent), llista = copia(tots), last = copia(dades.last), total = dades.total, totalMs = dades.totalMs;
		const tempsDe = (t) => t.ms ?? t.endedAt - t.startedAt;
		// els que s'han acabat aquí: cada plat sol, i els blocs de cada pomodoro junts
		const sessions = new Map();
		for (const f of e.fets) {
			if (!f.descans) llista.push({ id: f.id, sessioId: !f.sessio ? null : f.clau[0] === "s" ? Number(f.clau.slice(1)) : f.clau, label: f.label, food: f.food, startedAt: f.startedAt, endedAt: f.endedAt });
			if (!f.descans && !f.sessio) { recent.push({ id: f.id, sessio: 0, label: f.label, food: f.food, startedAt: f.startedAt, endedAt: f.endedAt, ms: f.endedAt - f.startedAt, comment: "", rating: null, pendent: true }); total++; totalMs += f.endedAt - f.startedAt; continue; }
			let s = sessions.get(f.clau) || recent.find((t) => t.sessio && "s" + t.id === f.clau);
			if (!s) { if (f.descans) continue; s = { id: f.clau, sessio: 1, label: f.label, food: f.food, startedAt: f.startedAt, endedAt: f.endedAt, ms: 0, comment: "", rating: null, fil: [], blocks: f.solta ? 0 : null }; recent.push(s); total++; }
			sessions.set(f.clau, s);
			s.pendent = true;
			// (el descans que encara dura, fins ara; el que ja tenia el servidor, amb el final)
			const fi = Math.min(f.endedAt ?? ara, Math.max(ara, f.startedAt)), ja = f.descans && s.fil.find((x) => x.tipus === "descans" && x.startedAt === f.startedAt);
			if (ja) ja.endedAt = fi;
			else s.fil.push({ id: f.id, tipus: f.descans ? "descans" : "bloc", startedAt: f.startedAt, endedAt: fi, segueix: f.segueix || 0 });
			if (f.solta) s.startedAt = f.startedAt;
			if (!f.descans) { s.endedAt = f.endedAt; s.label = f.label; s.ms += f.endedAt - f.startedAt; totalMs += f.endedAt - f.startedAt; }
		}
		for (const t of recent) if (!last || t.startedAt >= last.startedAt) last = t;
		// editar, comentar, valorar i esborrar
		for (const a of accions) {
			const m = a.tipus === "item" && /^\/api\/(timers|sessions)\/([\w-]+)\/(\w+)$/.exec(a.ruta);
			if (!m) continue;
			// (un plat que encara és només aquí es diu "u...", i pot ser un plat sol o una sessió)
			const id = m[2], nou = id[0] === "u", sessio = m[1] === "sessions";
			const es = (t) => !!t && String(t.id) === id && (nou || !!t.sessio === sessio);
			const delPlat = (t) => String(t.sessioId) === id && (nou || sessio) || String(t.id) === id && !sessio;
			if (m[3] === "delete") {
				const vell = recent.find(es);
				if (vell) { total--; totalMs -= tempsDe(vell); }
				recent = recent.filter((t) => !es(t)); llista = llista.filter((t) => !delPlat(t));
				if (es(last)) last = recent.reduce((x, t) => !x || t.startedAt > x.startedAt ? t : x, null);
				continue;
			}
			// (d'una sessió, l'etiqueta i l'inici i el temps dels blocs i descansos que s'han tocat)
			const { blocks = [], descansos = [], ...cos } = a.cos;
			const fiDe = (x) => {
				const b = (x.tipus === "descans" ? descansos : blocks).find((y) => y.id === x.id);
				if (b) { const ms = b.ms ?? x.endedAt - x.startedAt; x.startedAt = b.startedAt ?? x.startedAt; x.endedAt = x.startedAt + ms; }
			};
			for (const t of new Set([...recent, last])) if (es(t)) {
				const abans = tempsDe(t);
				Object.assign(t, cos);
				if (m[3] !== "edit") continue;
				const blocs = t.sessio ? t.fil.filter((f) => f.tipus === "bloc") : [];
				if (t.sessio) t.fil.forEach(fiDe);
				if (blocs.length) { t.startedAt = Math[t.blocks === 0 ? "max" : "min"](...blocs.map((f) => f.startedAt)); t.endedAt = Math.max(...blocs.map((f) => f.endedAt)); }
				t.ms = t.sessio ? blocs.reduce((s, f) => s + f.endedAt - f.startedAt, 0) : t.endedAt - t.startedAt;
				totalMs += t.ms - abans;
			}
			if (m[3] === "edit") for (const t of llista) if (delPlat(t)) { Object.assign(t, cos); fiDe(t); }
			if (m[3] === "rating") for (const t of llista) if (delPlat(t)) t.rating = cos.rating;
			if (e.running && !sessio && String(e.running.id) === id) Object.assign(e.running, cos);
			// el comentari d'un pomodoro en marxa és de tota la sessió
			if (m[3] === "comment" && e.pomodoro && clauDe(e) === (nou ? id : "s" + id) && (nou || sessio)) for (const x of [e.running, e.pomodoro]) if (x) Object.assign(x, cos);
		}
		llista.sort((a, b) => a.startedAt - b.startedAt);
		const unlocked = [...new Set([...(dades.unlocked || []), ...e.fets.filter((f) => !f.descans).map((f) => f.food)])];
		const rebost = { ...(dades.rebost || {}) };
		for (const f of e.fets) if (!f.descans && !rebost[f.food]) rebost[f.food] = f.startedAt;
		return { dades: { running: e.running, pomodoro: e.pomodoro, recent, last, total, totalMs, unlocked, rebost, nevera: dades.nevera }, tots: llista };
	}

	// ---- el guió de la notificació de l'app d'Android ----
	// Una llista de fases, cadascuna amb l'hora en què comença. L'app mostra la que toca i posa una alarma per a la
	// següent, encara que estigui tancada. rellotge: "amunt" (des de `base`), "avall" (fins a `base`) o cap.
	// Els botons tornen tal qual, amb l'hora en què s'han premut (`efecte` és el que l'app fa de seguida, mentre
	// la pàgina no contesta: res, congela el rellotge o treu la notificació).
	// barra: quant dura cada tros (els blocs i els descansos, o el temporitzador), quant n'hi ha de fet quan comença la
	// fase i si corre. L'app la fa avançar; els natxos no en tenen, perquè no se sap quan s'acabaran.
	const NOMS = { natxos: "natxos", pomodoro: "tomàquet", crispetes: "crispetes", raim: "raïm", monster: "monster" };
	function guio(dades, ara) {
		const e = estatDe(dades), fases = [];
		avanca(e, ara);
		let so = null;
		for (let i = 0, t = ara; i < 40; i++) {
			const r = e.running, p = e.pomodoro, clau = clauDe(e);
			const canvi = seguentCanvi(e);
			const nom = (f) => (dades.secrets || []).includes(f) ? "???" : NOMS[f] || f, trossos = p ? Array.from({ length: p.blocks }, (_, j) => j && p.breakMs > 0 ? [p.breakMs, p.blockMs] : [p.blockMs]).flat() : r && r.targetMs != null ? [r.targetMs] : null;
			const abansDelBloc = p ? p.done * (p.blockMs + p.breakMs) : 0, // (mai negativa: si el rellotge del mòbil va una mica endarrerit, el plat encara "no ha començat", i l'app no en vol el guió)
				barra = (fet, corre) => (trossos ? { trossos, fet: Math.max(0, Math.round(fet)), corre } : null);
			const bloc = p ? "bloc " + (p.done + 1) + " de " + p.blocks : "", canviaSol = !!p || (r && r.targetMs != null);
			const b = (accio, text, efecte, c = clau) => ({ id: accio + "|" + c, text, efecte });
			const atura = b("stop", "atura", "treu");
			const f = { des: t, so, viva: true, rellotge: null, base: 0, text: "", canal: so ? "final" : "marxa" };
			if (r) {
				const inici = r.startedAt + r.pausedMs;
				f.clau = clau + (p ? "." + p.done : "") + (r.pausedAt ? "p" + r.pausedAt : "r" + inici) + (r.overMs != null ? "+" : "") + r.label;
				// el títol és el que s'està fent (l'etiqueta); a sota, el plat (que també és al dibuix) o la pausa, amb les parts separades com a la resta de l'app
				const titol = r.label || nom(r.food), sota = [r.label && nom(r.food), bloc];
				const parts = (...x) => x.filter(Boolean).join(" | ");
				const quedat = (temps) => parts("en pausa", r.overMs != null ? temps + " de més" : canviaSol ? "queden " + temps : temps, bloc);
				// el que es veu en continuar: el mateix que escalfant, perquè l'app ho posi de seguida (`repren`) sense esperar la pàgina
				const textMarxa = parts(...sota, r.overMs != null && "temps de més") || "escalfant";
				const reprendre = { ...b("resume", "continua", "res"), repren: true };
				const congelat = { titol, text: quedat("{t}"), botons: [reprendre, atura] };
				const botonsMarxa = [{ ...b("pause", "pausa", "congela"), congelat }, ...(p && r.overMs != null && p.done + 1 < p.blocks ? [b("break", p.breakMs > 0 ? "descans" : "bloc següent", "res")] : []), atura];
				if (r.pausedAt) {
					const fet = r.pausedAt - inici, llargada = r.targetMs ?? (p ? p.blockMs : null);
					const s = Math.max(0, Math.floor((r.overMs != null ? fet - r.overMs : llargada != null ? llargada - fet : fet) / 1000));
					const dos = (n) => String(n).padStart(2, "0");
					f.titol = titol;
					f.barra = barra(abansDelBloc + Math.min(fet, llargada ?? fet), false);
					f.text = quedat((s >= 3600 ? Math.floor(s / 3600) + ":" + dos(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ":" + dos(s % 60));
					f.viva = false;
					f.botons = [reprendre, atura];
					// ms: el que mostrava el rellotge quan es va aturar (el que en quedava, o el que portava)
					const avall = canviaSol && r.overMs == null;
					f.abans = { titol, text: textMarxa, botons: botonsMarxa, rellotge: avall ? "avall" : "amunt", ms: Math.max(0, avall ? llargada - fet : fet - (r.overMs ?? 0)) };
				} else {
					f.titol = titol;
					f.text = textMarxa;
					f.barra = barra(canvi !== null ? abansDelBloc + (p ? p.blockMs : r.targetMs) - (canvi - t) : abansDelBloc + (p ? p.blockMs : r.targetMs ?? 0), canvi !== null);
					f.rellotge = canvi === null ? "amunt" : "avall";
					f.base = canvi ?? inici + (r.overMs ?? 0);
					f.botons = botonsMarxa;
				}
			} else if (p) {
				// el descans: compte enrere i, quan ha passat el temps, segueix fins que es torna a escalfar
				const passat = t >= p.breakEndsAt;
				f.clau = clau + ".d" + p.breakEndsAt + (passat ? "+" : "");
				f.titol = "descans";
				f.que = p.label || nom(p.food);   // el que dirà l'avís si s'atura ara
				f.text = ["després, " + bloc, passat && "temps de més", p.label].filter(Boolean).join(" | ");
				f.barra = barra(abansDelBloc - (passat ? 0 : p.breakEndsAt - t), !passat);
				f.rellotge = passat ? "amunt" : "avall";
				f.base = p.breakEndsAt;
				f.botons = [...(passat ? [b("block", "escalfa", "res")] : []), atura];
			} else break;
			f.fixa = true;
			fases.push(f);
			// el so amb què comença la fase següent: pips llargs (s'acaba el temps) o ding (s'acaba el descans)
			if (!r && t < p.breakEndsAt) { so = "ding"; t = p.breakEndsAt; continue; }
			if (canvi === null) break;
			so = "acabat";
			pas(e);
			t = canvi;
		}
		return fases;
	}

	// ---- IndexedDB ----
	let obrint = null;
	const obre = () => obrint ??= new Promise((si, no) => {
		const o = indexedDB.open("reheated-nachos", 1);
		o.onupgradeneeded = () => { o.result.createObjectStore("accions", { keyPath: "n", autoIncrement: true }); o.result.createObjectStore("copies"); };
		o.onsuccess = () => si(o.result);
		o.onerror = () => { obrint = null; no(o.error); };
	});
	async function amb(magatzem, mode, f) {
		const db = await obre();
		return new Promise((si, no) => {
			const t = db.transaction(magatzem, mode), r = f(t.objectStore(magatzem));
			t.oncomplete = () => si(r && r.result);
			t.onerror = t.onabort = () => no(t.error);
		});
	}
	// si el navegador no deixa fer servir IndexedDB, les accions es queden a la memòria: tot va igual, però sense connexió no es conserven
	let memoria = null, n = 0;
	const o = (f, sino) => async (...a) => { if (!memoria) try { return await f(...a); } catch { memoria = []; } return sino(...a); };
	const accions = o(async (userId) => (await amb("accions", "readonly", (m) => m.getAll())).filter((a) => a.de === userId), (userId) => memoria.filter((a) => a.de === userId));
	const treu = o((ns) => amb("accions", "readwrite", (m) => { for (const x of ns) m.delete(x); }), (ns) => { memoria = memoria.filter((a) => !ns.includes(a.n)); });
	return {
		fes, avanca, repeteix, aplica, guio, clauDe, estatDe,
		// les accions pendents d'un compte, en ordre
		accions, treu,
		afegeix: o((a) => amb("accions", "readwrite", (m) => m.add(a)), (a) => { memoria.push({ ...a, n: ++n }); }),
		// les còpies de les dades (només d'un compte alhora)
		desa: o((clau, valor) => amb("copies", "readwrite", (m) => m.put(valor, clau)), () => {}),
		llegeix: o((clau) => amb("copies", "readonly", (m) => m.get(clau)), () => undefined),
		oblidaCopies: o(() => amb("copies", "readwrite", (m) => m.clear()), () => {}),
	};
})();
if (typeof module !== "undefined") module.exports = ForaLinia;
