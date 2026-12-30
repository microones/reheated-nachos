// Entrar, registrar-se i la contrasenya oblidada: /app/entra, /app/registre, /app/recupera i /app/contrasenya-nova (on porta
// l'enllaç del correu). Cadascuna és una pàgina petita que ja surt del servidor amb el seu formulari a la vista, sense esperar
// cap codi ni cap petició, i sense cap altre formulari de contrasenya: així els gestors de contrasenyes el troben sempre.
// Els formularis s'envien de debò (POST) i, si va bé, es va a una altra pàgina: llavors s'ofereixen a desar-la.
//
// La feina la fan els mateixos endpoints de sempre (`crida`, a server.ts), amb els seus límits i comprovacions. La contrasenya
// no es desa enlloc, no torna mai a la pàgina i no surt mai a l'adreça.
import { actiu, invitacioVal, registre } from "./ajustos";
import { auth, BAD_GENDER, BASE, GENDERS, PORT } from "./auth";
import { vestit } from "./web";

const RUTES = ["entra", "registre", "recupera", "contrasenya-nova"] as const;
type Ruta = (typeof RUTES)[number];
const DE_RUTA = new RegExp(`^/(${RUTES.join("|")})(/?)$`);
export const esEntrada = (path: string) => DE_RUTA.test(path);

// el que es diu en arribar des d'un altre lloc (?avis=... o ?error=...): només aquests textos, mai el de l'adreça
const AVISOS: Record<string, string> = {
  confirma: "T'hem enviat un correu per confirmar l'adreça.",
  recupera: "Si hi ha un compte amb aquest correu, t'hi hem enviat un enllaç per canviar la contrasenya.",
  canviada: "Contrasenya canviada. Ja pots entrar.",
  correu: "Correu canviat.",
};
const ERRORS: Record<string, string> = { enllac: "L'enllaç ha caducat o ja s'ha fet servir." };
// (un compte sense confirmar contesta igual que una contrasenya equivocada: si no, es podria saber qui té compte)
const MALAMENT = "L'usuari o la contrasenya no són correctes. Si el compte és nou, abans has de confirmar el correu amb l'enllaç que t'hem enviat.";
const CODIS: Record<string, string> = {
  COMPTE_SUSPES: "Aquest compte està suspès.",
  INVALID_EMAIL: "El correu no és vàlid.",
  PASSWORD_TOO_SHORT: "La contrasenya ha de tenir almenys 8 caràcters.",
  PASSWORD_TOO_LONG: "La contrasenya és massa llarga.",
};
const NO_COINCIDEIXEN = "Les dues contrasenyes no coincideixen.";

const de = (textos: Record<string, string>, k: string | null) => (k && Object.hasOwn(textos, k) ? textos[k] : undefined);

type Estat = { error?: string; avis?: string; valors?: Record<string, string>; cap?: string; token?: string; invitacio?: string };
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const amagat = (nom: string, valor?: string) => (valor ? `<input type="hidden" name="${nom}" value="${esc(valor)}">` : "");
// el parany: només l'omplen els bots
const PARANY = `<p class="parany" aria-hidden="true"><input name="web" tabindex="-1" autocomplete="off"></p>`;
const potRegistrar = (invitacio?: string) => registre() === "obert" || (registre() === "invitacio" && invitacioVal(invitacio ?? null));
const demo = () => (actiu("demo") ? `
		<div class="bloc-entrada"><a class="boto-demo" href="demo">prova la demo</a><small>sense crear cap compte</small></div>` : "");
const TRACTES = [["f", "ella (la Maia)"], ["m", "ell (el Pau)"], ["i", "elli (li Mar)"], ["e", "elle (le Mar)"], ["altres", "només el meu nom, sense article"]] as const;

