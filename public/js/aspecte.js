// El color, el mode fosc, els botons tàctils i la pantalla sempre encesa

// ---- tema de color ----
// el color del tema és qualsevol #rrggbb; el de sempre és aquest vermell
const VERMELL = "#f0302a";
const esColor = (c) => typeof c === "string" && /^#[0-9a-f]{6}$/.test(c);
// barreja dos colors #rrggbb (t = quant del segon)
// com de clar és un color (0 = negre, 1 = blanc), tal com es veu
const claror = (c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255); return 0.299 * r + 0.587 * g + 0.114 * b; };
const barreja = (a, b, t) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
// el logo, el fum i la icona de la pestanya són SVG vermells: es tornen a pintar amb el color del tema
const svgsOriginals = {};
let iconesTema = {};   // nom del fitxer -> URL de la versió pintada (buit = els originals)
async function pintaSvg(nom, color) {
	svgsOriginals[nom] ??= fetch(nom).then((r) => r.text());
	const text = (await svgsOriginals[nom]).replaceAll(VERMELL, color);
	return URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
}
// el microones escalfant: un dibuix en blanc i negre amb el menjar vermell. Cada píxel és una barreja
// d'un gris i el vermell; es treu quant vermell té i aquest tros es canvia pel color del tema
const MICROONES_ESCALFANT = "microones-reheating-nachos-a-ma-bw-1.webp?v=2";
const imatgesMicroones = {};
// en mode fosc, a més, les línies i el paper s'inverteixen (el blanc es fa el fons fosc), però el color es queda viu
const MICROONES_BUIT = "microones-a-ma-bw-1.webp?v=2";
async function pintaMicroones(src, color, fosc) {
	imatgesMicroones[src] ??= new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = src; });
	const img = await imatgesMicroones[src];
	const cv = document.createElement("canvas"); cv.width = img.naturalWidth; cv.height = img.naturalHeight;
	const cx = cv.getContext("2d"); cx.drawImage(img, 0, 0);
	const dades = cx.getImageData(0, 0, cv.width, cv.height), px = dades.data;
	const T = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
	const R = [245, 30, 30];   // el vermell del dibuix
	const FONS = 21, LINIA = 236;   // el fons de la pàgina en mode fosc i el color de les línies
	const inverteix = (g) => (fosc ? FONS + ((255 - g) * (LINIA - FONS)) / 255 : g);
	for (let i = 0; i < px.length; i += 4) {
		const gb = (px[i + 1] + px[i + 2]) / 2;
		const a = Math.min(1, (px[i] - gb) / (R[0] - R[1]));
		if (a <= 0.02) {   // gris: es queda igual (o s'inverteix)
			if (fosc) { const g = inverteix((px[i] + px[i + 1] + px[i + 2]) / 3); px[i] = px[i + 1] = px[i + 2] = Math.round(g); }
			continue;
		}
		const gris = inverteix(a >= 0.98 ? 0 : Math.max(0, Math.min(255, (gb - a * R[1]) / (1 - a))));
		for (let k = 0; k < 3; k++) px[i + k] = Math.round(a * T[k] + (1 - a) * gris);
	}
	cx.putImageData(dades, 0, 0);
	const blob = await new Promise((ok) => cv.toBlob(ok, "image/webp", 0.9));
	return URL.createObjectURL(blob);
}
const srcIcona = (nom) => iconesTema[nom] || nom;
const imgFum = () => { const i = el("img", { src: srcIcona("fum.svg"), alt: "", className: "fum-viu" }); i.dataset.icona = "fum.svg"; return i; };
let temaActual = { tema: VERMELL, mantenir: false, fosc: false };
// ---- mode fosc: el del sistema, o el que es tria a la configuració (en aquest dispositiu) ----
const esFosc = () => document.documentElement.classList.contains("fosc");
const sistemaFosc = matchMedia("(prefers-color-scheme: dark)");
let sistemaApp = null;   // a l'app d'Android, el que diu el mòbil (el WebView no sempre avisa quan canvia)
function aplicaAparenca() {
	const triat = localStorage.getItem("aparenca");
	const fosc = triat === "fosc" || (triat !== "clar" && (sistemaApp ?? sistemaFosc.matches));
	document.documentElement.classList.toggle("fosc", fosc);
	$("color-barra").content = fosc ? "#151515" : "#ffffff";
	if (fosc !== temaActual.fosc) { canviaDibuixos(); aplicaTema(temaActual.tema, temaActual.mantenir); diuAspecte(); enviaGuio(); }
}
sistemaFosc.addEventListener("change", aplicaAparenca);
// (i en tornar a l'app, per si el sistema ha canviat mentre no hi era i no ha avisat)
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") aplicaAparenca(); });
addEventListener("focus", aplicaAparenca);
// (triat en una altra pestanya)
addEventListener("storage", (e) => { if (e.key === "aparenca") { marcaAparenca(); aplicaAparenca(); } });
function marcaAparenca() {
	const triat = localStorage.getItem("aparenca") || "sistema";
	for (const b of document.querySelectorAll("#tria-aparenca button")) b.ariaPressed = String(b.dataset.aparenca === triat);
}
for (const b of document.querySelectorAll("#tria-aparenca button")) b.onclick = () => {
	if (b.dataset.aparenca === "sistema") localStorage.removeItem("aparenca"); else localStorage.setItem("aparenca", b.dataset.aparenca);
	marcaAparenca();
	aplicaAparenca();
	diuDesat($("fila-aparenca"));
};
marcaAparenca();
// ---- botons grossos per al dit o petits per al ratolí (en aquest dispositiu) ----
const esTactil = matchMedia("(pointer: coarse)");
function aplicaBotons() {
	const triat = localStorage.getItem("botons"), si = !!APP || triat === "tactil" || (triat !== "ratoli" && esTactil.matches);
	document.documentElement.classList.toggle("tactil", si);
	for (const b of document.querySelectorAll("#tria-botons button")) b.ariaPressed = String((b.dataset.botons === "tactil") === si);
}
esTactil.addEventListener("change", aplicaBotons);
addEventListener("storage", (e) => { if (e.key === "botons") aplicaBotons(); });
for (const b of document.querySelectorAll("#tria-botons button")) b.onclick = () => {
	localStorage.setItem("botons", b.dataset.botons);
	aplicaBotons();
	diuDesat($("fila-botons"));
};
$("fila-botons").hidden = !!APP;
aplicaBotons();
async function aplicaTema(tema, mantenir) {
	if (!esColor(tema)) tema = VERMELL;
	temaActual = { tema, mantenir, fosc: esFosc() };
	// en mode fosc, un tema fosc (el negre) no es veuria sobre el fons: se n'agafa una versió clara
	const fosc = esFosc();
	const color = fosc && claror(tema) < 0.28 ? barreja(tema, "#ffffff", 0.65) : tema;
	[COLOR_FONS, COLOR_ANTERIOR, COLOR_RESTA, COLOR_GRAELLA, COLOR_BUIT, COLOR_RESSALT] = fosc
		? ["#151515", "#ececec", "#454545", "#2a2a2a", "#262626", "#222222"]
		: ["#ffffff", "#000000", "#d9d9d9", "#e8e8e8", "#ebebeb", "#f4f4f4"];
	document.documentElement.style.setProperty("--tema", color);
	document.documentElement.style.setProperty("--sobre-tema", claror(color) > 0.55 ? "#000" : "#fff");   // text que es llegeixi a sobre del tema
	document.documentElement.style.setProperty("--tema-clar", barreja(color, COLOR_FONS, 0.88));
	COLOR_ACTUAL = color;
	// més hores, més intens. En mode clar: un color fosc no es pot enfosquir més (el negre quedaria igual a tots
	// els nivells), així que llavors els nivells van del clar al color; un de clar, del color al fosc.
	// En mode fosc, del fons al color i més enllà, cap al blanc
	const ll = claror(color);
	CALOR = fosc ? [COLOR_BUIT, barreja(color, COLOR_FONS, 0.72), barreja(color, COLOR_FONS, 0.45), color, barreja(color, "#ffffff", 0.45)]
		: ll < 0.3 ? [COLOR_BUIT, barreja(color, "#ffffff", 0.75), barreja(color, "#ffffff", 0.5), barreja(color, "#ffffff", 0.25), color]
		: ll > 0.75 ? [COLOR_BUIT, color, barreja(color, "#000000", 0.25), barreja(color, "#000000", 0.45), barreja(color, "#000000", 0.65)]
		: [COLOR_BUIT, barreja(color, "#ffffff", 0.45), color, barreja(color, "#000000", 0.3), barreja(color, "#000000", 0.6)];
	// les icones i el menjar que s'escalfa: del color del tema, o vermells si es vol mantenir l'original.
	// En mode fosc, el microones (també el buit) es pinta sempre: les línies es fan clares
	const colorIcones = mantenir ? VERMELL : color;
	const anteriors = Object.values(iconesTema);
	const microones = fosc ? [MICROONES_BUIT, ...IMATGES_ESCALFANT] : colorIcones === VERMELL ? [] : IMATGES_ESCALFANT;
	const noves = Object.fromEntries(await Promise.all([
		...(colorIcones === VERMELL ? [] : ["fum.svg", "natxo.svg", "icona.svg"].map(async (n) => [n, await pintaSvg(n, colorIcones)])),
		...microones.map((im) => pintaMicroones(im, colorIcones, fosc).then((u) => [im, u], () => [im, im]))]));
	if (temaActual.tema !== tema || temaActual.mantenir !== mantenir || temaActual.fosc !== fosc) { for (const u of Object.values(noves)) if (u.startsWith("blob:")) URL.revokeObjectURL(u); return; }   // n'ha arribat un altre mentrestant
	iconesTema = noves;
	for (const img of document.querySelectorAll("img[data-icona]")) img.src = srcIcona(img.dataset.icona);
	$("microones").src = srcIcona(enMarxa || pomodoro ? imatgeEscalfant() : MICROONES_BUIT);
	// la icona de la pestanya: l'SVG pintat, o els fitxers de sempre
	$("favicon-ico").href = iconesTema["icona.svg"] || "favicon.ico";
	$("favicon-png").href = iconesTema["icona.svg"] || "favicon.png";
	for (const u of anteriors) if (u.startsWith("blob:")) URL.revokeObjectURL(u);
	if (veuGrafiques()) mostraEstadistiques();
}
// es recorda a cada dispositiu, perquè surti bé de seguida (abans que respongui el servidor)
function recordaTema(tema, mantenir) {
	if (tema === VERMELL && !mantenir) localStorage.removeItem("tema");
	else localStorage.setItem("tema", JSON.stringify({ tema, mantenir }));
}

