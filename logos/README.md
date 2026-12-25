# Logos de Reheated Nachos

Tots els fitxers surten dels dibuixos `public/fum.png` i `public/natxo.png`, vectoritzats.
Els `.svg` són els originals (escalen sense perdre qualitat); els `.png` són exportacions grans.

| Fitxer | Què és |
|---|---|
| `logo-complet` | "reheated nachos" amb el fum sobre "reheated" i el natxo darrere de "nachos" |
| `icona` | natxo amb fum a sobre (la del favicon) |
| `fum`, `natxo` | els dibuixos sols |
| `tomaquet-original.jpg` | el dibuix a mà del tomàquet (foto) |
| `tomaquet.py` | en treu el paper i fa les imatges del plat tomàquet: en color, en blanc i negre i dins del microones (amb el fum dels natxos) |
| `crispetes-original.jpg` | el dibuix a mà del cubell de crispetes (foto) |
| `crispetes-bosses-original.jpg` | les tres bosses de crispetes unflant-se, de dalt a baix (foto) |
| `crispetes.py` | en fa les imatges del plat crispetes: el cubell en color (i la versió per al mode fosc, amb l'interior blanc) i en blanc i negre, i les tres bosses dins del microones |
| `dibuixos.sh` | de la foto d'un dibuix a mà en fa un PNG transparent, en negre o amb el color de la tinta; en surt `public/gat-actually.png`, el gat del tutorial (cal ImageMagick) |
| `flama.sh` | fa `public/flama.png` amb `dibuixos.sh`; hi completa la punta del mig, que a la foto surt tallada |
| `natxos-color.py` | fa els natxos ja escalfats, en color (daurats, en un bol marró), a partir del seu microones escalfant |
| `natxos-fosc.py` | fa `natxos-color-fosc.png`, els natxos per al mode fosc: el que queda dins del traç, blanc (com el paper) |
| `fitxa-google-play.png` | la imatge de 1024 × 500 de la fitxa de Google Play: el logo i el microones escalfant natxos (la fa `fitxa-google-play.sh`) |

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

- `correu-logo.png`: la capçalera dels correus (600 px d'ample, es mostra a 300), feta a partir de `logo-complet-fons-blanc.png`.