// (el nom, l'id i l'autocomplete són els que busquen els navegadors i els gestors de contrasenyes)
const COSSOS: Record<Ruta, { titol: string; cos: (e: Estat, v: (k: string) => string) => string }> = {
  entra: { titol: "", cos: (e, v) => `<form id="form-login" method="post" action="entra">
			<p><input id="username" name="username" type="text" placeholder="usuari o correu" aria-label="usuari o correu" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="200" value="${v("username")}" required></p>
			<p><input id="password" name="password" type="password" placeholder="contrasenya" aria-label="contrasenya" autocomplete="current-password" minlength="8" required></p>
			${amagat("cap", e.cap)}
			<p><button id="boto-login">entra</button></p>
		</form>
		<p class="oblidada"><a href="recupera">has oblidat la contrasenya?</a></p>${potRegistrar() ? `
		<p class="bloc-entrada">no tens compte? <a href="registre">registra't</a></p>` : ""}${demo()}` },
  registre: { titol: "crea un compte", cos: (e, v) => potRegistrar(e.invitacio) ? `<form id="form-registre" method="post" action="registre">
			<p><input name="nom" placeholder="nom" aria-label="nom" autocomplete="name" maxlength="100" value="${v("nom")}" required></p>
			<p><span class="amb-arrova"><input name="usuari" placeholder="nom d'usuari" aria-label="nom d'usuari" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="21" title="de 3 a 20 caràcters: lletres sense accent, números, punts i guions baixos" value="${v("usuari")}" required></span></p>
			<p><select name="genere" class="tria-genere" aria-label="com vols que parlem de tu?" autocomplete="off" required><option value="" disabled${v("genere") ? "" : " selected"} hidden>com vols que parlem de tu?</option>${TRACTES.map(([g, t]) => `<option value="${g}"${v("genere") === g ? " selected" : ""}>${t}</option>`).join("")}</select></p>
			<p><input name="email" type="email" placeholder="correu" aria-label="correu" autocomplete="email" maxlength="200" value="${v("email")}" required></p>
			<p><input name="password" type="password" placeholder="contrasenya" aria-label="contrasenya" autocomplete="new-password" minlength="8" maxlength="128" required></p>
			<p><input name="repeteix" type="password" placeholder="repeteix-la" aria-label="repeteix la contrasenya" autocomplete="new-password" minlength="8" maxlength="128" required></p>
			${PARANY}${amagat("invitacio", e.invitacio)}
			<p><button>registra't</button></p>
		</form>
		<p class="oblidada">ja tens compte? <a href="entra">entra</a></p>` : `<p>${registre() === "tancat" ? "ara no es poden crear comptes nous." : "ara cal una invitació per crear un compte, o la que tens ha caducat."}</p>
		<p class="oblidada">ja tens compte? <a href="entra">entra</a></p>${demo()}` },
  recupera: { titol: "has oblidat la contrasenya?", cos: (_, v) => `<form id="form-recupera" method="post" action="recupera">
			<p><input name="email" type="email" placeholder="correu" aria-label="correu" autocomplete="email" maxlength="200" value="${v("email")}" required></p>
			${PARANY}
			<p><button>envia l'enllaç</button></p>
		</form>
		<p class="oblidada"><a href="entra">torna a l'entrada</a></p>` },
  "contrasenya-nova": { titol: "tria una contrasenya nova", cos: (e) => `<form id="form-nova-contrasenya" method="post" action="contrasenya-nova">
			<p><input name="nova" type="password" placeholder="contrasenya nova" aria-label="contrasenya nova" autocomplete="new-password" minlength="8" maxlength="128" required></p>
			<p><input name="repeteix" type="password" placeholder="repeteix-la" aria-label="repeteix la contrasenya" autocomplete="new-password" minlength="8" maxlength="128" required></p>
			${amagat("token", e.token)}
			<p><button>desa-la</button></p>
		</form>
		<p><small class="gris">almenys 8 caràcters.</small></p>` },
};
// El que hi fa el codi, si n'hi ha; sense, els formularis van igual. El testimoni de l'enllaç es treu de l'adreça, es
// recorda el #lloc on s'anava i, a l'app d'Android, es diu de quin color és la pàgina i que no hi ha cap plat en marxa (avisos.js)
const CODI = `<script>
	{
		const f = document.forms[0], h = document.documentElement, triat = () => localStorage.getItem("aparenca");
		const fosc = (si) => { const nit = si && localStorage.getItem("aparenca-fosca") === "nit"; h.classList.toggle("fosc", si); h.classList.toggle("nit", nit); document.getElementById("color-barra").content = nit ? "#242424" : si ? "#151515" : "#ffffff"; };
		matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => { if (!triat()) fosc(e.matches); });
		if (f) f.addEventListener("submit", (e) => { if (navigator.onLine) return; e.preventDefault(); const p = document.getElementById("error"); p.className = ""; p.textContent = "Ara no hi ha connexió."; });
		if (location.hash && f && f.id === "form-login") { const c = f.cap || f.appendChild(Object.assign(document.createElement("input"), { type: "hidden", name: "cap" })); c.value = c.value.split("#")[0] + location.hash; }
		if (/token=/.test(location.search)) history.replaceState(null, "", location.pathname);
		if (/ReheatedNachosAndroid/.test(navigator.userAgent)) addEventListener("message", (e) => {
			if (e.source || e.origin || !e.ports[0]) return;
			const canal = e.ports[0], diu = (m) => canal.postMessage(JSON.stringify(m)), hola = () => diu({ tipus: "hola", fons: getComputedStyle(h).backgroundColor, fosc: h.classList.contains("fosc") });
			canal.onmessage = (x) => {
				const m = JSON.parse(x.data);
				if (m.tipus === "botons") diu({ tipus: "guio", fases: [], vist: Math.max(...m.llista.map((b) => b.n)) });
				if (m.tipus === "permisos" && typeof m.fosc === "boolean" && !triat() && m.fosc !== h.classList.contains("fosc")) { fosc(m.fosc); hola(); }
			};
			hola();
			diu({ tipus: "guio", fases: [] });
		});
	}
</script>`;
// al registre, com es dirà cadascú mentre escriu el nom ("elle (le Mar)"), i els missatges del navegador en català
const codiRegistre = (versio: string) => `<script src="js/noms.js?v=${versio}"></script><script>
	{
		const f = document.getElementById("form-registre"), posa = () => posaNomTracte(f.genere, f.nom.value), mira = () => f.genere.setCustomValidity(f.genere.value ? "" : "tria com vols que parlem de tu.");
		if (f) {
			f.nom.oninput = posa; posa();
			f.genere.onchange = mira; mira();
			f.usuari.oninput = () => { if (f.usuari.value.includes("@")) f.usuari.value = f.usuari.value.replace(/^\\s*@+/, ""); };
		}
	}
</script>`;

function mostra(ruta: Ruta, e: Estat, status = 200): Response {
  const { titol, cos } = COSSOS[ruta], { versio, mode } = vestit(), v = (k: string) => esc(e.valors?.[k] ?? "");
  const manteniment = actiu("manteniment") ? `\n		<p class="gris">l'app és en manteniment.</p>` : "";
  return new Response(`<!DOCTYPE html>
<html lang="ca">
	<head>
		<meta charset="utf-8">
		<meta name="viewport" content="width=device-width, initial-scale=1">
		<title>${titol ? titol + " | " : ""}reheated nachos</title>
		<link rel="manifest" href="manifest.webmanifest">
		<meta name="theme-color" content="#ffffff" id="color-barra">
		${mode}
		<link rel="icon" href="favicon.ico" sizes="any">
		<link rel="icon" type="image/png" href="favicon.png">
		<link rel="apple-touch-icon" href="icona-180.png">
		<link rel="stylesheet" href="estil.css?v=${versio}">
	</head>
	<body class="entrada">
		<h1><a href="./" title="reheated nachos"><span class="fum">reheated<img src="fum.svg" alt="" width="164" height="127"></span> <span class="titol-natxos">nachos<img src="natxo.svg" alt="" width="290" height="267"></span></a></h1>${manteniment}${titol ? `
		<h2>${titol}</h2>` : ""}
		<p id="error" role="alert"${e.error ? "" : ' class="gris"'}>${esc(e.error ?? e.avis ?? "")}</p>
		${cos(e, v)}
		<p class="peu-entrada"><small><a href="privacitat">privacitat</a></small></p>
		${CODI}${ruta === "registre" ? codiRegistre(versio) : ""}
	</body>
</html>
`, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
    // (no-referrer faria que els formularis arribessin sense origen)
    "referrer-policy": "same-origin", "x-frame-options": "DENY", "content-security-policy": "frame-ancestors 'none'" } });
}

