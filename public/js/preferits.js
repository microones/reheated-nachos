// Els plats preferits

// ---- plats preferits (receptes): el plat, l'etiqueta i els números. L'estrella del costat del selector obre
// el pop-up, i el botó de dins hi desa el que hi ha triat; triar-ne un el posa a punt per començar
let receptes = [];
const modeRecepta = (r) => r.blocks ? "pomodoro" : r.minutes ? "temporitzador" : "cronometre";
const detallRecepta = (r) => modeRecepta(r) === "pomodoro" ? [r.blocks + " × " + r.minutes + " min", ...(r.breakMinutes ? [el("span", { className: "descans-recepta", title: "descans", innerHTML: DESCANS }), r.breakMinutes + " min"] : [])]
	: modeRecepta(r) === "temporitzador" ? [r.minutes + " min"] : [];
async function carregaReceptes() { receptes = await api("api/recipes"); pintaReceptes(); }
async function treuRecepta(r) {
	error();
	try { receptes = await api("api/recipes/" + r.id + "/delete", {}); pintaReceptes(); } catch (err) { error(err.message); }
}
function pintaReceptes() {
	$("receptes").replaceChildren(...receptes.map((r) => {
		const m = menjarDe(r.food);
		const treu = el("button", { type: "button", title: "treu-lo", ariaLabel: "treu-lo dels preferits", innerHTML: BROSSA });
		treu.onclick = (e) => { e.stopPropagation(); treuRecepta(r); };
		const li = el("li", { tabIndex: 0, role: "button" }, el("img", { src: iconaSelector(m), alt: m.nom }),
			el("span", { className: "text-recepta" }, el("span", { className: "nom-recepta" }, r.label || m.nom), el("span", { className: "detall-recepta" }, ...detallRecepta(r))), treu);
		// un de temporada, quan no n'és: es queda per quan torni
		if (!disponible(m)) { li.classList.add("fora"); li.title = "ara no és de temporada"; li.ariaDisabled = "true"; return li; }
		li.onclick = () => posaRecepta(r);
		li.onkeydown = (e) => { if (e.target === li && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); posaRecepta(r); } };
		return li;
	}));
	pintaPreferit();
}
// el preferit que és igual que el que hi ha triat ara (si n'hi ha)
function preferitActual() {
	const a = receptaActual();
	return receptes.find((r) => r.food === a.food && r.label === a.label && ["blocks", "minutes", "breakMinutes"].every((c) => (r[c] ?? null) === (a[c] ?? null)));
}
// mentre s'escalfa un plat no es pot triar res: ni l'estrella ni els preferits
function pintaPreferit() {
	const actiu = !!(enMarxa || pomodoro), b = $("boto-preferit"), ja = !actiu && !!preferitActual();
	b.hidden = esDemo();
	b.disabled = actiu;
	b.innerHTML = ja ? ESTRELLA_PLENA : ESTRELLA;
	b.classList.toggle("es-preferit", ja);   // plena: el que hi ha triat ja és un preferit
	b.title = b.ariaLabel = "plats preferits";
	pintaAfegeix(ja);
	$("gat-preferits").hidden = receptes.length > 0;
	const obrible = !actiu && !esDemo() && receptes.length > 0, m = $("microones");
	m.classList.toggle("amb-preferits", obrible);
	m.tabIndex = obrible ? 0 : -1;
	m.title = obrible ? "plats preferits" : "";
	if (actiu || esDemo()) $("preferits").close();
}
// el botó de dins del pop-up diu què s'hi desarà
function pintaAfegeix(ja) {
	const b = $("afegeix-preferit"), a = receptaActual(), m = menjarDe(a.food);
	b.disabled = ja;
	b.replaceChildren(...(ja ? ["el plat triat ja és als preferits"]
		: ["+ afegeix", el("img", { src: iconaSelector(m), alt: "" }), el("span", { className: "nom-recepta" }, a.label || m.nom), el("span", { className: "detall-recepta" }, ...detallRecepta(a))]));
}
function obrePreferits() { if (!$("preferits").open) $("preferits").showModal(); }
$("microones").onclick = () => {
	if (!$("microones").classList.contains("amb-preferits")) return;
	obrePreferits();
};
$("microones").onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("microones").click(); } };

$("tanca-preferits").innerHTML = NO;
$("tanca-preferits").onclick = () => $("preferits").close();
// tocar fora del pop-up (el fons és el mateix <dialog>) el tanca
$("preferits").onclick = (e) => { if (e.target === $("preferits")) $("preferits").close(); };
$("boto-preferit").onclick = () => { error(); pintaPreferit(); obrePreferits(); };
$("afegeix-preferit").onclick = desaRecepta;
$("form-crono").addEventListener("input", () => { pintaPreferit(); pintaRellotgeParat(); });
// el que hi ha triat ara, com a recepta
function receptaActual() {
	const r = { food: menjar, label: $("etiqueta").value.trim() };
	const mode = modeDe(menjar);
	if (mode === "pomodoro") Object.assign(r, planPomodoro());
	if (mode === "temporitzador") r.minutes = Number($("crispetes-minuts").value);
	return r;
}
async function desaRecepta() {
	error();
	const falla = (msg) => { $("preferits").close(); error(msg); };   // (l'error surt a la pàgina, a sota del pop-up)
	const r = receptaActual(), mode = modeDe(menjar);
	if (mode === "pomodoro" && POMO_CAMPS.some(([id]) => !$(id).checkValidity() || $(id).value === "")) return falla("Revisa els blocs del pomodoro.");
	if (mode === "temporitzador" && (!$("crispetes-minuts").checkValidity() || $("crispetes-minuts").value === "")) return falla("Revisa els minuts del temporitzador.");
	try {
		receptes = await api("api/recipes", { food: r.food, label: r.label,
			...(mode === "pomodoro" ? { pomodoro: { blocks: r.blocks, minutes: r.minutes, breakMinutes: r.breakMinutes } } : {}),
			...(mode === "temporitzador" ? { minutes: r.minutes } : {}) });
		pintaReceptes();
	} catch (err) { falla(err.message); }
}
function posaRecepta(r) {
	const mode = modeRecepta(r);
	if (menjarDe(r.food).temporada) localStorage.setItem("mode-" + r.food, mode);
	triaMenjar(r.food, true);
	$("etiqueta").value = r.label;
	if (mode === "pomodoro") { $("pomo-blocs").value = r.blocks; $("pomo-minuts").value = r.minutes; $("pomo-descans").value = r.breakMinutes; }
	if (mode === "temporitzador") $("crispetes-minuts").value = r.minutes;
	pintaPreferit();
	pintaRellotgeParat();
	$("preferits").close();
	$("boto-crono").focus();
}
