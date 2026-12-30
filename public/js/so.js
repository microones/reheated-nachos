// Els sons en acabar o aturar el plat

// ---- sons: el ding (s'atura el plat, o s'acaba el descans del pomodoro) i els pips llargs (quan queden
// 2 segons perquè s'acabi el temporitzador de les crispetes o un bloc del pomodoro). D'aquest dispositiu,
// encesos si no s'han apagat a la configuració
const SONS = { ding: new Audio("so-ding.mp3"), acabat: new Audio("so-acabat.mp3") };
for (const a of Object.values(SONS)) a.preload = "auto";
const soActiu = () => localStorage.getItem("so") !== "0";
function sona(nom) {
	if (!soActiu() || provisional) return;
	if (APP && document.visibilityState !== "visible") return;   // ja sona la notificació de l'app
	const a = SONS[nom];
	a.currentTime = 0;
	a.play().catch(() => {});   // sense haver tocat la pàgina, el navegador no deixa
}

const PIPS_MS = 2000, REVISA_MS = 15_000;
const RECENT_MS = 5 * 60_000;   // si fa més que s'ha acabat, ja no sona (el dispositiu dormia)
let sonatPer = null;     // a quin final ja s'ha sonat (perquè soni un cop)
let revisatPer = null;   // de quin final ja s'ha tornat a demanar l'estat
let revisant = false;
const clauFinal = () => enMarxa ? "bloc " + enMarxa.startedAt : "descans " + pomodoro.breakEndsAt;
function sonaFinal(final, nom) {
	if (final === sonatPer) return;
	sonatPer = final;
	sona(nom);
}
// si el final ha passat sense que la pàgina el veiés (en segon pla, els temporitzadors van tard), sona en
// saber-ho: el que hi havia abans s'ha acabat sol, i no perquè s'hagi aturat
function sonaSiHaAcabat(abans, descansAbans) {
	const fa = (final) => Date.now() - final < RECENT_MS;
	if (abans && abans.overMs == null) {
		if (enMarxa && enMarxa.id === abans.id && allargat() && fa(enMarxa.startedAt + enMarxa.pausedMs + enMarxa.overMs)) sonaFinal("bloc " + abans.startedAt, "acabat");
	} else if (!abans && descansAbans && enMarxa && enMarxa.startedAt === descansAbans.breakEndsAt && fa(descansAbans.breakEndsAt)) {
		sonaFinal("descans " + descansAbans.breakEndsAt, "ding");
	}
}
