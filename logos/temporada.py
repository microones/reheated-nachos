# Dels dibuixos a mà dels plats de temporada (fets amb bolígraf) treu les imatges de cada plat:
#   public/<plat>-color.png        el plat escalfat, amb els colors de la tinta (fons transparent)
#   public/<plat>-color-fosc.png   el mateix per al mode fosc: el que hi ha dins el traç, blanc
#   public/<plat>.png              la icona del selector, en blanc i negre
#   public/microones-reheating-<plat>.webp
#                                  el microones escalfant-lo: tot en vermell (el tema el repinta) i amb el fum dels natxos
#   public/microones-reheating-<plat>-silueta.webp   el mateix, quan encara no s'ha desbloquejat: només la silueta
# Ús: python3 -I logos/temporada.py [plat...]   (des de l'arrel del repo)
# Per afegir-ne un: la foto a logos/<plat>-original.jpg, una línia a PLATS i, després, MENJARS (public/js/menjar.js) i menjars.ts.
import sys
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageMath, ImageOps

# retall: on és el dibuix a la foto (x0, y0, x1, y1), sense res més a dins; ample: què ocupa al microones, en píxels (els
# natxos, 205); gruix: quant s'engreixa el traç del bolígraf, que és molt prim (color, icona i microones); ple: cada forma
# tancada (els grans de raïm) s'omple, només en mode fosc, amb un traç de boli tret del tomàquet, des d'aquella alçada (0-1) en avall
PLATS = {
    "raim": dict(retall=(540, 145, 900, 525), ample=190, gruix=(3, 5, 3), ple=dict(des=0.33, clar=(238, 214, 246), tinta=(158, 78, 188), fosc=(140, 50, 160))),
    "monster": dict(retall=(296, 532, 562, 1050), ample=125, gruix=(9, 11, 7)),
}
BUIT = "public/microones-a-ma-bw-1.webp"
NATXOS = "public/microones-reheating-nachos-a-ma-bw-1.webp"
VERMELL = (245, 30, 30)
GARGOT = (610, 730, 1230, 1065)   # on el tomàquet és ple de gargot, a la foto
TANCA = 15   # fins a quin forat del traç es dona per tancat (píxels)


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


def opacitat(pla, llindar=38, rang=95):
    """com de lluny és del blanc (el canal més fosc)"""
    r, g, b = pla.split()
    fosc = ImageOps.invert(ImageChops.darker(ImageChops.darker(r, g), b))
    return fosc.point(lambda v: 0 if v < llindar else min(255, int((v - llindar) * 255 / rang)))


def sense_puntets(alfa, minim=250):
    """fora les taquetes del paper: les illes de tinta de menys de `minim` píxels"""
    forma = alfa.point(lambda v: 255 if v > 60 else 0).filter(ImageFilter.MaxFilter(5))
    px, queda = forma.load(), Image.new("L", forma.size, 0)
    for y in range(forma.height):
        for x in range(forma.width):
            if px[x, y] != 255:
                continue
            illa, pila = [], [(x, y)]
            px[x, y] = 1
            while pila:
                i, j = pila.pop()
                illa.append((i, j))
                for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                    if 0 <= a < forma.width and 0 <= b < forma.height and px[a, b] == 255:
                        px[a, b] = 1
                        pila.append((a, b))
            if len(illa) >= minim:
                for p in illa:
                    queda.putpixel(p, 255)
    return ImageChops.multiply(alfa, queda.filter(ImageFilter.GaussianBlur(1)))


def destenyeix(p, a):
    """el color de la tinta sense el blanc del paper barrejat"""
    return a_L(ImageMath.lambda_eval(lambda e: (e["p"] - (255 - e["a"])) * 255 / e["m"], p=F(p), a=F(a), m=F(a, 1)))


def engreixa(color, gruix):
    """el traç més gruixut: cada píxel nou agafa el color de la tinta del costat"""
    if gruix < 3:
        return color
    a = color.getchannel("A").filter(ImageFilter.MaxFilter(gruix)).filter(ImageFilter.GaussianBlur(0.8))
    sobre = Image.new("RGB", color.size, (255, 255, 255))
    sobre.paste(color, mask=color.getchannel("A"))
    tinta = sobre.filter(ImageFilter.MinFilter(gruix + 2))
    tinta.paste(color.convert("RGB"), mask=color.getchannel("A").point(lambda v: 255 if v > 200 else 0))
    tinta.putalpha(a)
    return tinta


