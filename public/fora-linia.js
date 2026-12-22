// El que cal per fer servir l'app sense internet, sense tocar la pàgina (index.html fa la resta):
// - les accions pendents d'enviar i la còpia de les dades ja carregades (IndexedDB, de cada compte);
// - el mateix que fan pomodoro.ts i server.ts amb el plat en marxa, per saber com està sense preguntar-ho;
// - el "guió" de la notificació de l'app d'Android: què ha de mostrar, a quina hora i amb quins botons.
//   L'app només el segueix: per canviar textos, botons o quan sona, es canvia aquí i es desplega la web.
const ForaLinia = (() => {
	const MIN_MS = 10_000, SEGUEIX_MS = 30 * 60_000;

	// ---- l'estat d'un plat: { running, pomodoro, goOn } com el dona api/timers, i { fets, reoberts } ----
	// fets: els blocs, plats i descansos que s'han acabat i el servidor encara no té
	const clauDe = (e) => e.pomodoro ? e.pomodoro.clau || "s" + e.pomodoro.sessioId : e.running ? e.running.clau || "t" + e.running.id : null;

	// s'acaba sol: es desa amb el temps just i es podrà continuar
	function acaba(e, llargada, fi) {
		const r = e.running, p = e.pomodoro, clau = clauDe(e);
		e.fets.push({ clau, id: r.id, label: r.label, food: r.food, startedAt: r.startedAt, endedAt: r.startedAt + llargada, sessio: !!p });
		e.goOn = { since: fi, until: fi + SEGUEIX_MS, food: r.food, clau, plat: { id: r.id, label: r.label, startedAt: r.startedAt, lengthMs: llargada },
			serie: p ? { blocks: p.blocks, blockMs: p.blockMs, breakMs: p.breakMs, sessioId: p.sessioId, clau: p.clau } : null };
		e.running = null;
	}
	let comptador = 0;
	const nouBloc = (p, ara) => ({ id: "b" + ++comptador, label: p.label, food: p.food, startedAt: ara, endedAt: null, pausedAt: null, pausedMs: 0, targetMs: null, overMs: null, comment: "" });

	// quan canviarà sol (o null)
	function seguentCanvi(e) {
		const r = e.running, p = e.pomodoro;
		if (!r) return p ? p.breakEndsAt : null;
		const llargada = r.targetMs ?? (p ? p.blockMs : null);
		return llargada === null || r.pausedAt || r.overMs != null ? null : r.startedAt + r.pausedMs + llargada;
	}
	// un sol pas: el bloc que s'acaba o el descans que s'acaba
	function pas(e, t) {
		const p = e.pomodoro;
		if (!e.running) { e.goOn = null; e.running = nouBloc(p, t); p.breakEndsAt = null; return; }
		if (!p) return acaba(e, e.running.targetMs, t);
		p.label = e.running.label;
		acaba(e, p.blockMs, t);
		p.done++;
		if (p.done >= p.blocks) { e.pomodoro = null; return; }
		descansa(e, t);
	}
	function descansa(e, t) {
		const p = e.pomodoro;
		if (p.breakMs > 0) {
			p.breakEndsAt = t + p.breakMs;
			if (e.goOn) e.goOn.until = p.breakEndsAt;
			e.fets.push({ clau: clauDe(e), descans: true, startedAt: t, endedAt: p.breakEndsAt });
		} else { e.goOn = null; e.running = nouBloc(p, t); }
	}
	function avanca(e, ara) {
		for (let i = 0; i < 100; i++) {
			const t = seguentCanvi(e);
			if (t === null || t > ara) break;
			pas(e, t);
		}
		if (e.goOn && ara >= e.goOn.until) e.goOn = null;
	}

	// una acció, amb la seva hora (les mateixes que accepta sincro.ts)
	function fes(e, a) {
		const ara = a.at, r = e.running, p = e.pomodoro;
		const net = (v) => String(v ?? "").trim().slice(0, 100);
		if (a.tipus === "start") {
			if (r || p) return;
			const clau = "u" + a.uid, label = net(a.label);
			e.goOn = null;
			if (a.pomodoro) e.pomodoro = { blocks: a.pomodoro.blocks, blockMs: a.pomodoro.minutes * 60_000, breakMs: a.pomodoro.breakMinutes * 60_000, done: 0, label, food: a.food, breakEndsAt: null, clau };
			e.running = { ...nouBloc({ label, food: a.food }, ara), id: clau, clau, targetMs: a.minutes ? a.minutes * 60_000 : null };
			return;
		}
		if (a.clau && a.clau !== (a.tipus === "go-on" ? e.goOn && e.goOn.clau : clauDe(e))) return;
		if (a.tipus === "stop") {
			const clau = clauDe(e);
			if (p) for (const d of e.fets) if (d.descans && d.clau === clau && d.endedAt > ara) d.endedAt = ara;
			if (r) {
				const fi = (r.pausedAt ?? ara) - r.pausedMs;
				if (fi - r.startedAt >= MIN_MS) e.fets.push({ clau, id: r.id, label: a.label === undefined ? r.label : net(a.label), food: r.food, startedAt: r.startedAt, endedAt: fi, sessio: !!p });
			}
			e.running = e.pomodoro = e.goOn = null;
		}
		else if (a.tipus === "pause") { if (r && !r.pausedAt) r.pausedAt = ara; }
		else if (a.tipus === "resume") { if (r && r.pausedAt) { r.pausedMs += Math.max(0, ara - r.pausedAt); r.pausedAt = null; } }
		else if (a.tipus === "label") { if (r) r.label = net(a.label); if (p) p.label = net(a.label); }
		else if (a.tipus === "go-on") {
			const g = e.goOn;
			if (!g || r) return;
			// el bloc torna a estar en marxa: ni ell ni el descans que venia no s'han acabat
			const i = e.fets.findIndex((f) => !f.descans && f.id === g.plat.id);
			if (i >= 0) e.fets.splice(i, 1); else e.reoberts.push(g.plat);
			e.fets = e.fets.filter((f) => !(f.descans && f.clau === g.clau && f.startedAt >= g.since));
			if (p) { p.done--; p.breakEndsAt = null; }
			else if (g.serie) e.pomodoro = { ...g.serie, done: g.serie.blocks - 1, label: g.plat.label, food: g.food, breakEndsAt: null };
			e.running = { ...nouBloc({ label: g.plat.label, food: g.food }, g.plat.startedAt), id: g.plat.id, clau: g.serie ? undefined : g.clau,
				pausedMs: g.since - g.plat.startedAt - g.plat.lengthMs, targetMs: g.serie ? null : g.plat.lengthMs, overMs: g.plat.lengthMs };
			e.goOn = null;
		}
		else if (a.tipus === "break" && p && r && r.overMs != null && p.done + 1 < p.blocks) {
			e.fets.push({ clau: clauDe(e), id: r.id, label: r.label, food: r.food, startedAt: r.startedAt, endedAt: (r.pausedAt ?? ara) - r.pausedMs, sessio: true });
			e.running = null;
			p.done++;
			p.label = r.label;
			descansa(e, ara);
		}
	}

	const copia = (x) => JSON.parse(JSON.stringify(x));
	const estatDe = (dades) => ({ running: copia(dades.running ?? null), pomodoro: copia(dades.pomodoro ?? null), goOn: copia(dades.goOn ?? null), fets: [], reoberts: [] });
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
		// els que s'han tornat a obrir ja no són acabats
		for (const g of e.reoberts) {
			llista = llista.filter((t) => t.id !== g.id);
			for (const t of recent) if (t.sessio && t.fil.some((f) => f.tipus === "bloc" && f.startedAt === g.startedAt)) {
				t.fil = t.fil.filter((f) => f.startedAt < g.startedAt);
				t.ms = t.fil.filter((f) => f.tipus === "bloc").reduce((s, f) => s + f.endedAt - f.startedAt, 0);
			}
			recent = recent.filter((t) => t.sessio ? t.fil.length > 0 : t.id !== g.id);
		}
		// els que s'han acabat aquí: cada plat sol, i els blocs de cada pomodoro junts
		const sessions = new Map();
		for (const f of e.fets) {
			if (!f.descans) llista.push({ id: f.id, sessioId: !f.sessio ? null : f.clau[0] === "s" ? Number(f.clau.slice(1)) : f.clau, label: f.label, food: f.food, startedAt: f.startedAt, endedAt: f.endedAt });
			if (!f.descans && !f.sessio) { recent.push({ id: f.id, sessio: 0, label: f.label, food: f.food, startedAt: f.startedAt, endedAt: f.endedAt, ms: f.endedAt - f.startedAt, comment: "", rating: null, pendent: true }); total++; totalMs += f.endedAt - f.startedAt; continue; }
			let s = sessions.get(f.clau) || recent.find((t) => t.sessio && "s" + t.id === f.clau);
			if (!s) { if (f.descans) continue; s = { id: f.clau, sessio: 1, label: f.label, food: f.food, startedAt: f.startedAt, endedAt: f.endedAt, ms: 0, comment: "", rating: null, fil: [], blocks: null }; recent.push(s); total++; }
			sessions.set(f.clau, s);
			s.pendent = true;
			s.fil.push({ tipus: f.descans ? "descans" : "bloc", startedAt: f.startedAt, endedAt: Math.min(f.endedAt, Math.max(ara, f.startedAt)) });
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
			for (const t of [...recent, last]) if (es(t)) { Object.assign(t, a.cos); if (m[3] === "edit" && !t.sessio) t.ms = t.endedAt - t.startedAt; }
			if (m[3] === "edit") for (const t of llista) if (delPlat(t)) Object.assign(t, a.cos);
			if (e.running && !sessio && String(e.running.id) === id) Object.assign(e.running, a.cos);
		}
		llista.sort((a, b) => a.startedAt - b.startedAt);
		const unlocked = [...new Set([...(dades.unlocked || []), ...e.fets.filter((f) => !f.descans).map((f) => f.food)])];
		return { dades: { running: e.running, pomodoro: e.pomodoro, goOn: e.goOn, recent, last, total, totalMs, unlocked }, tots: llista };
	}

	// ---- el guió de la notificació de l'app d'Android ----
	// Una llista de fases, cadascuna amb l'hora en què comença. L'app mostra la que toca i posa una alarma per a la
	// següent, encara que estigui tancada. rellotge: "amunt" (des de `base`), "avall" (fins a `base`) o cap.
	// Els botons tornen tal qual, amb l'hora en què s'han premut (`efecte` és el que l'app fa de seguida, mentre
	// la pàgina no contesta: res, congela el rellotge o treu la notificació).
	const NOMS = { natxos: "natxos", pomodoro: "tomàquet", crispetes: "crispetes" };
	// amagada: la pàgina no es veu; l'avís que s'ha acabat s'hi queda (si es veu, ja ho diu ella)
	function guio(dades, ara, amagada) {
		const e = estatDe(dades), fases = [];
		avanca(e, ara);
		let so = null;
		for (let i = 0, t = ara; i < 40; i++) {
			const r = e.running, p = e.pomodoro, g = e.goOn, clau = clauDe(e);
			const canvi = seguentCanvi(e);
			const nom = (f) => NOMS[f] || f, ambEtiqueta = (text, etiqueta) => text + (etiqueta ? " | " + etiqueta : "");
			const bloc = p ? "bloc " + (p.done + 1) + " de " + p.blocks : "";
			const b = (accio, text, efecte, c = clau) => ({ id: accio + "|" + c, text, efecte });
			const atura = b("stop", "atura", "treu"), segueix = g ? [b("go-on", "segueix escalfant", "res", g.clau)] : [];
			const f = { des: t, so, viva: true, rellotge: null, base: 0, text: "", canal: so ? "final" : "marxa" };
			if (r) {
				const inici = r.startedAt + r.pausedMs;
				f.clau = clau + (p ? "." + p.done : "") + (r.pausedAt ? "p" + r.pausedAt : "r" + inici) + (r.overMs != null ? "+" : "") + r.label;
				if (r.pausedAt) {
					const fet = r.pausedAt - inici, llargada = r.targetMs ?? (p ? p.blockMs : null);
					const s = Math.max(0, Math.floor((r.overMs != null ? fet - r.overMs : llargada != null ? llargada - fet : fet) / 1000));
					const dos = (n) => String(n).padStart(2, "0");
					f.titol = ambEtiqueta("en pausa: " + nom(r.food), r.label);
					f.text = (bloc ? bloc + " | " : "") + (r.overMs != null ? "+" : "") + (s >= 3600 ? Math.floor(s / 3600) + ":" + dos(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ":" + dos(s % 60);
					f.viva = false;
					f.botons = [b("resume", "continua", "res"), atura];
				} else {
					f.titol = ambEtiqueta("escalfant " + nom(r.food), r.label);
					f.text = [bloc, r.overMs != null ? "temps de més" : ""].filter(Boolean).join(" | ");
					f.rellotge = canvi === null ? "amunt" : "avall";
					f.base = canvi ?? inici + (r.overMs ?? 0);
					// en congelar-se, l'app mostra de seguida aquest títol i aquests botons
					const congelat = { titol: ambEtiqueta("en pausa: " + nom(r.food), r.label), botons: [b("resume", "continua", "res"), atura] };
					f.botons = [{ ...b("pause", "pausa", "congela"), congelat }, ...(p && r.overMs != null && p.done + 1 < p.blocks ? [b("break", "descans", "res")] : []), atura];
				}
			} else if (p) {
				f.clau = clau + ".d" + p.breakEndsAt;
				f.titol = ambEtiqueta("descans", p.label);
				f.text = "després, " + bloc;
				f.rellotge = "avall";
				f.base = p.breakEndsAt;
				f.botons = [...segueix, atura];
			} else {
				// s'ha acabat: l'avís es queda mentre es pot continuar, i es pot treure
				if (g && (i > 0 || amagada)) fases.push({ ...f, des: g.since, clau: g.clau + ".fi" + g.since, titol: ambEtiqueta(nom(g.food) + (g.food === "crispetes" ? " fetes" : g.food === "pomodoro" ? " fet" : ""), g.plat.label), text: "", viva: false, fixa: false, botons: segueix, fins: g.until });
				break;
			}
			f.fixa = true;
			fases.push(f);
			if (canvi === null) break;
			// el so amb què comença la fase següent: pips llargs (s'acaba el temps) o ding (s'acaba el descans)
			so = r ? "acabat" : "ding";
			pas(e, canvi);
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
