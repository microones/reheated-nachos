// El panell d'admin

// ---- panell d'admin ----
// és a /app/admin (el servidor no la serveix a qui no és admin): s'hi arriba clicant el correu
async function carregaAdmin() {
	$("admin-estat").textContent = "";
	await Promise.all([carregaUsuaris(), carregaEstat(), carregaCorreu()]).catch((err) => error(err.message));
}

// mostra una contrasenya provisional perquè es pugui copiar i passar
function mostraContrasenya(text, email, password) {
	const copia = boto("copia-la", async () => { try { await navigator.clipboard.writeText(password); copia.textContent = "copiada"; } catch { copia.textContent = "no s'ha pogut copiar"; } });
	copia.classList.add("copia");
	$("admin-estat").replaceChildren(text + " " + email + ". contrasenya provisional: ", el("code", {}, password), copia,
		el("br"), el("small", { className: "gris" }, "no es tornarà a mostrar. l'haurà de canviar en entrar."));
}

// "avui", "ahir", "fa 3 dies", o la data si fa més d'un mes
function faTemps(ms) {
	if (!ms) return "—";
	const avui = new Date(); avui.setHours(0, 0, 0, 0);
	const dies = Math.ceil((avui - ms) / 86400000);
	if (dies <= 0) return "avui";
	if (dies === 1) return "ahir";
	if (dies < 31) return "fa " + dies + " dies";
	return new Date(ms).toLocaleDateString("ca", { day: "numeric", month: "short", year: "numeric" });
}

// ---- correu: qui envia, el model, i bloquejar IP a mà ----
async function carregaCorreu(c) {
	c = c || await api("api/admin/mail");
	const ON = { panell: "configurat al panell", env: "configurat al .env del servidor" };
	$("estat-correu").replaceChildren(...(c.configured
		? ["envia ", el("strong", {}, c.user), el("span", { className: "gris" }, " | " + ON[c.from])]
		: [el("span", { className: "vermell" }, c.broken ? "el remitent desat ja no es pot llegir: torna'l a posar" : "cap remitent: no s'envia cap correu")]));
	const f = $("form-correu");
	if (!f.user.value) f.user.value = c.user;
	f.pass.placeholder = c.from === "panell" ? "contrasenya d'aplicació (la mateixa si no l'escrius)" : "contrasenya d'aplicació";
	f.pass.required = c.from !== "panell";
	$("treu-correu").hidden = c.from !== "panell";
	$("treu-correu").previousSibling.textContent = c.from === "panell" ? " | " : "";
}
$("form-correu").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target, b = f.querySelector("button");
	error(); b.disabled = true;
	try { await carregaCorreu(await api("api/admin/mail", { user: f.user.value, pass: f.pass.value })); f.pass.value = ""; avis("Remitent desat: Gmail l'ha acceptat."); }
	catch (err) { error(err.message); }
	b.disabled = false;
};
$("veure-model").onclick = () => {
	const fr = $("model-correu");
	fr.hidden = !fr.hidden;
	if (!fr.hidden && !fr.src) fr.src = "api/admin/mail/preview";
};
$("prova-correu").onclick = async () => {
	error();
	try { const r = await api("api/admin/mail/test", {}); avis("Enviat a " + r.to + "."); await carregaEstat(); }
	catch (err) { error(err.message); }
};
$("treu-correu").onclick = async () => {
	if (!confirm("Treure el remitent? No s'enviarà cap correu fins que en posis un altre.")) return;
	try { $("form-correu").user.value = ""; await carregaCorreu(await api("api/admin/mail/remove", {})); await carregaEstat(); }
	catch (err) { error(err.message); }
};
$("form-ban").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target;
	error();
	try { await api("api/admin/ban", { ip: f.ip.value.trim(), hours: Number(f.hours.value) }); f.reset(); await carregaEstat(); avis("IP bloquejada."); }
	catch (err) { error(err.message); }
};

