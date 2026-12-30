// Les etiquetes que ja s'han fet servir, a sota de la caixa de l'etiqueta: en clicar-la, les tres darreres; en escriure, les que s'hi
// assemblen. Surten dels plats acabats (totsElsCronos), i per això també hi són sense connexió

const DARRERES = 3, SEMBLANTS = 5;
const senseAccents = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function suggereix(text) {
	const totes = [...new Set([...totsElsCronos].sort((a, b) => b.startedAt - a.startedAt).map((t) => t.label))].filter((e) => e && e !== text);
	const busca = senseAccents(text.trim());
	if (!busca) return totes.slice(0, DARRERES);
	// primer les que comencen igual, després les que tenen una paraula que hi comença i després la resta (sort no desordena els empats)
	const nota = (e) => { const s = senseAccents(e); return s.startsWith(busca) ? 0 : s.split(/[^\p{L}\p{N}]+/u).some((p) => p.startsWith(busca)) ? 1 : s.includes(busca) ? 2 : 3; };
	return totes.map((e) => [nota(e), e]).filter(([n]) => n < 3).sort((a, b) => a[0] - b[0]).slice(0, SEMBLANTS).map(([, e]) => e);
}
{
	const camp = $("etiqueta"), llista = $("suggeriments");
	let actiu = -1;
	const tanca = () => { llista.hidden = true; camp.ariaExpanded = "false"; camp.removeAttribute("aria-activedescendant"); actiu = -1; };
	const marca = (i) => {
		actiu = i;
		[...llista.children].forEach((o, j) => (o.ariaSelected = String(i === j)));
		if (i < 0) camp.removeAttribute("aria-activedescendant"); else camp.setAttribute("aria-activedescendant", "suggeriment-" + i);
	};
	const tria = (e) => { camp.value = e; tanca(); camp.dispatchEvent(new Event("change", { bubbles: true })); };
	// tot: les darreres, encara que hi hagi text (en clicar una etiqueta ja posada)
	const obre = (tot) => {
		const e = suggereix(tot ? "" : camp.value).filter((x) => x !== camp.value);
		if (!e.length) return tanca();
		llista.replaceChildren(...e.map((x, i) => {
			const o = el("span", { role: "option", id: "suggeriment-" + i, title: x }, x);
			o.onclick = (ev) => { tria(x); if (ev.pointerType === "touch") camp.blur(); };
			return o;
		}));
		Object.assign(llista.style, { left: camp.offsetLeft + "px", top: camp.offsetTop + camp.offsetHeight - 1 + "px", width: camp.offsetWidth + "px" });
		llista.hidden = false;
		camp.ariaExpanded = "true";
		marca(-1);
	};
	llista.onmousedown = (e) => e.preventDefault();   // (que la caixa no perdi el focus abans del clic)
	camp.onclick = () => { if (llista.hidden) obre(true); };
	camp.oninput = () => obre(false);
	camp.onblur = tanca;
	camp.onkeydown = (e) => {
		if (e.isComposing) return;
		if (e.key === "Escape" && !llista.hidden) { e.preventDefault(); return tanca(); }
		if (e.key === "Enter" && actiu >= 0) { e.preventDefault(); return tria(llista.children[actiu].textContent); }
		if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
		e.preventDefault();
		if (llista.hidden) obre(!camp.value.trim());
		const n = llista.children.length;
		// (amb les fletxes també es pot tornar al que s'ha escrit: -1)
		if (!llista.hidden) marca((actiu + 1 + (e.key === "ArrowDown" ? 1 : n)) % (n + 1) - 1);
	};
	addEventListener("resize", tanca);
}
