# De les fotos dels dibuixos a mà de les crispetes treu les imatges del plat:
#   public/crispetes-color.png     el plat fet (el cubell), amb els seus colors (fons transparent)
#   public/crispetes-color-fosc.png  el mateix per al mode fosc: el que hi ha dins el traç, blanc
#   public/crispetes.png           la icona del selector, en blanc i negre
#   public/microones-reheating-crispetes-1.webp, -2, -3
#                                  el microones amb la bossa unflant-se (de menys a més): tot en vermell
#                                  (el tema el repinta) i amb el fum dels natxos
# Ús: python3 -I logos/crispetes.py   (des de l'arrel del repo)
from PIL import ImageDraw, Image, ImageChops, ImageFilter, ImageMath, ImageOps

BOSSES = "logos/crispetes-bosses-original.jpg"     # les tres bosses, de dalt a baix
CUBELL = "logos/crispetes-original.jpg"            # el cubell, sobre el paper blanc
BUIT = "public/microones-a-ma-bw-1.webp"
NATXOS = "public/microones-reheating-nachos-a-ma-bw-1.webp"
VERMELL = (245, 30, 30)


def F(im, minim=None):
    if minim is not None:
        im = im.point(lambda v: max(v, minim))
    return im.convert("F")


def a_L(im):
    return im.convert("L")


def aplana(foto):
    """el paper no és blanc ni igual pertot: s'estima el fons i es divideix per ell"""
    petit = foto.resize((foto.width // 16, foto.height // 16), Image.BILINEAR)
    fons = petit.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(3)).resize(foto.size, Image.BILINEAR)
    return Image.merge("RGB", [a_L(ImageMath.lambda_eval(lambda e: e["c"] * 255 / e["f"], c=F(c), f=F(f, 1))) for c, f in zip(foto.split(), fons.split())])


def opacitat(pla, llindar=28, rang=150):
    """com de lluny és del blanc (el canal més fosc)"""
    r, g, b = pla.split()
    fosc = ImageOps.invert(ImageChops.darker(ImageChops.darker(r, g), b))
    return fosc.point(lambda v: 0 if v < llindar else min(255, int((v - llindar) * 255 / rang)))


def destenyeix(p, a):
    """el color de la tinta sense el blanc del paper barrejat"""
    return a_L(ImageMath.lambda_eval(lambda e: (e["p"] - (255 - e["a"])) * 255 / e["m"], p=F(p), a=F(a), m=F(a, 1)))


def a_color(pla, alfa):
    return Image.merge("RGBA", [destenyeix(c, alfa) for c in pla.split()] + [alfa])


def retalla(im, alfa, marge=10):
    x0, y0, x1, y1 = alfa.point(lambda v: 255 if v > 60 else 0).getbbox()
    caixa = (max(0, x0 - marge), max(0, y0 - marge), min(im.width, x1 + marge), min(im.height, y1 + marge))
    return im.crop(caixa)


def quadrat(im, costat, marge=0.04):
    w, h = im.size
    esc = costat * (1 - 2 * marge) / max(w, h)
    petit = im.resize((round(w * esc), round(h * esc)), Image.LANCZOS)
    q = Image.new(im.mode, (costat, costat), (0,) * len(im.mode))
    q.paste(petit, ((costat - petit.width) // 2, (costat - petit.height) // 2))
    return q


def sobre_blanc(color):
    s = Image.new("RGB", color.size, (255, 255, 255))
    s.paste(color, mask=color.split()[3])
    return s


# ---- el cubell ----
foto = Image.open(CUBELL).convert("RGB")
# fora: el tomàquet, que surt a l'esquerra
zona = (470, 280, 1330, 1190)
foto = foto.crop(zona)
pla = aplana(foto)
alfa = opacitat(pla)
# sense els puntets del paper: només el que forma part d'un traç
traç = alfa.point(lambda v: 255 if v > 70 else 0).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(1.5))
alfa = ImageChops.multiply(alfa, traç)
cubell = retalla(a_color(pla, alfa), alfa)

# el plat fet, en color (192 px, com els altres)
quadrat(cubell, 192).save("public/crispetes-color.png", optimize=True)
# per al mode fosc: el blanc del paper és transparent, i sobre el fons fosc les crispetes i les ratlles del cubell
# es veurien negres. Es pinta de blanc el que queda tancat pel traç (s'omple des de fora, amb el traç una mica
# engruixit perquè no s'escoli pels foradets), sota el dibuix
def amb_dins_blanc(im):
    a = im.getchannel("A")
    paret = a.point(lambda v: 255 if v > 40 else 0).filter(ImageFilter.MaxFilter(5))
    fora = Image.new("L", (im.width + 2, im.height + 2), 0)
    fora.paste(paret, (1, 1))
    ImageDraw.floodfill(fora, (0, 0), 128)
    dins = fora.crop((1, 1, im.width + 1, im.height + 1)).point(lambda v: 0 if v == 128 else 255)
    dins = dins.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))   # sense sortir del traç
    fons = Image.new("RGBA", im.size, (255, 255, 255, 0))
    fons.putalpha(dins)
    return Image.alpha_composite(fons, im)
