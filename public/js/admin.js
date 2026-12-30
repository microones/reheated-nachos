// El panell d'admin (/app/admin): el servidor no la serveix a qui no és admin, i cada petició ho torna a comprovar (admin.ts)

// A l'esquerra (al mòbil, a dalt) els apartats, cadascun a #<nom>; a sobre, una barra que troba persones, apartats i accions
// escrivint. Tot el que ensenya ho demana d'un cop, i es torna a pintar sencer després de cada canvi.
const carregaAdmin = (() => {
	const e = (tag, props, ...fills) => el(tag, props || {}, ...fills.flat(9).filter((f) => f !== null && f !== undefined && f !== false && f !== ""));
	const st = { sel: null, filtre: "tots", cerca: "", ordre: "weekMs", grafica: "actius", quants: 30, crea: false, contrasenya: null, invitacio: null, brut: false };
	let P = null, usuaris = [], sessions = null;   // el que ha dit el servidor
	const DIA = 86_400_000;
	const nu = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
	const n = (x) => x.toLocaleString("ca", { useGrouping: "always" });
	const quants = (x, un, uns) => n(x) + " " + (x === 1 ? un : uns);
	// "avui", "ahir", "fa 3 dies", o la data si fa més d'un mes
	function fa(ms) {
		if (!ms) return "—";
		const avui = new Date(); avui.setHours(0, 0, 0, 0);
		const dies = Math.ceil((avui - ms) / DIA);
		return dies <= 0 ? "avui" : dies === 1 ? "ahir" : dies < 31 ? "fa " + dies + " dies" : new Date(ms).toLocaleDateString("ca", { day: "numeric", month: "short", year: "numeric" });
	}
	const mida = (b) => (b < 1e6 ? Math.max(1, Math.round(b / 1e3)) + " KB" : (b / 1e6).toLocaleString("ca", { maximumFractionDigits: 1 }) + " MB");
	const lapse = (ms) => { const h = Math.floor(ms / 3_600_000); return h < 48 ? hm(ms) : Math.floor(h / 24) + " dies"; };

	// ---- demanar i canviar ----
	let espera;
	function diu(text, malament) {
		const t = $("diu-admin");
		t.textContent = text; t.classList.toggle("falla", !!malament); t.hidden = false;
		clearTimeout(espera); espera = setTimeout(() => { t.hidden = true; }, malament ? 7000 : 3000);
	}
	async function demana() {
		[P, usuaris] = await Promise.all([api("api/admin/panel"), api("api/admin/users")]);
		if (st.sel && !usuaris.some((u) => u.id === st.sel)) st.sel = null;
		if (st.sel) sessions = await api("api/admin/users/" + st.sel + "/sessions");
	}
	// una acció: la fa, ho torna a demanar tot i ho pinta. Retorna la resposta (o null si ha fallat)
	let fent = false;
	async function fes(ruta, cos, diuen) {
		if (fent) return null;
		fent = true;
		try {
			const r = await api("api/admin/" + ruta, cos || {});
			await demana();
			st.brut = false;
			if (diuen) diu(diuen);
			return r;
		} catch (err) { diu(err.message, true); return null; }
		finally { fent = false; pinta(); }
	}
	const segur = (text, f) => { if (confirm(text)) return f(); };

	// ---- peces ----
	const bo = (text, onclick, cls) => e("button", { type: "button", className: cls || "", onclick }, text);
	const en = (text, onclick, cls) => bo(text, onclick, "enllac " + (cls || ""));
	const bloc = (titol, ...cos) => e("section", { className: "bloc-admin" }, e("h3", {}, titol), ...cos);
	const fila = (...c) => e("div", { className: "fila-panell" }, ...c);
	const t = (text, petit) => e("span", { className: "t" }, text, petit && e("small", {}, petit));
	const g = (text) => e("span", { className: "gris" }, text);
	const cap = (text) => e("p", { className: "gris" }, text);
	const dues = (...b) => e("div", { className: "dues-admin" }, ...b);
	const formulari = (enviar, ...camps) => e("form", { className: "camps-admin", onsubmit: (ev) => { ev.preventDefault(); enviar(ev.target); } }, ...camps);
	const tria = (nom, ops, val, onchange, name) => { const s = e("select", { ariaLabel: nom, name: name || "", onchange: onchange && (() => onchange(s.value)) }, ops.map(([v, x]) => e("option", { value: v }, x))); s.value = val; return s; };
	const segments = (nom, ops, val, f) => { const d = e("div", { className: "segments" }, ops.map(([v, x]) => e("button", { type: "button", ariaPressed: String(v === val), onclick: () => f(v) }, x))); d.setAttribute("role", "group"); d.ariaLabel = nom; return d; };
	const punt = () => e("span", { className: "punt-admin", ariaHidden: "true" });
	const repinta = () => { st.brut = false; pinta(); };

	// ---- resum ----
	const KINDS = { verificacio: "confirmar el correu", canvi: "confirmar el correu nou", "avis-canvi": "avís de correu canviat", contrasenya: "canviar la contrasenya", "ja-existeix": "ja tens compte", alerta: "alerta de molts correus", prova: "prova" };
	const GRAFICA = { actius: ["han entrat", (d) => d.actius], nous: ["comptes nous", (d) => d.nous], ms: ["hores escalfades", (d) => Math.round(d.ms / 360_000) / 10], correus: ["correus", (d) => d.correus], rebutjats: ["intents rebutjats", (d) => d.rebutjats] };
	const suma = (dies, k) => P.dies.slice(-dies).reduce((s, d) => s + GRAFICA[k][1](d), 0);
	// el que demana fer alguna cosa: [text, on es mira, vermell]
	function pendents() {
		const falles = P.correu.ultims.filter((m) => m.state === "falla" && Date.now() - m.at < DIA), errs = P.errors.filter((x) => Date.now() - x.at < DIA), i = Object.fromEntries(P.interruptors.map((x) => [x.clau, x.si]));
		const copia = P.servidor.copies[0], forts = P.claus.filter((k) => k.avui >= 10_000);
		return [
			i.manteniment && ["l'app és en manteniment: només hi entren els admins", "servidor"],
			P.avis && P.avis.admins && ["hi ha un avís que només veuen els admins", "avisos"],
			!P.correu.configured && ["no hi ha cap remitent: no s'envia cap correu", "correu"],
			P.correus24h >= P.limitDiari * 0.8 && [n(P.correus24h) + " de " + n(P.limitDiari) + " correus avui: a prop del límit", "correu"],
			falles.length && [quants(falles.length, "correu que no s'ha pogut enviar", "correus que no s'han pogut enviar") + " en 24 hores", adreca("correus", { hores: 24, estat: "falla" })],
			P.senseVerificar && [quants(P.senseVerificar, "compte sense confirmar el correu", "comptes sense confirmar el correu"), "usuaris", "sense confirmar"],
			forts.length && [quants(forts.length, "clau de l'API fa", "claus de l'API fan") + " moltes peticions", "api"],
			errs.length && [quants(errs.length, "error del servidor", "errors del servidor") + " en 24 hores", adreca("errors", { hores: 24 })],
			i.copies && (!copia || Date.now() - copia.at > 2 * DIA) && ["fa més de dos dies de l'última còpia", "servidor"],
		].filter(Boolean);
	}
	function xifres() {
		// cada xifra porta a la seva llista, amb el mateix període
		const x = (valor, nom, on, q, detall, alerta) => e("div", { className: "xifra-admin" + (alerta ? " alerta" : "") }, e("a", { href: adreca(on, q) }, e("strong", {}, valor), nom), e("small", {}, detall));
		return e("div", { className: "xifres-admin" },
			x(n(P.actius7), "han entrat en 7 dies", "entrades", { dies: 7 }, va("entrades", { dies: 30 }, n(P.actius30) + " en 30 dies")),
			x(n(suma(7, "nous")), "comptes nous en 7 dies", "nous", { dies: 7 }, va("usuaris", {}, n(P.comptes) + " en total")),
			x(n(P.correus24h), "correus en 24 h", "correus", { hores: 24, estat: "enviat" }, P.correu.configured ? [va("correus", { dies: 30, estat: "enviat" }, n(suma(30, "correus")) + " en 30 dies"), " | el límit és " + n(P.limitDiari) + " al dia"] : "cap remitent", !P.correu.configured || P.correus24h >= P.limitDiari * 0.8),
			x(n(P.fallits24h), "correus no enviats en 24 h", "correus", { hores: 24, estat: "falla" }, va("correus", { hores: 24, estat: "retingut" }, n(P.retinguts24h) + " de retinguts pel límit"), P.fallits24h > 0),
			x(n(P.bloquejades.length), "IP bloquejades", "ips", {}, va("intents", { dies: 7 }, n(suma(7, "rebutjats")) + " intents rebutjats en 7 dies")));
	}
	const LLISTA_DE = { actius: (q) => adreca("entrades", { ...q, vista: "dies" }), nous: (q) => adreca("nous", q), ms: (q) => adreca("hores", q), correus: (q) => adreca("correus", { ...q, estat: "enviat" }), rebutjats: (q) => adreca("intents", q) };
	function grafica() {
		const [nom, val] = GRAFICA[st.grafica], l = P.dies.slice(-st.quants), max = Math.max(1, ...l.map(val)), a = 1000 / l.length;
		const quan = (d) => new Date(d.day + "T12:00:00Z").toLocaleDateString("ca", { weekday: "short", day: "numeric", month: "numeric" });
		const total = nom + ", " + st.quants + " dies: " + n(Math.round(suma(st.quants, st.grafica) * 10) / 10);
		const totPeriode = () => e("a", { href: LLISTA_DE[st.grafica]({ dies: st.quants }) }, total), peu = e("p", { className: "gris" }, totPeriode()), caixa = e("div", { className: "barres-admin" });
		caixa.innerHTML = '<svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img">' + l.map((d, i) => { const y = val(d) / max * 100; return `<rect class="barra" x="${i * a + a * 0.12}" y="${100 - y}" width="${a * 0.76}" height="${y}"/><rect class="zona" data-i="${i}" x="${i * a}" y="0" width="${a}" height="100"/>`; }).join("") + "</svg>";
		caixa.firstChild.ariaLabel = total;
		// el dia que s'assenyala (o es toca), a sota
		const mira = (ev) => { const i = ev.target.dataset.i; peu.replaceChildren(i === undefined ? totPeriode() : quan(l[i]) + ": " + n(val(l[i])) + " " + nom); };
		caixa.onpointerover = mira;
		caixa.onclick = (ev) => { const i = ev.target.dataset.i; if (i !== undefined) location.hash = LLISTA_DE[st.grafica]({ dia: l[i].day }); };
		caixa.onpointerleave = (ev) => { if (ev.pointerType === "mouse") peu.replaceChildren(totPeriode()); };
		return bloc("activitat",
			e("div", { className: "tries-admin" }, segments("què", Object.entries(GRAFICA).map(([k, [x]]) => [k, x]), st.grafica, (v) => { st.grafica = v; repinta(); }), segments("quants dies", [[14, "14 dies"], [30, "30"], [90, "90"]], st.quants, (v) => { st.quants = v; repinta(); })),
			caixa, e("div", { className: "eix-admin" }, e("span", {}, quan(l[0])), e("span", {}, "màxim: " + n(max)), e("span", {}, "avui")), peu);
	}
	const resum = () => e("div", {}, xifres(), dues(
		bloc("cal mirar", pendents().map(([x, sec, filtre]) => fila(punt(), t(x), en("mira-ho", () => { if (sec[0] === "#") { location.hash = sec; return; } if (filtre) st.filtre = filtre; ves(sec); }))), !pendents().length && cap("res: tot va bé.")),
		bloc("ara mateix", e("p", {}, va("connectades", {}, quants(P.persones, "persona connectada", "persones connectades") + ", " + quants(P.pagines, "pàgina oberta", "pàgines obertes"))),
			usuaris.filter((u) => u.running).map((u) => fila(punt(), t(u.name), en("fitxa", () => obre(u.id)))), !usuaris.some((u) => u.running) && cap("ningú no escalfa res."))), grafica());

	// ---- usuaris ----
	const FILTRES = { tots: () => true, "escalfen ara": (u) => u.running, "sense confirmar": (u) => !u.emailVerified && !u.eliminat, suspesos: (u) => u.suspes, admins: (u) => u.isAdmin, "sense entrar en 14 dies": (u) => Date.now() - vist(u) > 14 * DIA };
	const vist = (u) => Math.max(u.lastSeen ? new Date(u.lastSeen).getTime() : 0, u.lastDay ? Date.parse(u.lastDay) : 0);
	const ORDRE = { name: (a, b) => (a.name || a.email).localeCompare(b.name || b.email, "ca"), weekMs: (a, b) => b.running - a.running || b.weekMs - a.weekMs || b.totalMs - a.totalMs, totalMs: (a, b) => b.totalMs - a.totalMs, plats: (a, b) => b.plats - a.plats, vist: (a, b) => vist(b) - vist(a) };
	const marques = (u) => [u.isAdmin && "admin", u.demo && "demo", u.eliminat && "eliminat", !u.emailVerified && !u.eliminat && "!sense confirmar", !!u.mustChangePassword && "!provisional", !!u.suspes && "!suspès"].filter(Boolean)
		.map((m) => e("span", { className: "marca" + (m[0] === "!" ? " vermella" : "") }, m.replace("!", "")));
	const foto = (u, m) => u.avatar ? e("img", { className: "foto", src: "api/avatar/" + encodeURIComponent(u.id) + "?v=" + u.avatar, alt: "", width: m, height: m }) : inicialDe(u.id, u.name || u.email, m);
	const troba = (u, text) => { const x = nu(text.trim()).replace(/^@/, ""); return !x || nu(u.name + " " + u.email + " " + (u.username || "")).includes(x); };
	function files() {
		const l = usuaris.filter((u) => troba(u, st.cerca) && FILTRES[st.filtre](u)).sort(ORDRE[st.ordre]);
		return l.length ? l.map((u) => e("tr", { onclick: () => obre(u.id) },
			td("", e("span", { className: "qui-usuari" }, foto(u, 32), e("span", { className: "dades-usuari" }, en(u.name || u.email, (ev) => { ev.stopPropagation(); obre(u.id); }), ...marques(u), e("small", {}, (u.username ? "@" + u.username + " | " : "") + u.email)))),
			td("n", u.running ? e("span", { className: "viu" }, "escalfant") : u.weekMs ? hm(u.weekMs) : "—"), td("n opc", u.totalMs ? hm(u.totalMs) : "—"), td("n opc", n(u.plats)), td("n opc", fa(vist(u)))))
			: [e("tr", {}, e("td", { colSpan: 5, className: "gris" }, "cap usuari."))];
	}
	function contrasenyaNova() {
		const c = st.contrasenya;
		if (!c) return null;
		const copia = en("copia-la", async () => { try { await navigator.clipboard.writeText(c.password); copia.textContent = "copiada"; } catch { copia.textContent = "no s'ha pogut copiar"; } });
		return e("div", { className: "nota-admin" }, e("p", {}, "contrasenya provisional per a " + c.email + ": ", e("code", {}, c.password), " ", copia), e("p", { className: "gris" }, "no es tornarà a mostrar. l'haurà de canviar en entrar. ", en("fet", () => { st.contrasenya = null; repinta(); })));
	}
	async function creaUsuari(f) {
		const r = await fes("users", { email: f.email.value, name: f.nom.value }, "compte creat.");
		if (r) { st.contrasenya = r; st.crea = false; pinta(); }
	}
	function llista() {
		const cos = e("tbody", {}, files()), th = (k, x, cls) => e("th", { className: cls || "", ariaSort: st.ordre === k ? "descending" : "none" }, en(x + (st.ordre === k ? " ▾" : ""), () => { st.ordre = k; repinta(); }));
		return e("div", {}, !$("fitxa-admin").open && contrasenyaNova(),
			e("div", { className: "camps-admin" }, e("input", { type: "search", placeholder: "busca per nom, usuari o correu", ariaLabel: "busca un usuari", value: st.cerca, oninput: (ev) => { st.cerca = ev.target.value; cos.replaceChildren(...files()); ev.stopPropagation(); } }),
				tria("filtre", Object.keys(FILTRES).map((k) => [k, k + " (" + usuaris.filter(FILTRES[k]).length + ")"]), st.filtre, (v) => { st.filtre = v; repinta(); }), bo("+ crea un compte", () => { st.crea = !st.crea; repinta(); if (st.crea) $("vista-admin").querySelector("[name=email]").focus(); })),
			st.crea && formulari(creaUsuari, e("input", { name: "email", type: "email", placeholder: "correu", ariaLabel: "correu", autocomplete: "off", maxLength: 200, required: true }), e("input", { name: "nom", placeholder: "nom (opcional)", ariaLabel: "nom", autocomplete: "off", maxLength: 100 }), e("button", {}, "crea'l")),
			e("table", { className: "taula-admin" }, e("thead", {}, e("tr", {}, th("name", "usuari"), th("weekMs", "7 dies", "n"), th("totalMs", "total", "n opc"), th("plats", "plats", "n opc"), th("vist", "entrada", "n opc"))), cos),
			e("p", { className: "gris peu-admin" }, "les etiquetes, els comentaris i les valoracions no surten mai al panell."));
	}
	// la fitxa d'un usuari, en un pop-up
	const obre = (id) => { st.sel = id; sessions = null; $("ordres-admin").value = ""; pintaOrdres(); pintaFitxa(); api("api/admin/users/" + id + "/sessions").then((s) => { if (st.sel === id) { sessions = s; pintaFitxa(); } }).catch((err) => diu(err.message, true)); };
	function pintaFitxa() {
		const d = $("fitxa-admin"), u = usuaris.find((x) => x.id === st.sel);
		if (!u) { if (d.open) d.close(); return; }
		const nom = u.name || u.email, l = (a, b) => fila(e("span", { className: "t gris" }, a), e("span", {}, b)), ruta = "users/" + u.id + "/";
		const accio = (que, cos, diuen) => fes(ruta + que, cos, diuen), protegit = u.demo || u.eliminat;
		const form = formulari((f) => accio("edit", { name: f.nom.value, email: f.correu.value }, "desat."), e("input", { name: "nom", value: u.name, ariaLabel: "nom", maxLength: 100, required: true }), e("input", { name: "correu", type: "email", value: u.email, ariaLabel: "correu", maxLength: 200, required: true }), e("button", {}, "desa"));
		$("cos-fitxa-admin").replaceChildren(...[
			e("div", { className: "qui-usuari" }, foto(u, 56), e("span", { className: "dades-usuari" }, e("strong", { id: "nom-fitxa-admin" }, nom), ...marques(u), e("small", {}, (u.username ? "@" + u.username + " | " : "") + u.email))),
			contrasenyaNova(),
			l("aquesta setmana", va("hores", { usuari: u.id, dies: 7 }, hm(u.weekMs))), l("en total", va("hores", { usuari: u.id }, hm(u.totalMs) + ", " + quants(u.plats, "plat", "plats"))), l("darrer plat", u.running ? e("span", { className: "viu" }, "escalfant ara") : fa(u.lastAt)), l("amics", va("amics", { usuari: u.id }, n(u.amics))), l("alta", fa(new Date(u.createdAt).getTime())), l("última entrada", va("entrades", { usuari: u.id, vista: "dies" }, fa(vist(u)))), l("correus", va("correus", { usuari: u.id }, "els que se li han enviat")),
			!protegit && form,
			!protegit && e("h4", {}, "sessions obertes"),
			...(protegit ? [] : !sessions ? [cap("…")] : sessions.length ? sessions.map((s) => fila(t(s.on, "des de " + (fa(s.des) === "avui" ? "avui" : fa(s.des) + ", vista " + fa(s.vista))), s.aquesta ? g("aquesta") : en("tanca-la", () => accio("sessions", { id: s.id }, "sessió tancada.")))) : [cap("cap.")]),
			u.demo ? cap("el compte demo està protegit.") : u.jo ? null : e("div", { className: "accions-admin" }, ...(u.eliminat ? [] : [
				bo("contrasenya provisional", () => segur("Posar una contrasenya nova " + Noms.a(nom, u.gender) + "? La d'ara deixarà d'anar i se li tancaran les sessions.", async () => { const r = await accio("reset"); if (r) { st.contrasenya = r; pinta(); } })),
				...(u.emailVerified ? [] : [bo("reenvia la confirmació", () => accio("resend", {}, "correu enviat.")), bo("dona'l per confirmat", () => accio("confirm", {}, "correu confirmat."))]),
				...(u.suspes ? [] : [bo(u.isAdmin ? "treu-li el permís d'admin" : "dona-li el permís d'admin", () => segur((u.isAdmin ? "Treure" : "Donar") + " el permís d'admin " + Noms.a(nom, u.gender) + "?", () => accio("admin", { si: !u.isAdmin }, "fet.")))]),
				...(u.isAdmin ? [] : [bo(u.suspes ? "treu la suspensió" : "suspèn el compte", () => (u.suspes ? accio("suspend", { si: false }, "ja hi pot tornar a entrar.") : segur("Suspendre el compte " + Noms.de(nom, u.gender) + "? No hi podrà entrar, però no es perd res.", () => accio("suspend", { si: true }, "compte suspès."))))]),
			]), bo("elimina el compte", () => segur("Eliminar el compte " + Noms.de(nom, u.gender) + " amb tots els seus plats? No es pot desfer.", () => accio("delete", {}, "compte eliminat.")), "perill")),
		].filter(Boolean));
		if (!d.open) d.showModal();
	}

	// ---- plats i temporades ----
	const diaMes = (d) => Number(d.slice(3)) + "/" + Number(d.slice(0, 2));
	const llegeixDiaMes = (v) => { const m = /^\s*(\d{1,2})\s*[/-]\s*(\d{1,2})\s*$/.exec(v); return m ? m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0") : ""; };
	const diaAny = (d) => (Date.UTC(2024, Number(d.slice(0, 2)) - 1, Number(d.slice(3))) - Date.UTC(2024, 0, 1)) / DIA;
	// l'any en una línia: els períodes i, amb una ratlla, avui
	function any(dies) {
		const avui = new Date(), x = (Date.UTC(2024, avui.getMonth(), avui.getDate()) - Date.UTC(2024, 0, 1)) / 3.66 / DIA;
		const tros = ([a, b]) => { const i = e("i"); i.style.left = a / 3.66 + "%"; i.style.width = (b - a) / 3.66 + "%"; return i; };
		const ara = e("u", { title: "avui" });
		ara.style.left = x + "%";
		return e("div", { className: "any-admin", ariaHidden: "true" }, dies.flatMap(({ des, fins }) => { const a = diaAny(des), b = diaAny(fins) + 1; return a < b ? [[a, b]] : [[a, 366], [0, b]]; }).map(tros), ara);
	}
	function temporadaForm(x) {
		const dies = e("div", { className: "dies-temporada" });
		const periode = (p) => {
			const camp = (v, nom) => e("input", { value: v ? diaMes(v) : "", placeholder: "dia/mes", ariaLabel: nom, maxLength: 7, required: true });
			const s = e("span", {}, "del ", camp(p?.des, "primer dia"), " al ", camp(p?.fins, "darrer dia"), icona(NO, "treu aquest període", () => { if (dies.children.length > 1) { s.remove(); st.brut = true; } }));
			dies.append(s);
		};
		for (const p of x.dies.length ? x.dies : [null]) periode(p);
		const nomPlat = (f) => P.plats.find((p) => p.food === f)?.nom || f, altres = P.temporades.filter((y) => y.id !== x.id).flatMap((y) => y.plats);
		const nom = e("input", { value: x.nom, placeholder: "nom de la temporada", ariaLabel: "nom de la temporada", maxLength: 50, required: true });
		const f = e("form", { className: "temporada-admin" }, nom, x.id && any(x.dies), dies,
			// (posar-hi un plat el treu de la que tenia)
			x.id && e("p", {}, x.plats.length ? "plats: " + x.plats.map(nomPlat).join(", ") + " " : "cap plat ", altres.length > 0 && tria("posa-hi un plat", [["", "posa-hi…"], ...altres.map((p) => [p, nomPlat(p)])], "", (v) => v && fes("seasons/" + x.id + "/food", { food: v }, "fet."))),
			e("p", {}, e("button", {}, "desa"), " ", en("+ període", () => periode(null)), " ", x.id ? !x.plats.length && en("esborra-la", () => fes("seasons/" + x.id + "/delete", {}, "temporada esborrada."), "perill") : en("cancel·la", () => f.remove())));
		f.onsubmit = (ev) => {
			ev.preventDefault();
			fes("seasons" + (x.id ? "/" + x.id : ""), { nom: nom.value, dies: [...dies.children].map((s) => { const [a, b] = s.querySelectorAll("input"); return { des: llegeixDiaMes(a.value), fins: llegeixDiaMes(b.value) }; }) }, "temporada desada.");
		};
		return f;
	}
	function platsAdmin() {
		return bloc("plats", P.plats.map((p) => {
			const m = menjarDe(p.food), forma = { femeni: p.femeni, plural: p.plural }, temporada = P.temporades.find((x) => x.plats.includes(p.food));
			const desa = (canvi, diuen = "desat.") => fes("dishes", { food: p.food, ...forma, amagat: p.amagat, ...canvi }, diuen);
			return e("div", { className: "plat-admin" + (p.amagat ? " amagat" : "") }, e("img", { src: m.color, alt: "", width: 48, height: 48 }), e("div", {}, e("strong", {}, p.nom), p.amagat && e("span", { className: "marca vermella" }, "amagat"),
				e("small", {}, va("tenen", { plat: p.food }, quants(p.tenen, "persona el té", "persones el tenen") + " al rebost"), " | ", va("hores", { plat: p.food }, quants(p.n, "plat escalfat", "plats escalfats"))),
				e("div", { className: "camps-admin" }, tria("a la nevera", [["prestatges", "als prestatges"], ["porta", "a la porta (begudes)"], ["congelador", "al congelador"]], p.lloc, (v) => desa({ lloc: v }))),
				// els de temporada: el gènere i el nombre, per al que en diu el gat
				p.temporada && [e("div", { className: "camps-admin" }, tria("gènere", [["m", "masculí"], ["f", "femení"]], p.femeni ? "f" : "m", (v) => desa({ femeni: v === "f" })), tria("nombre", [["s", "singular"], ["p", "plural"]], p.plural ? "p" : "s", (v) => desa({ plural: v === "p" })),
					en(p.amagat ? "torna'l a posar" : "amaga'l", () => desa({ amagat: !p.amagat }, p.amagat ? "ja hi torna a ser." : "amagat: ningú no el pot començar."))), e("small", {}, "«" + diuTemporada(m, forma, temporada?.nom) + "»")]));
		}));
	}
	function temporades() {
		const lloc = e("div", {}, P.temporades.map(temporadaForm));
		return bloc("temporades", lloc, en("+ afegeix una temporada", () => { lloc.append(temporadaForm({ id: null, nom: "", dies: [], plats: [] })); st.brut = true; }));
	}

	// ---- correu, seguretat, API, avisos ----
	function remitent() {
		const c = P.correu, delPanell = c.from === "panell", fr = e("iframe", { id: "model-correu", title: "el correu model", hidden: true });
		return bloc("remitent", e("p", {}, c.configured ? ["envia ", e("strong", {}, c.user), g(delPanell ? " | configurat al panell" : " | configurat al .env del servidor")] : e("span", { className: "vermell" }, c.broken ? "el remitent desat ja no es pot llegir: torna'l a posar" : "cap remitent: no s'envia cap correu")),
			formulari((f) => fes("mail", { user: f.user.value, pass: f.pass.value }, "remitent desat: Gmail l'ha acceptat."),
				e("input", { name: "user", type: "email", placeholder: "adreça de Gmail", ariaLabel: "adreça de Gmail", autocomplete: "off", maxLength: 200, required: true, value: c.user }),
				e("input", { name: "pass", type: "password", placeholder: "contrasenya d'aplicació", ariaLabel: "contrasenya d'aplicació", title: delPanell ? "la mateixa, si no l'escrius" : "", autocomplete: "new-password", maxLength: 100, required: !delPanell }), e("button", {}, "desa")),
			e("div", { className: "accions-admin" }, bo("mira el model", () => { fr.hidden = !fr.hidden; if (!fr.hidden) fr.src = "api/admin/mail/preview"; }), bo("envia-me'l", async () => { const r = await fes("mail/test"); if (r) diu("enviat a " + r.to + "."); }),
				delPanell && bo("treu el remitent", () => segur("Treure el remitent? No s'enviarà cap correu fins que en posis un altre.", () => fes("mail/remove", {}, "fet.")))), fr);
	}
	const cua = () => bloc("correus", e("p", {}, va("correus", {}, "tots, amb els filtres")),
		P.correu.ultims.slice(0, 12).map((m) => fila(g(data(m.at)), e("span", { className: "t" }, va("missatge", { id: m.id }, KINDS[m.kind] || m.kind), e("small", {}, m.to)), estatCorreu(m.state))), !P.correu.ultims.length && cap("cap."),
		P.perTipus.length > 0 && [e("h4", {}, "enviats per tipus, 30 dies"), P.perTipus.map((x) => fila(t(KINDS[x.kind] || x.kind), va("correus", { tipus: x.kind, estat: "enviat", dies: 30 }, n(x.n))))]);
	const ips = () => bloc("IP bloquejades", P.bloquejades.length > 0 && e("p", {}, va("ips", {}, "totes, amb els seus intents")), P.bloquejades.map((b) => fila(t(va("intents", { ip: b.ip }, b.ip), b.reason + " | fins al " + data(b.until)), en("desbloqueja-la", () => fes("unban", { ip: b.ip }, "desbloquejada.")))), !P.bloquejades.length && cap("cap."),
		formulari((f) => fes("ban", { ip: f.ip.value.trim(), hours: Number(f.hores.value) }, "IP bloquejada."), e("input", { name: "ip", placeholder: "IP", ariaLabel: "IP", maxLength: 45, required: true, autocomplete: "off" }), tria("quant de temps", [["24", "24 hores"], ["168", "una setmana"], ["0", "un any"]], "24", null, "hores"), e("button", {}, "bloqueja")));
	const rebutjats = () => bloc("intents rebutjats", e("p", {}, va("intents", { dies: 7 }, "tots els dels últims 7 dies (" + n(suma(7, "rebutjats")) + ")")), P.intents.slice(0, 8).map((i) => fila(g(data(i.at)), t(RESULTATS[i.outcome] || i.outcome, (ACCIONS[i.action] || i.action) + " | " + i.ip), !P.bloquejades.some((b) => b.ip === i.ip) && en("bloqueja-la", () => fes("ban", { ip: i.ip, hours: 24 }, "IP bloquejada 24 hores.")))), !P.intents.length && cap("cap en 7 dies."));
	const limits = () => bloc("límits", P.limits.map((l) => fila(e("label", { className: "t", htmlFor: "limit-" + l.clau }, l.nom, l.valor !== l.def && e("small", {}, "de sèrie, " + n(l.def))),
		e("input", { id: "limit-" + l.clau, type: "number", min: 1, max: l.max, value: l.valor, onchange: (ev) => fes("limits", { clau: l.clau, valor: Number(ev.target.value) }, "desat.") }))));
	const clausUs = () => bloc("claus en ús", e("p", { className: "gris" }, quants(P.claus.length, "clau", "claus") + ", ", va("peticions", { dies: 1 }, quants(P.claus.reduce((s, k) => s + k.avui, 0), "petició avui", "peticions avui"))),
		P.claus.map((k) => fila(t(k.name, k.de + " | " + (k.canWrite ? "llegir i fer canvis" : "només llegir") + " | " + (k.lastUsedAt ? "últim cop, " + fa(k.lastUsedAt) : "encara no s'ha fet servir")), e("span", {}, va("peticions", { clau: k.id, dies: 1 }, n(k.avui) + " avui"), " | ", va("peticions", { clau: k.id, dies: 30 }, n(k.mes) + " en 30 dies")),
			en("esborra-la", () => segur("Esborrar la clau \"" + k.name + "\" " + Noms.de(k.de, k.gender) + "? El que la fa servir deixarà d'anar.", () => fes("keys/" + k.id + "/delete", {}, "clau esborrada.")), "perill"))),
		e("p", {}, e("a", { href: "api", target: "_blank" }, "documentació de l'API")));
	const avisos = () => bloc("avís per a tothom", P.avis ? e("div", { className: "nota-admin" }, e("p", {}, P.avis.text), e("p", { className: "gris" }, (P.avis.admins ? "només el veuen els admins" : "el veu tothom") + " | fins al " + data(P.avis.fins) + " | ", en("treu-lo", () => fes("notice/remove", {}, "tret.")))) : cap("una línia a dalt de l'app, fins que s'acaba o la tanquen."),
		formulari((f) => fes("notice", { text: f.text.value, fins: new Date(f.fins.value).getTime(), admins: f.qui.value === "admins" }, "publicat."),
			e("textarea", { name: "text", rows: 2, maxLength: 200, placeholder: "demà de 9 a 10 l'app no anirà", ariaLabel: "text de l'avís", required: true, value: P.avis ? P.avis.text : "" }), tria("per a qui", [["tothom", "per a tothom"], ["admins", "només els admins (prova)"]], P.avis?.admins ? "admins" : "tothom", null, "qui"),
			e("label", {}, "fins al ", e("input", { name: "fins", type: "datetime-local", required: true, value: perInput(P.avis ? P.avis.fins : Date.now() + DIA) })), e("button", {}, "publica'l")));

	// ---- servidor ----
	const NOTES = { manteniment: "només hi entren els admins. els altres poden continuar com sense connexió, i els canvis s'envien després", copies: "se'n guarden 10, com a molt 30 dies", cerca: "si no, només amb el nom d'usuari exacte" };
	const SEGURS = { manteniment: "Posar l'app en manteniment? Només hi podran entrar els admins.", api: "Aturar l'API? Els programes que la fan servir deixaran d'anar.", demo: "Tancar la demo? Es tancaran les sessions que hi hagi." };
	function interruptors() {
		const REG = [["obert", "obert"], ["invitacio", "amb invitació"], ["tancat", "tancat"]];
		return bloc("interruptors", fila(t("comptes nous", P.invitacions ? va("invitacions", {}, quants(P.invitacions, "invitació pendent", "invitacions pendents")) : ""), segments("comptes nous", REG, P.registre, (v) => fes("signup", { valor: v }, "desat."))),
			P.registre === "invitacio" && [fila(t("cada enllaç serveix un cop, durant 7 dies"), en("crea una invitació", convida)), st.invitacio && fila(e("code", { className: "t" }, st.invitacio))],
			P.interruptors.map((i) => e("label", { className: "fila-panell" }, t(i.nom, NOTES[i.clau]), (() => {
				const x = e("input", { type: "checkbox", checked: i.si, onchange: () => { if (SEGURS[i.clau] && x.checked === (i.clau === "manteniment") && !confirm(SEGURS[i.clau])) { x.checked = i.si; return; } fes("switches", { clau: i.clau, si: x.checked }, "desat."); } });
				x.setAttribute("role", "switch");
				return x;
			})())));
	}
	async function convida() {
		const r = await fes("invite");
		if (!r) return;
		st.invitacio = r.url;
		pinta();
		try { await navigator.clipboard.writeText(r.url); diu("enllaç copiat."); } catch { diu("invitació creada."); }
	}
	const estatServidor = () => { const s = P.servidor, l = (a, b) => fila(e("span", { className: "t gris" }, a), e("span", {}, b)); return bloc("estat", l("versió de la web", s.versio), l("engegat fa", lapse(Date.now() - s.engegat)), l("memòria", mida(s.memoria)), l("temps de resposta", s.mitjana === null ? "—" : s.mitjana.toLocaleString("ca", { maximumFractionDigits: 1 }) + " ms de mitjana"), l("connexions en directe", va("connectades", {}, n(P.pagines) + ", de " + quants(P.persones, "persona", "persones"))), l("app d'Android", va("android", {}, quants(s.android, "persona", "persones"))), l("bun", s.bun)); };
	const baixant = (c, treu) => formulari(async (f) => {
		const b = f.querySelector("button");
		b.disabled = true;
		try {
			const r = await fetch("api/admin/backup/download", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ nom: c.nom, password: f.password.value }) });
			if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "No s'ha pogut baixar.");
			const a = e("a", { href: URL.createObjectURL(await r.blob()), download: c.nom });
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
			st.brut = false; treu ? treu() : f.remove(); diu("còpia baixada.");
		} catch (err) { diu(err.message, true); b.disabled = false; }
	}, e("input", { type: "email", className: "usuari-ocult", autocomplete: "username", value: soc.email, hidden: true, readOnly: true }), e("input", { name: "password", type: "password", placeholder: "la teva contrasenya", ariaLabel: "la teva contrasenya", autocomplete: "current-password", required: true }), e("button", {}, "baixa-la"));
	const base = () => bloc("base de dades", fila(e("span", { className: "t gris" }, "mida"), mida(P.servidor.mida)), e("h4", {}, va("copies", {}, "còpies (" + P.servidor.copies.length + ")")),
		P.servidor.copies.slice(0, 3).map((c) => { const f = fila(t(data(c.at)), g(mida(c.mida)), en("baixa-la", () => { if (f.nextSibling?.tagName === "FORM") return f.nextSibling.remove(); const x = baixant(c); f.after(x); x.password.focus(); })); return f; }), !P.servidor.copies.length && cap("cap."),
		P.servidor.copies.length > 0 && e("p", { className: "gris peu-admin" }, "una còpia té totes les dades de tothom: desa-la en un lloc segur."),
		e("div", { className: "accions-admin" }, bo("fes-ne una ara", copia), bo("comprova la base de dades", async () => { const r = await fes("check"); if (r) diu(r.mal ? "hi ha un problema: " + r.mal : "tot bé.", !!r.mal); })));
	const copia = () => fes("backup", {}, "còpia feta.");
	const errorsServidor = () => bloc("últims errors", P.errors.length ? [e("pre", { tabIndex: 0 }, P.errors.map((x) => data(x.at) + "  " + x.text).join("\n\n")), va("errors", {}, "tots (" + n(P.nErrors) + ")"), " ", en("buida'ls", () => fes("errors/clear", {}, "fet."))] : cap("cap."));

	// ---- les llistes: el que hi ha darrere de cada xifra ----
	// A l'adreça hi ha quina és i com es mira (#intents?dies=7&motiu=limit&pag=2): per això l'enrere funciona i es pot desar. El
	// servidor filtra, ordena i en dona una pàgina; aquí només es pinta. Una columna: [clau per ordenar, nom, què hi va, classe]
	const adreca = (nom, q = {}) => { const p = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== "" && v !== null && v !== undefined)); return "#" + nom + (p.size ? "?" + p : ""); };
	const va = (nom, q, text, cls = "") => e("a", { href: adreca(nom, q), className: cls }, text);
	const diaCurt = (d) => new Date(d + "T12:00:00").toLocaleDateString("ca", { weekday: "short", day: "numeric", month: "short" });
	const persona = (x) => x ? e("span", {}, en(x.nom, () => obre(x.id)), x.usuari && e("small", {}, "@" + x.usuari)) : g("compte eliminat");
	const ESTATS = { enviat: ["enviat", "be"], retingut: ["retingut", ""], falla: ["no enviat", "vermell"] };
	const estatCorreu = (x) => e("span", { className: ESTATS[x][1] }, ESTATS[x][0]);
	const bloqueja = (x) => x.bloquejada ? va("ips", { cerca: x.ip }, "bloquejada", "gris") : en("bloqueja-la", () => fes("ban", { ip: x.ip, hours: 24 }, "IP bloquejada 24 hores."));
	const DIES = [[7, "7 dies"], [30, "30"], [90, "90"], ["", "tot"]], menuDe = (o) => [["", "tots"], ...Object.entries(o)];
	const LLISTES = {
		entrades: { titol: "han entrat", de: "resum", periode: true, busca: "nom, usuari o correu", vista: [["persones", "per persona"], ["dies", "per dia"]], ordre: "dia",
			resum: (r, q) => quants(r.total, q.vista === "dies" ? "entrada (una per persona i dia)" : "persona", q.vista === "dies" ? "entrades (una per persona i dia)" : "persones"),
			cols: (q) => q.vista === "dies" ? [["dia", "dia", (x) => diaCurt(x.dia)], ["qui", "qui", (x) => persona(x.qui)]]
				: [["qui", "qui", (x) => persona(x.qui)], ["n", "dies", (x) => va("entrades", { ...q, vista: "dies", cerca: "", usuari: x.qui.id, pag: "" }, n(x.n)), "n"], ["dia", "l'últim", (x) => diaCurt(x.dia)], [null, "quins", (x) => e("small", {}, x.dies.slice(-7).map((d) => Number(d.slice(8)) + "/" + Number(d.slice(5, 7))).join(", ") + (x.dies.length > 7 ? "…" : ""))]] },
		nous: { titol: "comptes nous", de: "resum", periode: true, busca: "nom, usuari o correu", ordre: "at", filtres: { confirmat: ["correu", () => [["", "tots"], ["si", "confirmat"], ["no", "sense confirmar"]]] },
			resum: (r) => quants(r.total, "compte", "comptes"), cols: () => [["at", "quan", (x) => data(x.at)], ["qui", "qui", (x) => persona(x.qui)], [null, "adreça", (x) => x.qui.correu], ["confirmat", "correu", (x) => x.confirmat ? e("span", { className: "be" }, "confirmat") : e("span", { className: "vermell" }, "sense confirmar")]] },
		hores: { titol: "hores escalfades", de: "resum", periode: true, busca: "nom, usuari o correu", ordre: "dia", filtres: { plat: ["plat", () => [["", "tots"], ...P.plats.map((p) => [p.food, p.nom])]] },
			resum: (r) => hm(r.ms) + ", " + quants(r.n, "plat", "plats"), cols: () => [["dia", "dia", (x) => diaCurt(x.dia)], ["qui", "qui", (x) => persona(x.qui)], ["ms", "temps", (x) => hm(x.ms), "n"], ["n", "plats", (x) => n(x.n), "n"]] },
		tenen: { titol: "qui té aquest plat", de: "plats", busca: "nom, usuari o correu", ordre: "at", filtres: { plat: ["plat", () => P.plats.map((p) => [p.food, p.nom])] },
			resum: (r) => quants(r.total, "persona", "persones"), cols: () => [["qui", "qui", (x) => persona(x.qui)], ["at", "el primer cop", (x) => data(x.at)], ["n", "plats", (x) => n(x.n), "n"], ["ms", "temps", (x) => hm(x.ms), "n"]] },
		correus: { titol: "correus", de: "correu", periode: true, busca: "destinatari", ordre: "at", filtres: { tipus: ["tipus", () => menuDe(KINDS)], estat: ["estat", () => [["", "tots"], ["enviat", "enviats"], ["retingut", "retinguts"], ["falla", "no enviats"]]] },
			resum: (r) => quants(r.total, "correu", "correus"), obre: (x) => adreca("missatge", { id: x.id }),
			cols: () => [["at", "quan", (x) => data(x.at)], ["tipus", "tipus", (x) => va("missatge", { id: x.id }, KINDS[x.tipus])], ["a", "per a", (x) => x.a], ["estat", "estat", (x) => [estatCorreu(x.estat), x.estat !== "enviat" && x.resposta && e("small", {}, x.resposta)]]] },
		intents: { titol: "intents rebutjats", de: "seguretat", periode: true, busca: "IP", ordre: "at", filtres: { accio: ["què volia fer", () => menuDe(ACCIONS)], motiu: ["motiu", () => menuDe(RESULTATS)] },
			resum: (r) => quants(r.total, "intent", "intents"), cols: () => [["at", "quan", (x) => data(x.at)], ["accio", "què volia fer", (x) => ACCIONS[x.accio]], ["motiu", "motiu", (x) => RESULTATS[x.motiu]], ["ip", "IP", (x) => va("intents", { ip: x.ip }, x.ip)], [null, "", bloqueja]] },
		ips: { titol: "IP bloquejades", de: "seguretat", busca: "IP o motiu", ordre: "at", resum: (r) => quants(r.total, "IP bloquejada ara", "IP bloquejades ara"),
			cols: () => [["ip", "IP", (x) => x.ip], ["reason", "motiu", (x) => x.reason], ["at", "des de", (x) => data(x.at)], ["until", "fins al", (x) => data(x.until)], ["intents", "intents", (x) => va("intents", { ip: x.ip }, n(x.intents)), "n"], [null, "", (x) => en("desbloqueja-la", () => fes("unban", { ip: x.ip }, "desbloquejada."))]] },
		connectades: { titol: "persones connectades", de: "resum", busca: "nom, usuari o correu", ordre: "at", resum: (r) => quants(r.total, "persona", "persones") + ", " + quants(P.pagines, "pàgina oberta", "pàgines obertes"),
			cols: () => [["qui", "qui", (x) => persona(x.qui)], ["on", "on", (x) => x.on], ["pagines", "pàgines", (x) => n(x.pagines), "n"], ["at", "des de fa", (x) => hm(P.ara - x.at)]] },
		android: { titol: "app d'Android", de: "servidor", busca: "nom, usuari o correu", ordre: "vista", resum: (r) => quants(r.total, "persona", "persones"), cols: () => [["qui", "qui", (x) => persona(x.qui)], ["at", "sessió des de", (x) => data(x.at)], ["vista", "vista", (x) => data(x.vista)]] },
		peticions: { titol: "peticions a l'API", de: "api", periode: true, busca: "clau o persona", ordre: "dia", filtres: { clau: ["clau", () => [["", "totes"], ...P.claus.map((k) => [String(k.id), k.name])]] },
			resum: (r) => quants(r.n, "petició", "peticions"), cols: () => [["dia", "dia", (x) => diaCurt(x.dia)], ["clau", "clau", (x) => x.clau], ["qui", "de qui", (x) => persona(x.qui)], ["n", "peticions", (x) => n(x.n), "n"]] },
		errors: { titol: "errors del servidor", de: "servidor", periode: true, busca: "text", ordre: "at", resum: (r) => quants(r.total, "error", "errors") + " (se'n guarden 200)", cols: () => [["at", "quan", (x) => data(x.at)], ["text", "error", (x) => e("pre", { tabIndex: 0 }, x.text)]] },
		copies: { titol: "còpies", de: "servidor", busca: "nom", ordre: "at", resum: (r) => quants(r.total, "còpia", "còpies"), cols: () => [["at", "quan", (x) => data(x.at)], ["nom", "fitxer", (x) => x.nom], ["mida", "mida", (x) => mida(x.mida), "n"], [null, "", (x) => en("baixa-la", (ev) => { const f = ev.target.closest("tr"); if (f.nextSibling?.querySelector("form")) return f.nextSibling.remove(); const y = baixant(x, () => c.remove()), c = e("tr", { className: "quieta" }, e("td", { colSpan: 4 }, y)); f.after(c); y.password.focus(); })]] },
		accions: { titol: "què s'ha fet", de: "registre", periode: true, busca: "qui o què", ordre: "at", filtres: { admin: ["qui ho ha fet", () => [["", "tothom"], ...usuaris.filter((u) => u.isAdmin).map((u) => [u.id, u.name])]] },
			resum: (r) => quants(r.total, "acció", "accions"), cols: () => [["at", "quan", (x) => data(x.at)], ["admin", "qui", (x) => persona(x.admin)], ["text", "què", (x) => [x.text, x.qui && en(x.qui.com, () => obre(x.qui.id))]]] },
		invitacions: { titol: "invitacions pendents", de: "servidor", ordre: "at", resum: (r) => quants(r.total, "invitació", "invitacions"), cols: () => [["at", "creada", (x) => data(x.at)], ["until", "caduca", (x) => data(x.until)]] },
		amics: { titol: "amics", de: "usuaris", busca: "nom, usuari o correu", ordre: "qui", resum: (r) => quants(r.total, "amic", "amics"), cols: () => [["qui", "qui", (x) => persona(x.qui)]] },
	};
	const RESULTATS = { contrasenya: "contrasenya o usuari equivocats", "sense-confirmar": "correu sense confirmar", suspes: "compte suspès", limit: "massa intents", parany: "camp amagat", ban: "IP bloquejada", temporal: "correu d'un sol ús" }, ACCIONS = { entra: "entrar", registre: "registrar-se", recupera: "contrasenya oblidada", reenvia: "reenviar la confirmació", canvi: "canviar el correu" };
	const params = () => Object.fromEntries(new URLSearchParams(location.hash.split("?")[1] || ""));
	const torna = (de) => e("p", { className: "torna-admin" }, e("a", { href: "#" + de }, "← " + SEC[de][0]));
	function pintaLlista(nom) {
		const L = LLISTES[nom], q = params(), cos = e("div", { className: "resultat-llista" }, cap("…"));
		// un canvi de filtre torna a la primera pàgina i queda a l'historial; el que s'escriu, no (hi hauria una entrada per lletra)
		const canvia = (mes) => { location.hash = adreca(nom, { ...q, pag: "", ...mes }); };
		const [ordre, dir] = [q.ordre || L.ordre, q.dir || (q.ordre || L.ordre) === "qui" ? q.dir || "asc" : "desc"];
		let torn = 0;
		async function omple() {
			const meu = ++torn, r = await api("api/admin/llista/" + nom + "?" + new URLSearchParams({ ...q, ordre, dir, ...Object.fromEntries(Object.entries(L.filtres || {}).map(([k, [, ops]]) => [k, q[k] || ops()[0]?.[0] || ""])) }));
			if (meu !== torn) return;
			const cols = L.cols(q), des = (r.pag - 1) * r.per, ordena = (k) => canvia({ ordre: k, dir: k === ordre && dir === "desc" ? "asc" : "desc" });
			const pagina = (p, x, si) => e("button", { type: "button", disabled: !si, onclick: () => canvia({ pag: p }) }, x);
			cos.replaceChildren(...[
				e("p", { className: "total-llista", role: "status" }, e("strong", {}, L.resum(r, q))),
				r.total > 0 && e("div", { className: "ordre-estret" }, tria("ordena per", cols.filter((c) => c[0] && c[1]).map((c) => [c[0], "ordre: " + c[1]]), ordre, (v) => canvia({ ordre: v, dir: "" })), en(dir === "desc" ? "▾" : "▴", () => ordena(ordre))),
				r.total > 0 && e("table", { className: "taula-admin taula-llista" }, e("thead", {}, e("tr", {}, cols.map(([k, x, , cls]) => e("th", { className: cls || "", ariaSort: k === ordre ? (dir === "desc" ? "descending" : "ascending") : "none" }, k ? en(x + (k === ordre ? (dir === "desc" ? " ▾" : " ▴") : ""), () => ordena(k)) : x)))),
					e("tbody", {}, r.files.map((x) => { const tr = e("tr", { className: L.obre ? "" : "quieta", onclick: L.obre && ((ev) => { if (!ev.target.closest("a, button")) location.hash = L.obre(x); }) }, cols.map(([, c, f, cls]) => { const d = td(cls || "", ...[f(x)].flat(9).filter(Boolean)); if (c) d.dataset.nom = c; return d; })); return tr; }))),
				!r.total && cap("res."),
				r.total > r.per && e("div", { className: "pagines-admin" }, pagina(r.pag - 1, "anteriors", r.pag > 1), g(n(des + 1) + "–" + n(Math.min(des + r.per, r.total)) + " de " + n(r.total)), pagina(r.pag + 1, "següents", des + r.per < r.total)),
			].filter(Boolean));
		}
		const data1 = (k, x) => e("label", {}, x, e("input", { type: "date", value: q.dia || q[k] || "", onchange: (ev) => canvia({ des: q.dia || q.des, fins: q.dia || q.fins, dies: "", hores: "", dia: "", [k]: ev.target.value }) }));
		// el que ve de la xifra i no té cap camp propi: una persona, una IP o les últimes 24 hores. La creu ho treu
		const fixats = [q.hores && ["hores", "les últimes " + q.hores + " hores"], q.usuari && ["usuari", "només " + (usuaris.find((u) => u.id === q.usuari)?.name || "una persona")], q.ip && ["ip", "només " + q.ip]].filter(Boolean);
		setTimeout(() => omple().catch((err) => diu(err.message, true)));
		return e("div", {}, L.vista && segments("com es veu", L.vista, q.vista || "persones", (v) => canvia({ vista: v })),
			L.periode && e("div", { className: "camps-admin periode-admin" }, segments("quants dies", DIES, q.dia || q.des || q.fins || q.hores ? null : q.dies ? Number(q.dies) : "", (v) => canvia({ dies: v, dia: "", des: "", fins: "", hores: "" })), q.dia || q.des || q.fins || st.dates ? e("span", { className: "dates-admin" }, data1("des", "des de "), data1("fins", "fins a ")) : en("altres dates", () => { st.dates = true; pinta(); })),
			(L.busca || L.filtres) && e("div", { className: "camps-admin" }, L.busca && e("input", { type: "search", placeholder: L.busca, ariaLabel: "busca per " + L.busca, value: q.cerca || "", oninput: (ev) => { ev.stopPropagation(); q.cerca = ev.target.value; q.pag = ""; history.replaceState(null, "", adreca(nom, q)); omple(); } }),
				Object.entries(L.filtres || {}).map(([k, [x, ops]]) => tria(x, ops().map(([v, t]) => [v, v ? t : x + ": " + t]), q[k] || ops()[0][0], (v) => canvia({ [k]: v })))),
			fixats.length > 0 && e("p", { className: "fixats-admin" }, fixats.map(([k, x]) => e("span", { className: "marca" }, x, " ", icona(NO, "treu-ho", () => canvia({ [k]: "" }))))),
			cos);
	}
	// un correu: tot el que se'n va desar
	function pintaMissatge() {
		const lloc = e("div", {}, cap("…"));
		api("api/admin/mail/" + (params().id)).then((m) => {
			const l = (a, b, no = m.contingut === "mai" ? "no es va desar" : "no n'hi ha") => fila(e("span", { className: "nom-dada gris" }, a), e("span", { className: "t" }, b || g(no)));
			const marc = m.contingut === "si" && e("iframe", { className: "marc-correu", title: "el correu, tal com es veu", srcdoc: m.html });
			if (marc) marc.setAttribute("sandbox", "");
			lloc.replaceChildren(...[
				bloc(m.assumpte || KINDS[m.tipus], l("estat", [estatCorreu(m.estat), m.estat === "retingut" ? " | no es va arribar a enviar" : ""]), l("quan", dataLlarga(m.at)), l("tipus", KINDS[m.tipus]), l("de", m.de, m.de === "" ? "no hi havia cap remitent" : undefined), l("per a", m.a), l("usuari", persona(m.qui)), l("assumpte", m.assumpte), l("IP que el va demanar", m.ip),
					l(m.estat === "retingut" ? "motiu" : "resposta del servidor", m.resposta), l("identificador", m.idMissatge, m.estat === "enviat" ? undefined : "no en té: no es va enviar")),
				m.contingut === "si" ? bloc("el missatge", cap("els enllaços amb accés al compte no es desen. el contingut s'esborra al cap de 30 dies."), marc, e("h4", {}, "text pla"), e("pre", { tabIndex: 0 }, m.text))
					: bloc("el missatge", cap(m.contingut === "mai" ? "d'aquest correu no se'n va desar el contingut: és d'abans que es comencés a fer." : "el contingut ja s'ha esborrat.")),
			]);
		}).catch((err) => diu(err.message, true));
		return lloc;
	}

	// ---- els apartats i la barra ----
	const SEC = {
		resum: ["resum", resum, () => pendents().length || ""],
		usuaris: ["usuaris", llista, () => n(usuaris.length)],
		plats: ["plats i temporades", () => dues(temporades(), platsAdmin())],
		correu: ["correu", () => dues(remitent(), cua())],
		seguretat: ["seguretat", () => dues(e("div", {}, ips(), rebutjats()), limits()), () => P.bloquejades.length || ""],
		api: ["API", clausUs, () => P.claus.length || ""],
		avisos: ["avisos", avisos, () => (P.avis ? 1 : "")],
		servidor: ["servidor", () => dues(e("div", {}, interruptors(), errorsServidor()), e("div", {}, estatServidor(), base()))],
		registre: ["registre", () => { if (sec() === "registre") return pintaLlista("accions"); }],
	};
	const sec = () => { const h = location.hash.slice(1).split("?")[0]; return Object.hasOwn(SEC, h) || Object.hasOwn(LLISTES, h) || h === "missatge" ? h : "resum"; };
	const ves = (s) => { st.brut = false; $("ordres-admin").value = ""; pintaOrdres(); if (sec() === s) pinta(); else location.hash = s; };
	const ACCIO = [["crea un compte", () => { st.crea = true; ves("usuaris"); }], ["bloqueja una IP", () => ves("seguretat")], ["canvia els límits", () => ves("seguretat")], ["fes una còpia de seguretat", () => { ves("servidor"); copia(); }], ["mode manteniment", () => ves("servidor")], ["crea una invitació", () => { ves("servidor"); convida(); }], ["escriu un avís", () => ves("avisos")], ["remitent dels correus", () => ves("correu")], ["temporades", () => ves("plats")], ["últims errors", () => ves("servidor")]];
	let triada = 0;
	function trobades() {
		const x = nu($("ordres-admin").value.trim());
		if (!x || !P) return [];
		return [...Object.entries(SEC).map(([k, s]) => [s[0], "apartat", () => ves(k)]), ...ACCIO.map(([a, f]) => [a, "acció", f])].filter(([a]) => nu(a).includes(x))
			.concat(usuaris.filter((u) => troba(u, x)).map((u) => [u.name || u.email, u.username ? "@" + u.username : u.email, () => obre(u.id)])).slice(0, 8);
	}
	function pintaOrdres() {
		const l = trobades(), hiHa = !!$("ordres-admin").value.trim();
		triada = Math.max(0, Math.min(triada, l.length - 1));
		$("resultats-admin").hidden = !hiHa;
		$("ordres-admin").ariaExpanded = String(hiHa);
		$("resultats-admin").replaceChildren(...l.map(([a, b, f], i) => e("li", { role: "option", id: "resultat-admin-" + i, ariaSelected: String(i === triada), onclick: f }, e("span", {}, a), e("small", {}, b))), ...(l.length ? [] : [e("li", { className: "gris" }, "res.")]));
		if (l.length) $("ordres-admin").setAttribute("aria-activedescendant", "resultat-admin-" + triada); else $("ordres-admin").removeAttribute("aria-activedescendant");
	}
	$("ordres-admin").oninput = () => { triada = 0; pintaOrdres(); };
	$("ordres-admin").onkeydown = (ev) => {
		const l = trobades();
		if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { triada += ev.key === "ArrowDown" ? 1 : -1; pintaOrdres(); ev.preventDefault(); }
		else if (ev.key === "Enter" && l[triada]) { ev.preventDefault(); l[triada][2](); }   // (si no, el mateix Enter premeria la creu de la fitxa)
		else if (ev.key === "Escape") { $("ordres-admin").value = ""; pintaOrdres(); }
	};
	document.addEventListener("click", (ev) => { if (!ev.target.closest(".barra-ordres")) $("resultats-admin").hidden = true; });
	document.addEventListener("keydown", (ev) => { if (ev.key === "/" && apartat === "admin" && !ev.target.closest("input, textarea, select, dialog")) { ev.preventDefault(); $("ordres-admin").focus(); } });
	$("tanca-fitxa-admin").innerHTML = NO;
	$("fitxa-admin").onclick = (ev) => { if (ev.target === $("fitxa-admin")) $("fitxa-admin").close(); };
	$("tanca-fitxa-admin").onclick = () => $("fitxa-admin").close();
	$("fitxa-admin").onclose = () => { st.sel = null; st.contrasenya = null; };
	$("cos-admin").addEventListener("input", () => { st.brut = true; });

	function pinta() {
		if (!P) return;
		const ara = sec(), ll = LLISTES[ara], menu = ll ? ll.de : ara === "missatge" ? "correu" : ara;
		$("menu-admin").replaceChildren(...Object.entries(SEC).map(([k, s]) => { const a = e("a", { href: "#" + k }, s[0], e("span", { className: k === "resum" ? "compte-admin" : "gris" }, s[2] ? String(s[2]()) : "")); if (k === menu) a.setAttribute("aria-current", ara === k ? "page" : "true"); return a; }));
		if (ll) $("cos-admin").replaceChildren(torna(ll.de), e("h2", {}, ll.titol), pintaLlista(ara));
		else if (ara === "missatge") $("cos-admin").replaceChildren(e("p", { className: "torna-admin" }, va("correus", {}, "← correus")), e("h2", {}, "un correu"), pintaMissatge());
		else $("cos-admin").replaceChildren(e("h2", {}, SEC[ara][0]), SEC[ara][1]());
		if (st.sel) pintaFitxa(); else if ($("fitxa-admin").open) $("fitxa-admin").close();
	}
	addEventListener("hashchange", () => {
		if (apartat !== "admin") return;
		st.brut = false;
		if (sec() !== "usuaris") { st.crea = false; st.sel = null; }
		pinta();
		$("menu-admin").querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
	});
	// es posa al dia sol, si no hi ha res a mig escriure ni cap pop-up
	setInterval(async () => {
		const lliure = () => apartat === "admin" && P && connexio && !fent && !st.brut && document.visibilityState === "visible" && !document.querySelector("dialog[open]") && !$("cos-admin").contains(document.activeElement?.closest("input, textarea, select"));
		if (!lliure()) return;
		try { const [p, u] = await Promise.all([api("api/admin/panel"), api("api/admin/users")]); if (lliure()) { P = p; usuaris = u; if (Object.hasOwn(SEC, sec())) pinta(); }   // (una llista no es mou mentre es mira)
		 } catch {}
	}, 20_000);
	return async () => { await demana(); pinta(); };
})();

$("form-contrasenya").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target;
	error();
	if (f.nova.value !== f.repeteix.value) return error("Les dues contrasenyes noves no coincideixen.");
	try {
		await api("api/account/password", { currentPassword: f.actual.value, newPassword: f.nova.value });
		f.reset();
		await inicia();
	} catch (err) { error(err.message); }
};
