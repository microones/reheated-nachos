#!/bin/bash
# La flama (public/flama.png). A la foto, la punta del mig surt tallada per dalt: aquí s'hi afegeix paper i es
# perllonguen els tres traços fins que s'ajunten; també es treuen les taques de tinta negra.
# Ús (des de l'arrel del repo): logos/flama.sh 20261224_090927.jpg
set -euo pipefail
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
magick "$1" -auto-orient -strip -crop 1150x1320+500+0 +repage "$T/f.miff"
# taques negres: on el vermell és fosc
magick "$T/f.miff" -channel R -separate +channel -threshold 47% -negate -morphology Dilate Disk:5 -blur 0x2 "$T/taques.miff"
magick "$T/f.miff" \( +clone -fill 'rgb(147,44,52)' -colorize 100 \) "$T/taques.miff" -compose Over -composite "$T/f.miff"
# el paper de més, i els traços (coordenades amb els 300 px afegits a dalt)
magick "$T/f.miff" -gravity North -background 'rgb(177,178,173)' -splice 0x300 +repage "$T/g.miff"
magick -size 1150x1620 xc:none -fill none -draw "stroke-linecap round
	stroke rgba(149,74,86,0.95) stroke-width 20 path 'M 724,304 C 712,250 690,170 664,78'
	stroke rgba(147,62,74,0.95) stroke-width 14 path 'M 672,304 C 670,240 664,160 657,64'
	stroke rgba(145,54,64,0.97) stroke-width 19 path 'M 689,304 C 682,240 670,160 655,92'
	stroke rgba(147,44,52,0.97) stroke-width 31 path 'M 630,302 C 631,250 636,200 645,140'
	stroke rgba(147,44,52,0.97) stroke-width 20 path 'M 634,200 C 638,150 646,110 654,52'
	stroke rgba(149,74,86,0.95) stroke-width 15 path 'M 617,304 C 624,230 638,160 650,84'" -blur 0x1.5 "$T/tracos.miff"
magick "$T/g.miff" "$T/tracos.miff" -gravity NorthWest -compose Over -composite "$T/h.miff"
"$(dirname "$0")/dibuixos.sh" "$T/h.miff" public/flama.png color 1150x1620+0+0