quadrat(amb_dins_blanc(cubell), 192).save("public/crispetes-color-fosc.png", optimize=True)
# la icona del selector, en blanc i negre (tinta gris fosc; com més clar, més transparent)
alfa_bn = ImageOps.invert(ImageOps.grayscale(sobre_blanc(cubell))).point(lambda v: min(255, int(v * 1.25)))
quadrat(Image.merge("LA", (Image.new("L", cubell.size, 30), alfa_bn)), 128).save("public/crispetes.png", optimize=True)

# ---- les tres bosses, al microones ----
foto = Image.open(BOSSES).convert("RGB")
pla = aplana(foto)
r, g, b = [c.convert("F") for c in pla.split()]
# el retolador és taronja: l'opacitat surt de com de taronja és (el paper i l'ombra són grisos)
taronja = a_L(ImageMath.lambda_eval(lambda e: (e["r"] - e["b"] - 25) * 255 / 120, r=r, b=b))
CAIXES = [(760, 170, 1240, 440), (640, 600, 1190, 860), (650, 990, 1290, 1430)]
bosses = []
for c in CAIXES:
    a = taronja.crop(c)
    a = ImageChops.multiply(a, a.point(lambda v: 255 if v > 80 else 0).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(2)))
    bosses.append(a.crop(a.point(lambda v: 255 if v > 60 else 0).getbbox()))

buit = Image.open(BUIT).convert("RGB")
W, H = buit.size
natxos = Image.open(NATXOS).convert("RGB")
FUM = (355, 372, 520, 488)
fum = natxos.crop(FUM)
px = fum.load()
for j in range(fum.height):
    for i in range(fum.width):
        rr, gg, bb = px[i, j]
        if rr - (gg + bb) / 2 < 25:
            px[i, j] = (255, 255, 255)

ESC = 0.75         # la mateixa escala per a les tres: així es veu com creix
for n, bossa in enumerate(bosses, 1):
    a = bossa.resize((round(bossa.width * ESC), round(bossa.height * ESC)), Image.LANCZOS)
    x, y = 438 - a.width // 2, 664 - a.height      # centrada al plat, asseguda a sobre
    capa = Image.new("RGB", (W, H), (255, 255, 255))
    capa.paste(Image.new("RGB", a.size, VERMELL), (x, y), a)
    tapa = Image.new("L", (W, H), 0)
    tapa.paste(a.point(lambda v: 255 if v > 40 else 0).filter(ImageFilter.MaxFilter(5)), (x, y))
    fons_m = buit.copy()
    fons_m.paste((255, 255, 255), mask=tapa.filter(ImageFilter.GaussianBlur(1.5)))
    # el fum, just a sobre de la bossa
    zona_f = (438 - fum.width // 2, y - fum.height - 6)
    capa.paste(ImageChops.multiply(capa.crop((*zona_f, zona_f[0] + fum.width, zona_f[1] + fum.height)), fum), zona_f)
    ImageChops.multiply(fons_m, capa).save(f"public/microones-reheating-crispetes-{n}.webp", quality=80, method=6)
