# Del dibuix a mà del tomàquet (una foto, logos/tomaquet-original.jpg) treu les imatges del plat:
#   public/tomaquet-color.png      el plat escalfat, amb els seus colors (fons transparent)
#   public/tomaquet.png            la icona del selector, en blanc i negre
#   public/microones-reheating-pomodoro-a-ma-bw-1.webp
#                                  el microones escalfant-lo: tot en vermell (el tema el repinta) i amb el fum dels natxos
# Ús: python3 -I logos/tomaquet.py   (des de l'arrel del repo)
from PIL import Image, ImageChops, ImageFilter, ImageMath, ImageOps

FOTO = "logos/tomaquet-original.jpg"
BUIT = "public/microones-a-ma-bw-1.webp"
NATXOS = "public/microones-reheating-nachos-a-ma-bw-1.webp"
VERMELL = (245, 30, 30)

foto = Image.open(FOTO).convert("RGB")
# treballa més petit: n'hi ha prou i va més de pressa
foto = foto.resize((foto.width // 2, foto.height // 2), Image.LANCZOS)

# 1. el paper no és blanc ni igual pertot (la llum): s'estima el fons i es divideix per ell,
#    perquè el paper quedi blanc i el dibuix es mantingui
petit = foto.resize((foto.width // 16, foto.height // 16), Image.BILINEAR)
fons = petit.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(3)).resize(foto.size, Image.BILINEAR)
def F(im, minim=None):
    """a nombres (per dividir); amb `minim`, cap valor per sota (per no dividir per zero)"""
    if minim is not None:
        im = im.point(lambda v: max(v, minim))
    return im.convert("F")


def a_L(im):
    """de nombres a imatge normal (es retalla a 0-255)"""
    return im.convert("L")


pla = Image.merge("RGB", [a_L(ImageMath.lambda_eval(lambda e: e["c"] * 255 / e["f"], c=F(c), f=F(f, 1))) for c, f in zip(foto.split(), fons.split())])

# 2. opacitat: com de lluny és del blanc (el canal més fosc); el paper que queda, fora
fosc = ImageOps.invert(ImageChops.darker(ImageChops.darker(*pla.split()[:2]), pla.split()[2]))
alfa = fosc.point(lambda v: 0 if v < 28 else min(255, int((v - 28) * 255 / 150)))

# 3. el dibuix: la taca grossa (sense els puntets del paper); es retalla amb una mica de marge
massa = alfa.point(lambda v: 255 if v > 90 else 0).filter(ImageFilter.MinFilter(7))
x0, y0, x1, y1 = massa.getbbox()
m = 14
caixa = (max(0, x0 - m), max(0, y0 - m), min(foto.width, x1 + m), min(foto.height, y1 + m))
pla, alfa = pla.crop(caixa), alfa.crop(caixa)
# fora de la forma (dilatada), res: així no queden taquetes de paper al voltant
forma = alfa.point(lambda v: 255 if v > 90 else 0).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(2))
alfa = ImageChops.multiply(alfa, forma)

# 4. el color de la tinta sense el blanc del paper barrejat (c = (p - (1 - a) * 255) / a)
def destenyeix(p, a):
    return a_L(ImageMath.lambda_eval(lambda e: (e["p"] - (255 - e["a"])) * 255 / e["m"], p=F(p), a=F(a), m=F(a, 1)))
color = Image.merge("RGBA", [destenyeix(c, alfa) for c in pla.split()] + [alfa])


def quadrat(im, costat, marge=0.04):
    """centrat en un quadrat transparent, amb la proporció de sempre"""
    w, h = im.size
    esc = costat * (1 - 2 * marge) / max(w, h)
    petit = im.resize((round(w * esc), round(h * esc)), Image.LANCZOS)
    q = Image.new(im.mode, (costat, costat), (0,) * len(im.mode))
    q.paste(petit, ((costat - petit.width) // 2, (costat - petit.height) // 2))
    return q


# el plat escalfat, en color: 192 px (es veu com a molt a 64 px, i al mòbil hi ha 3 píxels per punt)
# (amb una paleta de 256 colors: pesa molt menys i no es nota)
quadrat(color, 192).quantize(256, method=Image.Quantize.FASTOCTREE).save("public/tomaquet-color.png", optimize=True)

# la icona del selector: en blanc i negre, com la dels natxos (tinta gris fosc)
# el dibuix sobre blanc, en grisos: com més clar, més transparent (es veu el ratllat de la cera)
sobre_blanc = Image.new("RGB", color.size, (255, 255, 255))
sobre_blanc.paste(color, mask=color.split()[3])
alfa_bn = ImageOps.invert(ImageOps.grayscale(sobre_blanc)).point(lambda v: min(255, int(v * 1.25)))
quadrat(Image.merge("LA", (Image.new("L", alfa.size, 30), alfa_bn)), 128).save("public/tomaquet.png", optimize=True)

# el microones escalfant: el mateix dibuix, però tot d'un sol vermell (les fulles també), sobre el plat
buit = Image.open(BUIT).convert("RGB")
W, H = buit.size
ample = 205                                    # ocupa com els natxos
esc = ample / color.width
# l'opacitat de cada punt surt de com de fosc és el dibuix: es veuen els traços de la cera i les fulles
# (més fosques) se separen del tomàquet
vermell_a = ImageOps.invert(ImageOps.grayscale(sobre_blanc)).point(lambda v: min(255, int(v * 1.35)))
vermell_a = vermell_a.resize((ample, round(color.height * esc)), Image.LANCZOS)
x, y = 438 - ample // 2, 662 - vermell_a.height   # centrat al plat, assegut a sobre
capa = Image.new("RGB", (W, H), (255, 255, 255))
capa.paste(Image.new("RGB", vermell_a.size, VERMELL), (x, y), vermell_a)
# el tomàquet tapa el que té darrere (el terra i el plat)
tapa = Image.new("L", (W, H), 0)
tapa.paste(vermell_a.point(lambda v: 255 if v > 40 else 0).filter(ImageFilter.MaxFilter(5)), (x, y))
fons_m = buit.copy()
fons_m.paste((255, 255, 255), mask=tapa.filter(ImageFilter.GaussianBlur(1.5)))
# el fum: el mateix dels natxos (només el seu vermell), just a sobre del tomàquet
natxos = Image.open(NATXOS).convert("RGB")
FUM = (355, 372, 520, 488)
fum = natxos.crop(FUM)
px = fum.load()
for j in range(fum.height):
    for i in range(fum.width):
        r, g, b = px[i, j]
        if r - (g + b) / 2 < 25:
            px[i, j] = (255, 255, 255)
dalt = y + min(j for j in range(vermell_a.height) if vermell_a.crop((0, j, vermell_a.width, j + 1)).getextrema()[1] > 60)
zona = (438 - fum.width // 2, dalt - fum.height - 8)
capa.paste(ImageChops.multiply(capa.crop((*zona, zona[0] + fum.width, zona[1] + fum.height)), fum), zona)
escalfant = ImageChops.multiply(fons_m, capa)
escalfant.save("public/microones-reheating-pomodoro-a-ma-bw-1.webp", quality=80, method=6)
