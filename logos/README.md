# Logos de Reheated Nachos

Tots els fitxers surten dels dibuixos `public/fum.png` i `public/natxo.png`, vectoritzats.
Els `.svg` són els originals (escalen sense perdre qualitat); els `.png` són exportacions grans.

| Fitxer | Què és |
|---|---|
| `logo-complet` | "reheated nachos" amb el fum sobre "reheated" i el natxo darrere de "nachos" |
| `icona` | natxo amb fum a sobre (la del favicon) |
| `fum`, `natxo` | els dibuixos sols |

Cada logo té una versió amb transparència i una `-fons-blanc`.

## Colors
- Vermell: `#f0302a`
- Negre del text: `#000000`

## Tipografia
Georgia Bold (la del títol de la pàgina), convertida a traços dins dels SVG, així es veuen igual a tot arreu.

## Regenerar
`genera.py` necessita `potracer`, `fonttools`, `numpy`, `pillow` i `cairosvg` (els PNG es fan amb `cairosvg`):
```bash
python3 logos/genera.py .
```
