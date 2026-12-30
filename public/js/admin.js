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
			falles.length && [quants(falles.length, "correu que no s'ha pogut enviar", "correus que no s'han pogut enviar") + " avui", "correu"],
			P.senseVerificar && [quants(P.senseVerificar, "compte sense confirmar el correu", "comptes sense confirmar el correu"), "usuaris", "sense confirmar"],
			forts.length && [quants(forts.length, "clau de l'API fa", "claus de l'API fan") + " moltes peticions", "api"],
			errs.length && [quants(errs.length, "error del servidor", "errors del servidor") + " en 24 hores", "servidor"],
			i.copies && (!copia || Date.now() - copia.at > 2 * DIA) && ["fa més de dos dies de l'última còpia", "servidor"],
		].filter(Boolean);
	}
	function xifres() {
		const x = (valor, nom, detall, alerta) => e("div", { className: "xifra-admin" + (alerta ? " alerta" : "") }, e("strong", {}, valor), nom, e("small", {}, detall));
		return e("div", { className: "xifres-admin" },
			x(n(P.actius7), "han entrat en 7 dies", n(P.actius30) + " en 30 dies"),
			x(n(suma(7, "nous")), "comptes nous en 7 dies", n(P.comptes) + " en total"),
			x(n(P.correus24h) + "/" + n(P.limitDiari), "correus en 24 h", P.correu.configured ? n(suma(30, "correus")) + " en 30 dies" : "cap remitent", !P.correu.configured || P.correus24h >= P.limitDiari * 0.8),
			x(n(P.bloquejades.length), "IP bloquejades", n(suma(7, "rebutjats")) + " intents rebutjats en 7 dies"));
	}
	function grafica() {
		const [nom, val] = GRAFICA[st.grafica], l = P.dies.slice(-st.quants), max = Math.max(1, ...l.map(val)), a = 1000 / l.length;
		const quan = (d) => new Date(d.day + "T12:00:00Z").toLocaleDateString("ca", { weekday: "short", day: "numeric", month: "numeric" });
		const total = nom + ", " + st.quants + " dies: " + n(Math.round(suma(st.quants, st.grafica) * 10) / 10);
		const peu = e("p", { className: "gris" }, total), caixa = e("div", { className: "barres-admin" });
		caixa.innerHTML = '<svg viewBox="0 0 1000 100" preserveAspectRatio="none" role="img">' + l.map((d, i) => { const y = val(d) / max * 100; return `<rect class="barra" x="${i * a + a * 0.12}" y="${100 - y}" width="${a * 0.76}" height="${y}"/><rect class="zona" data-i="${i}" x="${i * a}" y="0" width="${a}" height="100"/>`; }).join("") + "</svg>";
		caixa.firstChild.ariaLabel = total;
		// el dia que s'assenyala (o es toca), a sota
		const mira = (ev) => { const i = ev.target.dataset.i; peu.textContent = i === undefined ? total : quan(l[i]) + ": " + n(val(l[i])) + " " + nom; };
		caixa.onpointerover = caixa.onclick = mira;
		caixa.onpointerleave = (ev) => { if (ev.pointerType === "mouse") peu.textContent = total; };
		return bloc("activitat",
			e("div", { className: "tries-admin" }, segments("què", Object.entries(GRAFICA).map(([k, [x]]) => [k, x]), st.grafica, (v) => { st.grafica = v; repinta(); }), segments("quants dies", [[14, "14 dies"], [30, "30"], [90, "90"]], st.quants, (v) => { st.quants = v; repinta(); })),
			caixa, e("div", { className: "eix-admin" }, e("span", {}, quan(l[0])), e("span", {}, "màxim: " + n(max)), e("span", {}, "avui")), peu);
	}
	const resum = () => e("div", {}, xifres(), dues(
		bloc("cal mirar", pendents().map(([x, sec, filtre]) => fila(punt(), t(x), en("mira-ho", () => { if (filtre) st.filtre = filtre; ves(sec); }))), !pendents().length && cap("res: tot va bé.")),
		bloc("ara mateix", e("p", {}, quants(P.persones, "persona connectada", "persones connectades") + ", " + quants(P.pagines, "pàgina oberta", "pàgines obertes")),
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
			l("aquesta setmana", hm(u.weekMs)), l("en total", hm(u.totalMs) + ", " + quants(u.plats, "plat", "plats")), l("darrer plat", u.running ? e("span", { className: "viu" }, "escalfant ara") : fa(u.lastAt)), l("amics", n(u.amics)), l("alta", fa(new Date(u.createdAt).getTime())), l("última entrada", fa(vist(u))),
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
				e("small", {}, quants(p.tenen, "persona el té", "persones el tenen") + " al rebost | " + quants(p.n, "plat escalfat", "plats escalfats")),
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
	const cua = () => bloc("correus enviats", P.correu.ultims.slice(0, 20).map((m) => fila(g(data(m.at)), t(KINDS[m.kind] || m.kind, m.to), m.state === "enviat" ? e("span", { className: "be" }, "enviat") : e("span", { className: "vermell", title: m.why || "" }, m.state === "retingut" ? "retingut pel límit" : m.why || "no enviat"))), !P.correu.ultims.length && cap("cap."),
		P.perTipus.length > 0 && e("details", {}, e("summary", {}, "per tipus, 30 dies"), P.perTipus.map((x) => fila(t(KINDS[x.kind] || x.kind), n(x.n)))));
	const ips = () => bloc("IP bloquejades", P.bloquejades.map((b) => fila(t(b.ip, b.reason + " | fins al " + data(b.until)), en("desbloqueja-la", () => fes("unban", { ip: b.ip }, "desbloquejada.")))), !P.bloquejades.length && cap("cap."),
		formulari((f) => fes("ban", { ip: f.ip.value.trim(), hours: Number(f.hores.value) }, "IP bloquejada."), e("input", { name: "ip", placeholder: "IP", ariaLabel: "IP", maxLength: 45, required: true, autocomplete: "off" }), tria("quant de temps", [["24", "24 hores"], ["168", "una setmana"], ["0", "un any"]], "24", null, "hores"), e("button", {}, "bloqueja")));
	const RESULTATS = { limit: "massa intents", parany: "camp amagat", ban: "IP bloquejada", temporal: "correu d'un sol ús" }, ACCIONS = { registre: "registrar-se", recupera: "contrasenya oblidada", reenvia: "reenviar la confirmació", canvi: "canviar el correu" };
	const rebutjats = () => bloc("intents rebutjats", P.intents.map((i) => fila(g(data(i.at)), t(RESULTATS[i.outcome] || i.outcome, (ACCIONS[i.action] || i.action) + " | " + i.ip), !P.bloquejades.some((b) => b.ip === i.ip) && en("bloqueja-la", () => fes("ban", { ip: i.ip, hours: 24 }, "IP bloquejada 24 hores.")))), !P.intents.length && cap("cap en 7 dies."));
	const limits = () => bloc("límits", P.limits.map((l) => fila(e("label", { className: "t", htmlFor: "limit-" + l.clau }, l.nom, l.valor !== l.def && e("small", {}, "de sèrie, " + n(l.def))),
		e("input", { id: "limit-" + l.clau, type: "number", min: 1, max: l.max, value: l.valor, onchange: (ev) => fes("limits", { clau: l.clau, valor: Number(ev.target.value) }, "desat.") }))));
	const clausUs = () => bloc("claus en ús", e("p", { className: "gris" }, quants(P.claus.length, "clau", "claus") + ", " + quants(P.claus.reduce((s, k) => s + k.avui, 0), "petició avui", "peticions avui")),
		P.claus.map((k) => fila(t(k.name, k.de + " | " + (k.canWrite ? "llegir i fer canvis" : "només llegir") + " | " + (k.lastUsedAt ? "últim cop, " + fa(k.lastUsedAt) : "encara no s'ha fet servir")), e("span", {}, n(k.avui) + " avui", g(" | " + n(k.mes) + " en 30 dies")),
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
		return bloc("interruptors", fila(t("comptes nous", P.invitacions ? quants(P.invitacions, "invitació pendent", "invitacions pendents") : ""), segments("comptes nous", REG, P.registre, (v) => fes("signup", { valor: v }, "desat."))),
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
	const estatServidor = () => { const s = P.servidor, l = (a, b) => fila(e("span", { className: "t gris" }, a), e("span", {}, b)); return bloc("estat", l("versió de la web", s.versio), l("engegat fa", lapse(Date.now() - s.engegat)), l("memòria", mida(s.memoria)), l("temps de resposta", s.mitjana === null ? "—" : s.mitjana.toLocaleString("ca", { maximumFractionDigits: 1 }) + " ms de mitjana"), l("connexions en directe", n(P.pagines) + ", de " + quants(P.persones, "persona", "persones")), l("app d'Android", quants(s.android, "persona", "persones")), l("bun", s.bun)); };
	const baixant = (c) => formulari(async (f) => {
		const b = f.querySelector("button");
		b.disabled = true;
		try {
			const r = await fetch("api/admin/backup/download", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ nom: c.nom, password: f.password.value }) });
			if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "No s'ha pogut baixar.");
			const a = e("a", { href: URL.createObjectURL(await r.blob()), download: c.nom });
			a.click();
			setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
			st.brut = false; f.remove(); diu("còpia baixada.");
		} catch (err) { diu(err.message, true); b.disabled = false; }
	}, e("input", { type: "email", className: "usuari-ocult", autocomplete: "username", value: soc.email, hidden: true, readOnly: true }), e("input", { name: "password", type: "password", placeholder: "la teva contrasenya", ariaLabel: "la teva contrasenya", autocomplete: "current-password", required: true }), e("button", {}, "baixa-la"));
	const base = () => bloc("base de dades", fila(e("span", { className: "t gris" }, "mida"), mida(P.servidor.mida)), e("h4", {}, "còpies"),
		P.servidor.copies.map((c) => { const f = fila(t(data(c.at)), g(mida(c.mida)), en("baixa-la", () => { if (f.nextSibling?.tagName === "FORM") return f.nextSibling.remove(); const x = baixant(c); f.after(x); x.password.focus(); })); return f; }), !P.servidor.copies.length && cap("cap."),
		P.servidor.copies.length > 0 && e("p", { className: "gris peu-admin" }, "una còpia té totes les dades de tothom: desa-la en un lloc segur."),
		e("div", { className: "accions-admin" }, bo("fes-ne una ara", copia), bo("comprova la base de dades", async () => { const r = await fes("check"); if (r) diu(r.mal ? "hi ha un problema: " + r.mal : "tot bé.", !!r.mal); })));
	const copia = () => fes("backup", {}, "còpia feta.");
	const errorsServidor = () => bloc("últims errors", P.errors.length ? [e("pre", { tabIndex: 0 }, P.errors.map((x) => data(x.at) + "  " + x.text).join("\n\n")), en("buida'ls", () => fes("errors/clear", {}, "fet."))] : cap("cap."));
	const apunts = () => bloc("què s'ha fet", P.apunts.map((a) => fila(g(data(a.at)), t((a.admin || "algú que ja no hi és") + " " + a.text))), !P.apunts.length && cap("encara res."));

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
		registre: ["registre", apunts],
	};
	const sec = () => { const h = location.hash.slice(1); return Object.hasOwn(SEC, h) ? h : "resum"; };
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
		const ara = sec();
		$("menu-admin").replaceChildren(...Object.entries(SEC).map(([k, s]) => { const a = e("a", { href: "#" + k }, s[0], e("span", { className: k === "resum" ? "compte-admin" : "gris" }, s[2] ? String(s[2]()) : "")); if (k === ara) a.setAttribute("aria-current", "page"); return a; }));
		$("cos-admin").replaceChildren(e("h2", {}, SEC[ara][0]), SEC[ara][1]());
		if (st.sel) pintaFitxa(); else if ($("fitxa-admin").open) $("fitxa-admin").close();
	}
	addEventListener("hashchange", () => {
		if (apartat !== "admin") return;
		st.brut = false;
		if (sec() !== "usuaris") { st.crea = false; }
		pinta();
		$("menu-admin").querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
	});
	// es posa al dia sol, si no hi ha res a mig escriure ni cap pop-up
	setInterval(async () => {
		const lliure = () => apartat === "admin" && P && connexio && !fent && !st.brut && document.visibilityState === "visible" && !document.querySelector("dialog[open]") && !$("cos-admin").contains(document.activeElement?.closest("input, textarea, select"));
		if (!lliure()) return;
		try { const [p, u] = await Promise.all([api("api/admin/panel"), api("api/admin/users")]); if (lliure()) { P = p; usuaris = u; pinta(); } } catch {}
	}, 20_000);
	return async () => { await demana(); pinta(); };
})();

$("form-contrasenya").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target;
	error();
	if (f.nova.value !== f.repeteix.value) return error("Les dues contrasenyes noves no coincideixen.");
	try {
		await api("api/account/password", { currentPassword: contrasenyaLogin || f.actual.value, newPassword: f.nova.value });
		contrasenyaLogin = null;
		f.reset();
		await inicia();
	} catch (err) { error(err.message); }
};
