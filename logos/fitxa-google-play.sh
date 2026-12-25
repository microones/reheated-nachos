#!/bin/sh
# La imatge de 1024 x 500 de la fitxa de Google Play (logos/fitxa-google-play.png): el logo i el microones.
# Cal ImageMagick i rsvg-convert. S'executa des de l'arrel del repositori: sh logos/fitxa-google-play.sh
set -e
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
rsvg-convert -w 470 logos/logo-complet.svg -o "$T/logo.png"
magick public/microones-reheating-nachos-a-ma-bw-1.webp -resize 500x "$T/micro.png"
# "multiply": el paper del dibuix es fon amb el blanc. Sense transparència, com ho vol Google
magick -size 1024x500 xc:white \
	"$T/micro.png" -gravity east -geometry +30+0 -compose multiply -composite \
	"$T/logo.png" -gravity west -geometry +38-14 -compose over -composite \
	-alpha off -depth 8 -strip -define png:color-type=2 logos/fitxa-google-play.png