// ---- on s'anava: només una ruta de dins de l'app, i mai cap altra adreça ----
const net = (cap: string | null | undefined, seccions: readonly string[]) => {
  if (!cap) return "";
  const m = /^([a-z-]*)(\?[\w=&%.+~-]*)?(#[\w=&%.+~?-]*)?$/.exec(cap);
  return m && cap.length <= 500 && (m[1] === "" || seccions.includes(m[1]!)) ? cap : "";
};
const ves = (on: string, galetes: string[] = []) => {
  const r = new Response(null, { status: 303, headers: { location: `${BASE}/${on}`, "cache-control": "no-store" } });
  for (const g of galetes) r.headers.append("set-cookie", g);
  return r;
};
const amb = (ruta: Ruta, q: Record<string, string | null | undefined>) => { const p = new URLSearchParams(Object.entries(q).filter((x): x is [string, string] => !!x[1])); return ruta + (p.size ? "?" + p : ""); };

// /app/ i les seccions, sense sessió. També hi porten els enllaços dels correus i les invitacions d'abans que hi hagués aquestes pàgines
export function senseSessio(req: Request, seccio: string): Response {
  const { searchParams: p, search } = new URL(req.url);
  if (seccio) return ves(amb("entra", { cap: seccio + search }));
  if (p.has("token")) return ves(amb("contrasenya-nova", { token: p.get("token") }));
  if (p.has("invitacio")) return ves(amb("registre", { invitacio: p.get("invitacio") }));
  return ves(amb("entra", { error: p.has("error") ? "enllac" : null, avis: p.get("correu") === "canviat" ? "correu" : null }));
}

// un formulari que arriba d'una altra pàgina no es mira
const ORIGEN = new URL(process.env.BETTER_AUTH_URL ?? `http://localhost:${PORT}`).origin;
function deFora(req: Request) {
  const on = req.headers.get("sec-fetch-site"), origen = req.headers.get("origin");
  return (!!on && on !== "same-origin") || (origen === "null" ? on !== "same-origin" : !!origen && origen !== ORIGEN);
}
type Crida = (req: Request, path: string) => Promise<Response>;

export async function entradaApi(req: Request, path: string, seccions: readonly string[], auto: Crida): Promise<Response> {
  const [, r, barra] = DE_RUTA.exec(path)!, ruta = r as Ruta, url = new URL(req.url), p = url.searchParams;
  if (barra) return ves(ruta + url.search);
  if (req.method === "GET" || req.method === "HEAD") {
    // qui ja ha entrat, cap a l'app (menys si ve a triar la contrasenya nova amb l'enllaç del correu)
    if (ruta === "contrasenya-nova") {
      if (p.has("error") || !p.get("token")) return ves(amb("recupera", { error: p.has("error") ? "enllac" : null }));
      return mostra(ruta, { token: p.get("token")!.slice(0, 200) });
    }
    if (await auth.api.getSession({ headers: req.headers })) return ves(net(p.get("cap"), seccions));
    return mostra(ruta, { error: de(ERRORS, p.get("error")), avis: de(AVISOS, p.get("avis")), cap: net(p.get("cap"), seccions), invitacio: p.get("invitacio")?.slice(0, 100) });
  }
  if (req.method !== "POST") return new Response("No trobat", { status: 404 });

  if (deFora(req)) return mostra(ruta === "contrasenya-nova" ? "recupera" : ruta, { error: "No s'ha pogut enviar. Torna-ho a provar." }, 403);
  const text = Number(req.headers.get("content-length") ?? 0) > 20_000 ? "" : await req.text(), camps = new URLSearchParams(text.length > 20_000 ? "" : text);
  const c = (k: string) => camps.get(k) ?? "";
  // l'endpoint de sempre, amb la IP i el navegador de qui ho demana
  const crida = async (path: string, cos: object, mes: Record<string, string> = {}) => {
    const headers = new Headers({ "content-type": "application/json", origin: ORIGEN });
    for (const k of ["x-forwarded-for", "user-agent"]) if (req.headers.has(k)) headers.set(k, req.headers.get(k)!);
    for (const [k, x] of Object.entries(mes)) if (x) headers.set(k, x);
    const res = await auto(new Request(new URL(`${BASE}${path}`, url).href, { method: "POST", headers, body: JSON.stringify(cos) }), path);
    const d = await res.clone().json().catch(() => ({})) as { code?: string; error?: string };
    const error = res.ok ? "" : CODIS[d.code ?? ""] ?? d.error ?? (res.status === 429 ? "Massa intents seguits. Espera una mica i torna-ho a provar." : "");
    return { res, code: d.code, error, status: res.status };
  };
  const parany = c("web").slice(0, 200).replace(/[^\x20-\x7e]/g, "x");   // (va en una capçalera)

  if (ruta === "entra") {
    // (si el correu no està confirmat, s'hi torna a enviar l'enllaç, que ha de tornar a l'app)
    const qui = c("username").trim().replace(/^@/, ""), cap = net(c("cap"), seccions), cos = { password: c("password"), callbackURL: BASE + "/" };
    const r = await (qui.includes("@") ? crida("/api/auth/sign-in/email", { email: qui, ...cos }) : crida("/api/auth/sign-in/username", { username: qui, ...cos }));
    return r.res.ok ? ves(cap, r.res.headers.getSetCookie()) : mostra(ruta, { error: r.error || MALAMENT, valors: { username: c("username") }, cap }, r.status < 500 ? r.status : 500);
  }
  if (ruta === "registre") {
    const valors = Object.fromEntries(["nom", "usuari", "genere", "email"].map((k) => [k, c(k)])), invitacio = c("invitacio").slice(0, 100);
    const no = (error: string, status = 400) => mostra(ruta, { error, valors, invitacio }, status);
    if (c("password") !== c("repeteix")) return no(NO_COINCIDEIXEN);
    if (!GENDERS.includes(c("genere"))) return no(BAD_GENDER);
    if (!c("nom").trim()) return no("Falta el nom.");
    const r = await crida("/api/auth/sign-up/email", { name: c("nom").trim(), username: c("usuari").trim(), gender: c("genere"), email: c("email").trim(), password: c("password"), callbackURL: BASE + "/" }, { "x-web": parany, "x-invitacio": invitacio.replace(/[^\w-]/g, "") });
    // (la mateixa resposta tant si el correu ja té compte com si no)
    return r.res.ok ? ves(amb("entra", { avis: "confirma" })) : no(r.error || "No s'ha pogut crear el compte.", r.status);
  }
  if (ruta === "recupera") {
    const r = await crida("/api/auth/request-password-reset", { email: c("email").trim(), redirectTo: `${BASE}/contrasenya-nova` }, { "x-web": parany });
    return r.res.ok ? ves(amb("entra", { avis: "recupera" })) : mostra(ruta, { error: r.error || CODIS.INVALID_EMAIL, valors: { email: c("email") } }, r.status);
  }
  const token = c("token").slice(0, 200);
  if (c("nova") !== c("repeteix")) return mostra(ruta, { error: NO_COINCIDEIXEN, token }, 400);
  const r2 = await crida("/api/auth/reset-password", { newPassword: c("nova"), token });
  if (r2.res.ok) return ves(amb("entra", { avis: "canviada" }));
  // l'enllaç ja no serveix: se n'ha de demanar un altre
  return r2.error ? mostra(ruta, { error: r2.error, token }, r2.status) : ves(amb("recupera", { error: "enllac" }));
}