// ---- estat de l'app: qui hi entra, comptes nous, correus, IP bloquejades ----
async function carregaEstat() {
	const e = await api("api/admin/overview");
	const set = e.dies.slice(0, 7), suma = (k, dies = set) => dies.reduce((n, d) => n + d[k], 0);
	const xifra = (valor, nom, detall, alerta) => el("div", { className: alerta ? "alerta" : "" }, el("strong", {}, valor), el("small", {}, nom), ...(detall ? [el("br"), el("small", {}, detall)] : []));
	const nous = suma("nous");
	$("xifres-admin").replaceChildren(
		xifra(String(e.actius7), "han entrat en 7 dies", e.actius30 + " en 30 dies"),
		xifra(String(nous), "comptes nous en 7 dies", e.senseVerificar ? e.senseVerificar + " sense confirmar" : ""),
		xifra(e.correus24h + "/" + e.limitDiari, "correus en 24 h", e.smtp ? "" : "sense SMTP", e.correus24h >= e.limitDiari * 0.8 || !e.smtp),
		xifra(String(e.bloquejades.length), "IP bloquejades", suma("rebutjats") + " intents rebutjats en 7 dies", e.bloquejades.length > 0));
	const dia = (d) => new Date(d + "T12:00:00Z").toLocaleDateString("ca", { weekday: "short", day: "numeric", month: "numeric" });
	const quan = (ms) => new Date(ms).toLocaleString("ca", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
	const taula = (caps, files, classe = "") => el("table", { className: classe }, el("thead", {}, el("tr", {}, ...caps.map((c) => el("th", {}, c)))),
		el("tbody", {}, ...files.map((f) => el("tr", {}, ...f.map((c) => el("td", {}, c instanceof Node ? c : String(c)))))));
	const NOMS_CORREU = { verificacio: "confirmar el correu", canvi: "confirmar el correu nou", "avis-canvi": "avís de correu canviat", contrasenya: "canviar la contrasenya", "ja-existeix": "ja tens compte", alerta: "alertes", prova: "proves" };
	const RESULTATS = { limit: "massa intents", parany: "camp parany", ban: "IP bloquejada", temporal: "correu temporal" };
	$("detall-admin-cos").replaceChildren(
		el("h4", {}, "per dia (14 dies)"),
		taula(["", "entrats", "nous", "confirmats", "correus", "retinguts", "rebutjats"],
			// (només els dies en què ha passat alguna cosa)
			e.dies.filter((d) => d.actius + d.nous + d.correus + d.retinguts + d.rebutjats).map((d) => [dia(d.day), d.actius, d.nous, d.verificats, d.correus, d.retinguts, d.rebutjats]), "taula-dies"),
		el("h4", {}, "correus en 30 dies"),
		e.perTipus.length ? taula(["", ""], e.perTipus.map((t) => [NOMS_CORREU[t.kind] || t.kind, t.n])) : el("p", { className: "gris" }, "cap"),
		el("h4", {}, "IP bloquejades"),
		e.bloquejades.length ? taula(["", "motiu", "fins", ""], e.bloquejades.map((b) => [el("span", { className: "ip" }, b.ip), b.reason, quan(b.until),
			icona(NO, "desbloqueja-la", async () => { try { await api("api/admin/unban", { ip: b.ip }); await carregaEstat(); } catch (err) { error(err.message); } })])) : el("p", { className: "gris" }, "cap"),
		el("h4", {}, "darrers intents rebutjats"),
		e.intents.length ? taula(["", "IP", "", ""], e.intents.map((i) => [quan(i.at), el("span", { className: "ip" }, i.ip), i.action, RESULTATS[i.outcome] || i.outcome])) : el("p", { className: "gris" }, "cap"));
}

let usuaris = [];
async function carregaUsuaris() {
	usuaris = await api("api/admin/users");
	// els que escalfen ara, primer; després, per darrer plat
	usuaris.sort((a, b) => b.running - a.running || (b.lastAt || 0) - (a.lastAt || 0));
	const actius = usuaris.filter((u) => u.weekMs > 0).length;
	const escalfant = usuaris.filter((u) => u.running).length;
	const setmana = usuaris.reduce((s, u) => s + u.weekMs, 0);
	$("resum-admin").replaceChildren(
		el("strong", {}, String(usuaris.length)), " usuaris | ",
		el("strong", {}, String(actius)), " actius en 7 dies | ",
		el("strong", {}, hm(setmana)), " en 7 dies",
		...(escalfant ? [" | ", el("span", { className: "viu" }, escalfant + " escalfant ara")] : []));
	pintaUsuaris();
}

function pintaUsuaris() {
	const filtre = $("cerca-usuari").value.trim().toLowerCase();
	const trobats = usuaris.filter((u) => !filtre || u.email.includes(filtre) || u.name.toLowerCase().includes(filtre) || (u.username || "").startsWith(filtre.replace(/^@/, "")));
	$("cap-usuari").hidden = trobats.length > 0 || !filtre;
	$("usuaris").replaceChildren(...trobats.map((u) => {
		const tr = el("tr");
		const accions = td("accions");
		const confirma = (pregunta, fes) => accions.replaceChildren(pregunta + " ", Object.assign(icona(SI, "sí", fes), { className: "icona perill" }), icona(NO, "no", omple));
		function omple() {
			if (u.email === "demo@microones.cat") return accions.replaceChildren(el("span", { className: "gris" }, "protegit"));
			// (un compte eliminat ja no té ni nom ni correu de debò: no s'edita)
			const edita = u.email.endsWith("@eliminat.invalid") ? "" : icona(LLAPIS, "edita", editaUsuari);
			if (u.id === soc.id) return accions.replaceChildren(edita, " ", el("span", { className: "gris" }, "tu"));
			accions.replaceChildren(
				...(edita ? [edita, " "] : []),
				icona(CLAU, "nova contrasenya", () => confirma("nova contrasenya per a " + u.email + "?", async () => {
					try { mostraContrasenya("nova contrasenya per a", u.email, (await api("api/admin/users/" + u.id + "/reset", {})).password); await carregaUsuaris(); }
					catch (err) { error(err.message); }
				})),
				" ",
				icona(BROSSA, "esborra", () => confirma("esborrar " + u.email + " amb tots els seus plats?", async () => {
					try { await api("api/admin/users/" + u.id + "/delete", {}); $("admin-estat").textContent = "s'ha esborrat " + u.email + "."; await carregaUsuaris(); }
					catch (err) { error(err.message); }
				})));
		}
		omple();
		const marques = [];
		if (u.isAdmin) marques.push(el("span", { className: "marca" }, "admin"));
		if (u.email === "demo@microones.cat") marques.push(el("span", { className: "marca" }, "demo"));
		if (!u.emailVerified) marques.push(el("span", { className: "marca", title: "encara no ha confirmat el correu" }, "sense confirmar"));
		if (u.mustChangePassword) marques.push(el("span", { className: "marca vermella", title: "encara ha de canviar la contrasenya provisional" }, "provisional"));
		// la foto (o la inicial), el nom i, a sota, el correu i les xifres
		const mida = 32;
		const imatge = u.avatar
			? el("img", { className: "foto", src: "api/avatar/" + encodeURIComponent(u.id) + "?v=" + u.avatar, alt: "", width: mida, height: mida })
			: inicialDe(u.id, u.name || u.email, mida);
		const dades = () => el("span", { className: "dades-usuari" },
			el("span", { className: "nom-usuari" }, u.name || u.email, ...marques),
			el("span", { className: "correu-usuari" }, (u.username ? "@" + u.username + " | " : "") + u.email + " | " + u.plats + (u.plats === 1 ? " plat" : " plats") + " | " +
				(u.amics === 1 ? "1 amic" : u.amics + " amics") + " | alta " + faTemps(new Date(u.createdAt).getTime()) +
				(u.lastSeen ? " | entrada " + faTemps(new Date(u.lastSeen).getTime()) : "")));
		const qui = el("span", { className: "qui-usuari" }, imatge, dades());
		const usuari = td("usuari", qui);
		// canviar el nom i el correu, a la mateixa fila
		function editaUsuari() {
			const nom = el("input", { value: u.name, maxLength: 100, placeholder: "nom", ariaLabel: "nom" });
			const correu = el("input", { type: "email", value: u.email, maxLength: 200, placeholder: "correu", ariaLabel: "correu" });
			const tanca = () => { qui.replaceChildren(imatge, dades()); omple(); };
			const desa = async () => {
				error();
				try {
					const r = await api("api/admin/users/" + u.id + "/edit", { name: nom.value, email: correu.value });
					$("admin-estat").textContent = "s'han desat el nom i el correu de " + r.email + ".";
					await carregaUsuaris();
				} catch (err) { error(err.message); }
			};
			for (const i of [nom, correu]) i.onkeydown = (e) => { if (e.key === "Enter") desa(); if (e.key === "Escape") tanca(); };
			qui.replaceChildren(imatge, el("span", { className: "dades-usuari edicio-usuari" }, nom, correu));
			accions.replaceChildren(icona(SI, "desa", desa), icona(NO, "cancel·la", tanca));
			setTimeout(() => nom.focus());
		}
		const darrer = u.running ? el("span", { className: "viu" }, "escalfant ara") : faTemps(u.lastAt);
		const xifra = (etiqueta, text, cls = "temps") => { const c = td(cls, text); c.dataset.etiqueta = etiqueta; return c; };
		tr.append(usuari, xifra("7 dies:", u.weekMs ? hm(u.weekMs) : "—"), xifra("total:", u.totalMs ? hm(u.totalMs) : "—"), xifra("darrer plat:", darrer), accions);
		return tr;
	}));
}
$("cerca-usuari").oninput = pintaUsuaris;

$("form-nou-usuari").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target;
	error();
	try {
		const r = await api("api/admin/users", { email: f.email.value, name: f.nom.value });
		f.reset();
		mostraContrasenya("usuari creat:", r.email, r.password);
		await carregaUsuaris();
	} catch (err) { error(err.message); }
};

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
