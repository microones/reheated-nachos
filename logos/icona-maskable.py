# La icona de l'app d'Android (i de la web instal·lada): public/icona-maskable-512.png, a partir de public/icona.svg.
# Cada mòbil la retalla amb la seva forma (cercle, quadrat rodó...): dels 108 dp de la imatge només se'n veuen els 72 del
# mig, i Google demana que el dibuix càpiga en un cercle de 33 dp de radi. Aquí en fa RADI, centrat, perquè hi quedi marge.
# I la de la fitxa de Google Play, logos/icona-google-play.png: allà només s'arrodoneixen les cantonades, i el dibuix hi pot
# ser més gros.
# Ús: python3 -I logos/icona-maskable.py   (des de l'arrel del repo; calen Pillow i rsvg-convert)
import io
import subprocess
from PIL import Image

RADI, COSTAT = 29, 512
RADI_PLAY = 180   # en píxels, de 256
im = Image.open(io.BytesIO(subprocess.run(["rsvg-convert", "-w", "1600", "public/icona.svg"], capture_output=True, check=True).stdout)).convert("RGBA")
im = im.crop(im.getchannel("A").point(lambda v: 255 if v > 60 else 0).getbbox())
a, cx, cy = im.getchannel("A").load(), im.width / 2, im.height / 2
r = max(((x - cx) ** 2 + (y - cy) ** 2) ** 0.5 for y in range(im.height) for x in range(im.width) if a[x, y] > 60)
for fitxer, radi in (("public/icona-maskable-512.png", RADI / 108 * COSTAT), ("logos/icona-google-play.png", RADI_PLAY)):
    petit = im.resize((round(im.width * radi / r), round(im.height * radi / r)), Image.LANCZOS)
    icona = Image.new("RGBA", (COSTAT, COSTAT), "white")
    icona.alpha_composite(petit, ((COSTAT - petit.width) // 2, (COSTAT - petit.height) // 2))
    icona.convert("RGB").save(fitxer, optimize=True)