// ---- pantalla sempre encesa (per dispositiu: s'activa a la configuració; apagada per defecte) ----
// Mentre es reprodueix un vídeo, el mòbil no apaga la pantalla. És negre, mut, de 16x16 i un fotograma per segon,
// i va aquí dins perquè funcioni sense internet. Chrome només compta els vídeos muts si són a la vista i ocupen
// més del 20% de la finestra: per això fa tota la pantalla, transparent (no pot ser d'un píxel ni amb display: none).
// Safari no compta els vídeos muts: allà ho fa el Wake Lock (només amb https).
const VIDEO_PANTALLA = "data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAATuEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHGTbuMU6uEElTDZ1OsggEiTbuMU6uEHFO7a1OsggTY7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBNgIRMYXZmV0GETGF2ZkSJiEDdTAAAAAAAFlSua9euAQAAAAAAAE7XgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhDuaygDgkLCBELqBEJqBAlWwhFW5gQFV7oEA7AEAAAAAAAACAAASVMNn0HNzzWPAi2PFiAAAAAAAAAABZ8iYRaOHRU5DT0RFUkSHi0xhdmMgbGlidnB4Z8ihRaOIRFVSQVRJT05Eh5MwMDowMDozMC4wMDAwMDAwMDAAH0O2dUCv54EAo6OBAACAEAIAnQEqEAAQAABHCIWFiJmEiAICAAwNYAD+/6tQgKOZgQPoALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgQfQALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgQu4ALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgQ+gALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgROIALEBAAEQEAAYADA/9AwAAAD+/6tQgB9DtnVApeeCF3CjmYEAAACxAQABEBAAGAAwP/QMAAAA/v+rUICjmIED6ACRAQABEBAUYADA/9AwAAD+/6tQgKOZgQfQALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgQu4ALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgQ+gALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgROIALEBAAEQEAAYADA/9AwAAAD+/6tQgB9DtnVApeeCLuCjmYEAAACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYED6ACxAQABEBAAGAAwP/QMAAAA/v+rUICjmIEH0ACRAQABEBAUYADA/9AwAAD+/6tQgKOZgQu4ALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgQ+gALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgROIALEBAAEQEAAYADA/9AwAAAD+/6tQgB9DtnVApeeCRlCjmYEAAACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYED6ACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYEH0ACxAQABEBAAGAAwP/QMAAAA/v+rUICjmIELuACRAQABEBAUYADA/9AwAAD+/6tQgKOZgQ+gALEBAAEQEAAYADA/9AwAAAD+/6tQgKOZgROIALEBAAEQEAAYADA/9AwAAAD+/6tQgB9DtnVApeeCXcCjmYEAAACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYED6ACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYEH0ACxAQABEBAAGAAwP/QMAAAA/v+rUICjmYELuACxAQABEBAAGAAwP/QMAAAA/v+rUICjmIEPoACRAQABEBAUYADA/9AwAAD+/6tQgKOZgROIALEBAAEQEAAYADA/9AwAAAD+/6tQgBxTu2uRu4+zgQC3iveBAfGCAXfwgQM=";
const pantallaEncesa = () => localStorage.getItem("pantalla-encesa") === "1";
let videoPantalla = null, bloqueigPantalla = null, demanantBloqueig = false;
async function aplicaPantalla() {
	if (!pantallaEncesa()) {
		if (videoPantalla) { videoPantalla.pause(); videoPantalla.remove(); videoPantalla = null; }
		if (bloqueigPantalla) { bloqueigPantalla.release().catch(() => {}); bloqueigPantalla = null; }
		return;
	}
	if (document.visibilityState !== "visible") return;
	if (!videoPantalla) {
		videoPantalla = el("video", { id: "video-pantalla", muted: true, loop: true, playsInline: true, disablePictureInPicture: true, disableRemotePlayback: true, tabIndex: -1, src: VIDEO_PANTALLA });
		videoPantalla.setAttribute("aria-hidden", "true");
		document.body.append(videoPantalla);
	}
	if (videoPantalla.paused) videoPantalla.play().catch(() => {});   // si no el deixa, en tocar la pàgina
	if (!navigator.wakeLock || demanantBloqueig || (bloqueigPantalla && !bloqueigPantalla.released)) return;
	demanantBloqueig = true;
	try {
		bloqueigPantalla = await navigator.wakeLock.request("screen");
		if (!pantallaEncesa()) aplicaPantalla();   // s'ha desactivat mentrestant
	} catch {}   // amb poca bateria el pot negar: queda el vídeo
	finally { demanantBloqueig = false; }
}
// en tornar a la pàgina (el navegador ho atura en segon pla), i en tocar-la, si abans no l'havia deixat
document.addEventListener("visibilitychange", aplicaPantalla);
document.addEventListener("click", () => { if (pantallaEncesa()) aplicaPantalla(); });
addEventListener("storage", (e) => { if (e.key === "pantalla-encesa") aplicaPantalla(); });   // canviat en una altra pestanya
