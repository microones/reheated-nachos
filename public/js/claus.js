// Les claus de l'API (api.ts): fer-ne, veure quines hi ha i esborrar-les. S'obre des de la configuració

function pintaClaus(claus) {
	$("llista-claus").replaceChildren(...claus.map((k) => {
		const li = el("li");
		const normal = () => li.replaceChildren(
			el("span", { className: "text-op" }, k.name, el("small", { className: "gris" }, (k.canWrite ? "llegir i fer canvis" : "només llegir") + " | rn_…" + k.hint + " | " + (k.lastUsedAt ? "feta servir " + faTemps(k.lastUsedAt) : "encara no s'ha fet servir"))),
			icona(BROSSA, "esborra la clau " + k.name, confirma));
		const confirma = () => li.replaceChildren(el("span", { className: "text-op" }, "esborrar " + k.name + "? el que la faci servir deixarà d'anar."),
			Object.assign(icona(SI, "sí, esborra-la", async () => {
				try { pintaClaus(await api("api/account/keys/" + k.id + "/delete", {})); $("clau-nova").hidden = true; }
				catch (err) { $("error-claus").textContent = err.message; }
			}), { className: "icona perill" }), icona(NO, "no", normal));
		normal();
		return li;
	}));
	$("cap-clau").hidden = claus.length > 0;
}
$("obre-claus").onclick = async () => {
	$("error-claus").textContent = "";
	$("clau-nova").hidden = true;
	$("form-claus").reset();
	$("llista-claus").replaceChildren();
	$("cap-clau").hidden = true;
	$("claus-api").showModal();
	try { pintaClaus(await api("api/account/keys")); }
	catch (err) { $("error-claus").textContent = err.message; }
};
$("form-claus").onsubmit = async (e) => {
	e.preventDefault();
	const f = e.target, b = f.querySelector("button");
	$("error-claus").textContent = "";
	b.disabled = true;
	try {
		const r = await api("api/account/keys", { name: f.nom.value, canWrite: f.permis.value === "tot" });
		f.reset();
		pintaClaus(r.keys);
		$("codi-clau").textContent = r.key;
		$("copia-clau").textContent = "copia-la";
		$("clau-nova").hidden = false;
	} catch (err) { $("error-claus").textContent = err.message; }
	b.disabled = false;
};
$("copia-clau").onclick = async () => {
	try { await navigator.clipboard.writeText($("codi-clau").textContent); $("copia-clau").textContent = "copiada"; }
	catch { $("copia-clau").textContent = "no s'ha pogut copiar"; }
};
// (en tancar, la clau no es queda a la pàgina)
$("claus-api").onclose = () => { $("codi-clau").textContent = ""; $("clau-nova").hidden = true; };
$("claus-api").onclick = (e) => { if (e.target === $("claus-api") && $("clau-nova").hidden) $("claus-api").close(); };