def quadrat(im, costat, marge=0.04):
    w, h = im.size
    esc = costat * (1 - 2 * marge) / max(w, h)
    petit = im.resize((round(w * esc), round(h * esc)), Image.LANCZOS)
    q = Image.new(im.mode, (costat, costat), (0,) * len(im.mode))
    q.paste(petit, ((costat - petit.width) // 2, (costat - petit.height) // 2))
    return q


def amb_dins_blanc(im):
    """el blanc del paper és transparent: sobre el fons fosc, l'interior es veuria negre (com a crispetes.py)"""
    a = im.getchannel("A")
    paret = a.point(lambda v: 255 if v > 40 else 0).filter(ImageFilter.MaxFilter(5))
    fora = Image.new("L", (im.width + 2, im.height + 2), 0)
    fora.paste(paret, (1, 1))
    ImageDraw.floodfill(fora, (0, 0), 128)
    dins = fora.crop((1, 1, im.width + 1, im.height + 1)).point(lambda v: 0 if v == 128 else 255)
    dins = dins.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    fons = Image.new("RGBA", im.size, (255, 255, 255, 0))
    fons.putalpha(dins)
    return Image.alpha_composite(fons, im), dins


def farciment(color, des, clar, tinta, fosc):
    """omple cada forma tancada pel traç amb un retall del gargot del tomàquet, girat diferent a cada una (així es
    distingeixen), i repintat: on el boli no hi va passar, `clar`; on va passar, `tinta`"""
    gargot = Image.open("logos/tomaquet-original.jpg").convert("RGB").crop(GARGOT)
    # el traç es veu als forats que deixa (canal verd) i on el boli hi passa dos cops (vermell). Menys la llum de la foto,
    # que canvia d'un costat a l'altre. Repetit en mirall a dalt i a baix, perquè en girar-lo no s'acabi
    def relleu(canal, força):
        c = gargot.getchannel(canal).filter(ImageFilter.GaussianBlur(1.6))
        return ImageMath.lambda_eval(lambda e: (e["l"] - e["c"]) * força, l=F(c.filter(ImageFilter.GaussianBlur(22))), c=F(c))
    un = a_L(ImageMath.lambda_eval(lambda e: 165 + e["r"] + e["g"], r=relleu("R", 3.2), g=relleu("G", 2.2)))
    traç = Image.new("L", (un.width, un.height * 3))
    for k in range(3):
        traç.paste(un if k == 1 else ImageOps.flip(un), (0, k * un.height))
    # el traç, engreixat, perquè les formes que no estan del tot tancades també comptin
    paret = color.getchannel("A").point(lambda v: 255 if v > 70 else 0).filter(ImageFilter.MaxFilter(TANCA))
    buits = ImageOps.expand(ImageOps.invert(paret), 1, 255)
    ImageDraw.floodfill(buits, (0, 0), 0)
    buits = buits.crop((1, 1, color.width + 1, color.height + 1))
    ImageDraw.Draw(buits).rectangle((0, 0, buits.width, int(buits.height * des)), fill=0)
    # entre gra i gra, més fosc
    entremig = amb_dins_blanc(color)[1]
    ImageDraw.Draw(entremig).rectangle((0, 0, color.width, int(color.height * des)), fill=0)
    capa, n = Image.new("RGBA", color.size, (*fosc, 0)), 0
    capa.putalpha(entremig)
    for y in range(0, buits.height, 3):
        for x in range(0, buits.width, 3):
            if buits.getpixel((x, y)) != 255:
                continue
            ImageDraw.floodfill(buits, (x, y), 100)
            gra = buits.point(lambda v: 255 if v == 100 else 0)
            ImageDraw.floodfill(buits, (x, y), 0)
            if gra.histogram()[255] < 300:
                continue
            x0, y0, x1, y1 = gra.getbbox()
            n += 1
            costat = int(max(x1 - x0, y1 - y0) * 1.5) + 8
            gir = traç.rotate(20 + 67 * n % 180, Image.BICUBIC)
            cx, cy = gir.width // 2, gir.height // 2
            tros = gir.crop((cx - costat // 2, cy - costat // 2, cx - costat // 2 + costat, cy - costat // 2 + costat))
            pintat = ImageOps.colorize(tros, clar, tinta)
            # fins a sota del contorn, perquè no hi quedi cap vora blanca
            mascara = gra.filter(ImageFilter.MaxFilter(TANCA + 6)).filter(ImageFilter.GaussianBlur(0.8))
            sobre = Image.new("RGBA", color.size, (0, 0, 0, 0))
            sobre.paste(pintat, ((x0 + x1 - costat) // 2, (y0 + y1 - costat) // 2))
            sobre.putalpha(mascara)
            capa = Image.alpha_composite(capa, sobre)
    return capa


def en_grisos(color):
    s = Image.new("RGB", color.size, (255, 255, 255))
    s.paste(color, mask=color.getchannel("A"))
    return ImageOps.invert(ImageOps.grayscale(s))


buit = Image.open(BUIT).convert("RGB")
W, H = buit.size
FUM = (355, 372, 520, 488)
fum = Image.open(NATXOS).convert("RGB").crop(FUM)
px = fum.load()
for j in range(fum.height):
    for i in range(fum.width):
        r, g, b = px[i, j]
        if r - (g + b) / 2 < 25:
            px[i, j] = (255, 255, 255)

for nom in sys.argv[1:] or PLATS:
    p = PLATS[nom]
    foto = Image.open(f"logos/{nom}-original.jpg").convert("RGB").crop(p["retall"])
    foto = foto.resize((foto.width * 2, foto.height * 2), Image.LANCZOS)
    pla = aplana(foto)
    alfa = sense_puntets(opacitat(pla))
    color = Image.merge("RGBA", [destenyeix(c, alfa) for c in pla.split()] + [alfa])
    x0, y0, x1, y1 = alfa.point(lambda v: 255 if v > 60 else 0).getbbox()
    color = ImageOps.expand(color.crop((x0, y0, x1, y1)), 12, (0, 0, 0, 0))
    gruix_color, gruix_icona, gruix_micro = p["gruix"]

    farcit = farciment(color, **p["ple"]) if "ple" in p else None

    def traç(gruix, ple):
        im = engreixa(color, gruix)
        return Image.alpha_composite(farcit, im) if ple else im

    quadrat(traç(gruix_color, False), 192).save(f"public/{nom}-color.png", optimize=True)
    quadrat(amb_dins_blanc(traç(gruix_color, farcit))[0], 192).save(f"public/{nom}-color-fosc.png", optimize=True)

    # els que s'omplen (el raïm), plens només en mode fosc: la icona i el microones també en tenen una versió "-fosc"
    for ple, cua in ((False, ""), (True, "-fosc"))[:2 if farcit else 1]:
        # la icona del selector es veu a 24 px: el traç, més gruixut
        icona = en_grisos(traç(gruix_icona, ple)).point(lambda v: min(255, int(v * 1.7)))
        quadrat(Image.merge("LA", (Image.new("L", icona.size, 30), icona)), 128).save(f"public/{nom}{cua}.png", optimize=True)

        # al microones: assegut al plat; el dibuix tapa el que té darrere
        gros = traç(gruix_micro, ple)
        mida = (p["ample"], round(gros.height * p["ample"] / gros.width))
        a = en_grisos(gros).point(lambda v: min(255, int(v * 1.7))).resize(mida, Image.LANCZOS)
        dins = amb_dins_blanc(gros)[1].resize(mida, Image.LANCZOS)
        x, y = 438 - mida[0] // 2, 664 - mida[1]
        capa = Image.new("RGB", (W, H), (255, 255, 255))
        capa.paste(Image.new("RGB", mida, VERMELL), (x, y), a)
        fons = buit.copy()
        fons.paste((255, 255, 255), (x, y, x + mida[0], y + mida[1]), dins)
        zona = (438 - fum.width // 2, y - fum.height - 6)
        capa.paste(ImageChops.multiply(capa.crop((*zona, zona[0] + fum.width, zona[1] + fum.height)), fum), zona)
        ImageChops.multiply(fons, capa).save(f"public/microones-reheating-{nom}{cua}.webp", quality=80, method=6)

    # al microones, el que encara no s'ha desbloquejat: només la silueta, tota del color del tema
    gros = traç(gruix_micro, False)
    mida = (p["ample"], round(gros.height * p["ample"] / gros.width))
    forma = ImageChops.lighter(gros.getchannel("A"), amb_dins_blanc(gros)[1]).point(lambda v: min(255, v * 2)).resize(mida, Image.LANCZOS)
    x, y = 438 - mida[0] // 2, 664 - mida[1]
    im = buit.copy()
    im.paste(VERMELL, (x, y, x + mida[0], y + mida[1]), forma)
    zona = (438 - fum.width // 2, y - fum.height - 6)
    im.paste(ImageChops.multiply(im.crop((*zona, zona[0] + fum.width, zona[1] + fum.height)), fum), zona)
    im.save(f"public/microones-reheating-{nom}-silueta.webp", quality=80, method=6)
