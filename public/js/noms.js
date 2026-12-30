// Com es parla d'algú (o d'un plat) pel nom: "la Maia", "del Pau", "a l'Úrsula". També ho fa servir el servidor (registre.ts).
// Cadascú tria com vol que en parlem: "f" ella (la Maia), "m" ell (el Pau), "i" elli (li Mar) o "e" elle (le Mar). Si encara no
// ho ha triat, o només vol el nom ("altres"), no es posa article: "el rebost de Maia", "el rebost d'Adrià"

const Noms = (() => {
	// noms amb la h aspirada, que no s'apostrofen: "el Hassan", "de Harry". (Pel nom sol no es pot saber: són els més habituals)
	const ASPIRADES = /^(hadi|hafid|hafsa|hailey|haitam|haitham|hajar|hakim|halima|hamid|hammad|hamza|hanan|hanane|hannah|hans|harold|harris|harry|harvey|hasan|hasna|hassan|hayat|heather|heidi|heinrich|helmut|henry|hiba|hicham|hind|hisham|holly|houda|houssam|howard|huda|hussain|hussein)$/;
	// (sense l'accent que tocaria, la síl·laba forta no es pot deduir)
	const FORTS = /^(ian|ingrid|india|indic|ursula|ivori)$/, FEBLES = /^(ines|iu[a-z]+)$/;
	const net = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
	// comença amb so de vocal? "feble": amb una i o una u que no és a la síl·laba forta ("la Irene", però "l'Iris")
	function inici(nom) {
		const p = (nom.trim().toLowerCase().normalize("NFC").match(/^[\p{L}\p{M}·]+/u) || [""])[0], s = net(p), v = s.replace(/^h/, "").replace(/^y(?![aeiou])/, "i");
		if (!/^[aeiou]/.test(v) || ASPIRADES.test(s)) return { vocal: false };
		// la i i la u davant de vocal fan de consonant: "la Iolanda", "de Iago" (però "l'Iu" i "l'Ian")
		if ((/^i[aeo]/.test(v) && s !== "ian") || /^iu./.test(v) || /^u[aeio]/.test(v)) return { vocal: false };
		return { vocal: true, feble: /^[iu]/.test(v) && !forta(p.replace(/^h/, ""), s) };
	}
	// la primera síl·laba és la forta? (les regles d'accentuació del català)
	function forta(p, s) {
		if (FORTS.test(s)) return true;
		if (FEBLES.test(s)) return false;
		const accent = p.search(/[àáèéíòóú]/);
		if (accent >= 0) return accent === 0;
		const sil = (s.replace(/([qg])u(?=[ei])/g, "$1").replace(/([aeiou])[iu](?![aeiou])/g, "$1").match(/[aeiouy]/g) || []).length;
		return sil === 1 || (sil === 2 && /([aeiou]s?|[ei]n)$/.test(s));
	}
	// un nom que ja porta article. "li" i "le", només en minúscula: també són noms ("Li Wei")
	const teArticle = (nom) => /^(el|la|els|les|en|na|l['’])(\s|(?<=['’]))/i.test(nom) || /^(li|le)\s/.test(nom);
	// genere: "f", "m", "i", "e" o cap altra cosa (sense article)
	function amb(nom, genere) {
		if (!["f", "m", "i", "e"].includes(genere) || nom.includes("@") || teArticle(nom)) return nom;
		if (genere === "i" || genere === "e") return "l" + genere + " " + nom;   // (ni s'apostrofen ni es contrauen: "de li Anna")
		const { vocal, feble } = inici(nom);
		return vocal && !(genere === "f" && feble) ? "l'" + nom : (genere === "f" ? "la " : "el ") + nom;
	}
	// "de" i "a", amb les contraccions: "del Pau", "al Pau"
	const contrau = (prep, nom, genere) => {
		const t = amb(nom, genere);
		if (/^els?\s/i.test(t)) return prep + "l" + t.slice(2);
		return (prep === "de" && t === nom && inici(nom).vocal && !teArticle(nom) ? "d'" : prep + " ") + t;
	};
	return { amb, de: (nom, genere) => contrau("de", nom, genere), a: (nom, genere) => contrau("a", nom, genere) };
})();
// les opcions del tractament, amb el nom de qui tria (o els d'exemple, si encara no n'ha posat cap)
const EXEMPLES_TRACTE = { f: "la Maia", m: "el Pau", i: "li Mar", e: "le Mar" }, QUI_TRACTE = { f: "ella", m: "ell", i: "elli", e: "elle" };
function posaNomTracte(select, nom) {
	nom = nom.trim();
	for (const o of select.options) if (QUI_TRACTE[o.value]) o.textContent = QUI_TRACTE[o.value] + " (" + (nom ? Noms.amb(nom, o.value) : EXEMPLES_TRACTE[o.value]) + ")";
}
if (typeof module !== "undefined") module.exports = Noms;
