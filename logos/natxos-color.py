# Els natxos escalfats, en color (public/natxos-color.png): del dibuix del microones escalfant-los,
# només el traç vermell (sense el microones, el plat ni el fum), pintat amb colors de debò: els natxos,
# daurats (on la cera és fluixa, groc de blat de moro; on és densa, més torrat), i el bol de sota,
# marró. En un quadrat transparent de 192 px.
# Ús: python3 -I logos/natxos-color.py   (des de l'arrel del repo)
from PIL import Image, ImageDraw, ImageFilter

im = Image.open("public/microones-reheating-nachos-a-ma-bw-1.webp").convert("RGB")
VERMELL = (245, 30, 30)
FUM_FINS = 488   # per sobre d'aquesta alçada hi ha el fum
# la vora de dalt del bol, resseguida sobre el dibuix: als costats és alta i al mig baixa (és corba).
# Per sota d'aquesta línia, el bol; per sobre, els natxos
VORA_BOL = [(300, 556), (325, 555), (345, 551), (372, 551), (397, 562), (427, 572), (465, 574),
            (495, 566), (510, 555), (535, 550), (555, 552), (580, 553)]
ZONA_X = (300, 580)   # on són els natxos (fora, el dibuix té algun puntet vermellós de l'escàner)

# quina part del color de cada punt és vermell (0 = gris o blanc): serà l'opacitat. Es mira la proporció i
# no la quantitat perquè on la línia del plat del microones passa per sobre de la cera, el vermell
# s'enfosqueix però continua sent vermell; i fora del bol, la línia és gris i no hi compta
alfa = Image.new("L", im.size, 0)
px, pa = im.load(), alfa.load()
for y in range(FUM_FINS, im.height):
    for x in range(*ZONA_X):
        r, g, b = px[x, y]
        if r < 40 or r - (g + b) / 2 < 30: continue   # gairebé negre, o gris amb un pèl de vermell de la compressió
        pa[x, y] = max(0, min(255, int((r - (g + b) / 2) / r * 255 / (1 - VERMELL[1] / VERMELL[0]))))
alfa = alfa.point(lambda v: 0 if v < 20 else v)
caixa = alfa.point(lambda v: 255 if v > 60 else 0).getbbox()
alfa = alfa.crop(caixa)
# on és el bol (amb una vora tova de pocs píxels, perquè no es vegi el tall)
bol = Image.new("L", im.size, 0)
ImageDraw.Draw(bol).polygon(VORA_BOL + [(580, im.height), (300, im.height)], fill=255)
bol = bol.filter(ImageFilter.GaussianBlur(1.5)).crop(caixa)
# del groc clar al torrat, segons la força del traç
CLAR, TORRAT = (250, 206, 70), (226, 142, 26)
lut = lambda k: [round(CLAR[k] + (TORRAT[k] - CLAR[k]) * (v / 255) ** 2.2) for v in range(256)]
daurat = Image.merge("RGB", [alfa.point(lut(k)) for k in range(3)])
# el bol: marró (més clar on la cera és fluixa)
GRIS, NEGRE = (196, 140, 76), (128, 74, 30)
lut_bol = lambda k: [round(GRIS[k] + (NEGRE[k] - GRIS[k]) * (v / 255) ** 1.4) for v in range(256)]
negre = Image.merge("RGB", [alfa.point(lut_bol(k)) for k in range(3)])
daurat.paste(negre, mask=bol)
natxos = Image.merge("RGBA", (*daurat.split(), alfa.point(lambda v: min(255, int(v * 1.15)))))

costat, marge = 192, 0.04
esc = costat * (1 - 2 * marge) / max(natxos.size)
petit = natxos.resize((round(natxos.width * esc), round(natxos.height * esc)), Image.LANCZOS)
q = Image.new("RGBA", (costat, costat), (0, 0, 0, 0))
q.paste(petit, ((costat - petit.width) // 2, (costat - petit.height) // 2))
q.save("public/natxos-color.png", optimize=True)   # sense reduir colors: es veuria el traç a esglaons
