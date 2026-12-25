#!/bin/bash
# D'una foto d'un dibuix a mà (bolígraf sobre paper) en fa un PNG quadrat amb el fons transparent, com els altres de l'app.
# Ús (des de l'arrel del repo):
#   logos/dibuixos.sh <foto> <sortida.png> <negre|color> <retall AxH+X+Y> [gruix] [costat]
#     negre   el traç, negre (com el microones i les icones dels plats)   color   el color de la tinta
#     retall  on és el dibuix a la foto (ja dreta)   gruix   quants píxels s'engreixa el traç (0)   costat   píxels (288)
# El gat del tutorial:
#   logos/dibuixos.sh 20261224_090927.jpg public/gat-actually.png negre 1380x1110+865+1695 5
set -euo pipefail
FOTO=$1 SORTIDA=$2 MENA=$3 RETALL=$4 GRUIX=${5:-0} COSTAT=${6:-288}
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
# el paper no és blanc ni igual pertot: es divideix pel fons (la foto sense el traç, molt desenfocada)
magick "$FOTO" -auto-orient -strip -crop "$RETALL" +repage "$T/a.miff"
magick "$T/a.miff" \( +clone -resize 12.5% -morphology Dilate Disk:9 -blur 0x12 -resize "$(magick identify -format '%wx%h!' "$T/a.miff")" \) \
	-compose DivideSrc -composite "$T/pla.miff"
# opacitat: com de lluny és del blanc (el canal més fosc); els puntets del paper, fora
magick "$T/pla.miff" -separate -evaluate-sequence Min -negate -blur 0x1.5 -level 16%,42% "$T/alfa.miff"
magick "$T/alfa.miff" -threshold 50% -define connected-components:area-threshold=120 -define connected-components:mean-color=true \
	-connected-components 8 -morphology Dilate Disk:4 "$T/forma.miff"
magick "$T/alfa.miff" "$T/forma.miff" -compose Multiply -composite "$T/alfa.miff"
[ "$GRUIX" = 0 ] || magick "$T/alfa.miff" -morphology Dilate "Disk:$GRUIX" -blur 0x1 "$T/alfa.miff"
if [ "$MENA" = negre ]; then magick "$T/alfa.miff" -fill black -colorize 100 "$T/tinta.miff"
else magick "$T/pla.miff" -modulate 100,115 "$T/tinta.miff"; fi
magick "$T/tinta.miff" "$T/alfa.miff" -alpha off -compose CopyOpacity -composite -background none -trim +repage \
	-resize "$((COSTAT * 94 / 100))x$((COSTAT * 94 / 100))" -gravity center -compose Over -extent "${COSTAT}x${COSTAT}" -strip "PNG32:$SORTIDA"
