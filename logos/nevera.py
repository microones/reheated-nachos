# Dels tres dibuixos a llapis de la nevera (tancada, mig oberta i oberta) treu les imatges del rebost:
#   public/nevera-tancada.webp, public/nevera-mig-oberta.webp i public/nevera-oberta.webp
# Només el traç, tal com és (el gris i el gruix del llapis), sobre transparent (en mode fosc, el CSS l'inverteix), i totes tres
# de la mateixa mida i amb el
# cos de la nevera al mateix lloc: posades l'una a sobre de l'altra, encaixen. Primer es posen els quatre cantons al mateix
# lloc i, després, es ressegueixen els dos costats del cos fila per fila i es porten a la mitjana de tots tres.
#   public/nevera-petita-{tancada,mig-oberta}.png   les mateixes, petites
#   public/nevera-zona-<nom>.png   on és cada part que es pinta (la llum de la mig oberta, el calaix, el que hi ha a dins i el
#   prestatge de les begudes): una màscara, i el color el posa el CSS
# Ús: python3 -I logos/nevera.py   (des de l'arrel del repo). Els originals, a logos/nevera-<nom>-original.jpg, sense metadades.
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageMath

# els quatre cantons del cos a cada foto, en tant per u de l'amplada (3) i l'alçada (4): dalt esquerra i dreta, baix dreta i esquerra
CANTONS = {
    "tancada": ((152, 101), (498, 95), (484, 826), (170, 815)),
    "mig-oberta": ((221, 100), (539, 100), (525, 785), (222, 775)),
    "oberta": ((71, 124), (362, 121), (349, 757), (80, 747)),
}
FOTO = (675, 900)                    # (la mida en què s'han mesurat)
COS = (400, 852)                     # el cos, a la imatge que en surt
MARGE = (190, 24, 400, 46)           # esquerra (les ratlletes de la mig oberta), dalt, dreta (la porta oberta) i baix
MIDA = (MARGE[0] + COS[0] + MARGE[2], MARGE[1] + COS[1] + MARGE[3])
# (taques del paper i restes d'altres dibuixos, a la imatge que en surt)
ESBORRA = {"tancada": [], "mig-oberta": [], "oberta": [(934, 0, 990, 102)]}


def coeficients(desti, origen):
    """la perspectiva que porta cada punt del destí al de l'origen (8 equacions, per Gauss)"""
    m = []
    for (x, y), (u, v) in zip(desti, origen):
        m.append([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
        m.append([0, 0, 0, x, y, 1, -v * x, -v * y, v])
    for i in range(8):
        p = max(range(i, 8), key=lambda r: abs(m[r][i]))
        m[i], m[p] = m[p], m[i]
        m[i] = [v / m[i][i] for v in m[i]]
        for r in range(8):
            if r != i:
                m[r] = [a - m[r][i] * b for a, b in zip(m[r], m[i])]
    return [f[8] for f in m]


def illes(alfa, minim=70, fort=62):
    """on hi ha traç: fora les taques del paper (les illes petites, o sense cap punt una mica fosc)"""
    forma = alfa.point(lambda v: v if v > 22 else 0)
    px, queda = forma.load(), Image.new("L", forma.size, 0)
    q = queda.load()
    for y in range(forma.height):
        for x in range(forma.width):
            if not px[x, y]:
                continue
            illa, pila, dalt = [], [(x, y)], px[x, y]
            px[x, y] = 0
            while pila:
                a, b = pila.pop()
                illa.append((a, b))
                for c in range(max(0, a - 2), min(forma.width, a + 3)):
                    for d in range(max(0, b - 2), min(forma.height, b + 3)):
                        if px[c, d]:
                            dalt = max(dalt, px[c, d])
                            px[c, d] = 0
                            pila.append((c, d))
            if len(illa) >= minim and dalt >= fort:
                for a, b in illa:
                    q[a, b] = 255
    return queda


def traç(nom):
    """el traç ben marcat, per trobar els costats i les zones (el que es veu és `llapis`)"""
    foto = Image.open(f"logos/nevera-{nom}-original.jpg").convert("L")
    k = foto.width / FOTO[0]
    x0, y0 = MARGE[0], MARGE[1]
    x1, y1 = x0 + COS[0], y0 + COS[1]
    c = coeficients([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], [(x * k, y * k) for x, y in CANTONS[nom]])
    # el paper no és blanc ni igual pertot: s'estima el fons i es divideix per ell
    # (d'a prop, perquè el fons s'endugui també les ombres: el que és més ample que un traç no és llapis)
    petit = foto.resize((foto.width // 5, foto.height // 5), Image.BOX)
    fons = petit.filter(ImageFilter.MaxFilter(11)).filter(ImageFilter.MinFilter(9)).filter(ImageFilter.GaussianBlur(3)).resize(foto.size, Image.BILINEAR)
    pla = ImageMath.lambda_eval(lambda e: e["f"] * 255 / e["g"], f=foto.convert("F"), g=fons.point(lambda v: max(v, 1)).convert("F")).convert("L")
    pla = pla.filter(ImageFilter.GaussianBlur(1.2)).transform(MIDA, Image.PERSPECTIVE, c, Image.BICUBIC, fillcolor=255)
    # el llapis és clar: del que es distingeix del paper cap avall, ben fosc
    alfa = pla.point(lambda v: max(0, min(255, int((238 - v) * 255 / 88))))
    alfa = ImageChops.darker(alfa, illes(alfa).filter(ImageFilter.MaxFilter(3)))
    d = ImageDraw.Draw(alfa)
    for caixa in ESBORRA[nom]:
        d.rectangle(caixa, fill=0)
    return alfa


FI = 1.6                             # la imatge que es veu, més gran que la mida: el detall que tenen les fotos
# on hi ha ratllat suau (el calaix i el prestatge de les begudes): el fons s'hi estima de més lluny, perquè no se l'endugui
RATLLAT = {"tancada": [], "mig-oberta": [], "oberta": [(212, 462, 588, 541), (600, 492, 944, 534)]}


def llapis(nom, marcat):
    """el traç com és al paper: ni més fosc ni més gruixut"""
    foto = Image.open(f"logos/nevera-{nom}-original.jpg").convert("L")
    k = foto.width / FOTO[0]
    mida = (round(MIDA[0] * FI), round(MIDA[1] * FI))
    x0, y0 = MARGE[0] * FI, MARGE[1] * FI
    x1, y1 = x0 + COS[0] * FI, y0 + COS[1] * FI
    c = coeficients([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], [(x * k, y * k) for x, y in CANTONS[nom]])

    def pla(finestra, difumina):
        petit = foto.resize((foto.width // 5, foto.height // 5), Image.BOX)
        fons = petit.filter(ImageFilter.MaxFilter(finestra)).filter(ImageFilter.MinFilter(finestra - 2)).filter(ImageFilter.GaussianBlur(difumina)).resize(foto.size, Image.BILINEAR)
        i = ImageMath.lambda_eval(lambda e: e["f"] * 255 / e["g"], f=foto.convert("F"), g=fons.point(lambda v: max(v, 1)).convert("F")).convert("L")
        return i.transform(mida, Image.PERSPECTIVE, c, Image.BICUBIC, fillcolor=255)
    alfa = pla(11, 3).point(lambda v: max(0, min(255, int((242 - v) * 255 / 165))))
    prop = illes(marcat).filter(ImageFilter.MaxFilter(5)).resize(mida, Image.BILINEAR)
    alfa = ImageChops.multiply(alfa, prop)
    if RATLLAT[nom]:
        suau = pla(45, 14).point(lambda v: max(0, min(255, int((236 - v) * 255 / 175))))
        on = Image.new("L", mida, 0)
        for caixa in RATLLAT[nom]:
            ImageDraw.Draw(on).rectangle([v * FI for v in caixa], fill=255)
        alfa = ImageChops.lighter(alfa, ImageChops.multiply(suau, on.filter(ImageFilter.GaussianBlur(3))))
    d = ImageDraw.Draw(alfa)
    for caixa in ESBORRA[nom]:
        d.rectangle([v * FI for v in caixa], fill=0)
    return alfa


Y0, Y1 = 112, 836   # entre la franja de dalt i les potes: on es ressegueixen els costats


def costat(alfa, des, fins):
    """la x d'un costat del cos a cada fila: comença on hi ha més traç entre `des` i `fins`, i el segueix cap avall"""
    borra = alfa.filter(ImageFilter.GaussianBlur(2))
    px = borra.load()
    x = max(range(des, fins), key=lambda a: sum(px[a, y] for y in range(Y0, Y0 + 14)))
    xs = []
    for y in range(Y0, Y1):
        prop = range(max(0, x - 3), min(alfa.width, x + 4))
        # (sense traç, es continua recte)
        fort = max(prop, key=lambda a: sum(px[a, min(Y1, y + d)] for d in (0, 3, 6)) - abs(a - x) * 12)
        if px[fort, y] > 25:
            x = fort
        xs.append(x)
    suau = [sum(xs[max(0, i - 9):i + 10]) / len(xs[max(0, i - 9):i + 10]) for i in range(len(xs))]

    def a(y):
        if y < Y0:   # (cap als cantons, que ja són al seu lloc)
            return base + (suau[0] - base) * max(0, (y - MARGE[1]) / (Y0 - MARGE[1]))
        if y >= Y1:
            return base + (suau[-1] - base) * max(0, (MARGE[1] + COS[1] - y) / (MARGE[1] + COS[1] - Y1))
        return suau[int(y - Y0)]
    base = MARGE[0] if des < 300 else MARGE[0] + COS[0]
    return a


def encaixa(alfa, meus, tots, pas=3, fi=1):
    """porta els dos costats del cos a la mitjana de tots tres dibuixos; el de fora es mou amb el costat que té"""
    W, H = MIDA
    malla = []
    for y in range(0, H, pas):
        b = min(H, y + pas)
        e = [[f(v) for f in meus] for v in (y, b)]
        t = [[sum(c[k](v) for c in tots) / len(tots) for k in (0, 1)] for v in (y, b)]
        le, ri = round((t[0][0] + t[1][0]) / 2), round((t[0][1] + t[1][1]) / 2)
        o = [lambda x, i=i: x + e[i][0] - t[i][0] if x <= t[i][0] else x + e[i][1] - t[i][1] if x >= t[i][1]
             else e[i][0] + (x - t[i][0]) * (e[i][1] - e[i][0]) / (t[i][1] - t[i][0]) for i in (0, 1)]
        for a, c in ((0, le), (le, ri), (ri, W)):
            malla.append((tuple(round(v * fi) for v in (a, y, c, b)), tuple(v * fi for v in (o[0](a), y, o[1](a), b, o[1](c), b, o[0](c), y))))
    return alfa.transform(alfa.size, Image.MESH, malla, Image.BICUBIC)


# un punt (o més) de dins de cada zona, a quin dibuix és, i si té forats de lletres
ZONES = {
    "llum": ("mig-oberta", [(222, 400)], False),
    "calaix": ("oberta", [(480, 435)], True),
    "dins-calaix": ("oberta", [(300, 505)], False),
    "begudes": ("oberta", [(700, 512), (625, 515), (920, 515)], False),
}
# on el traç té forats massa grossos: la ratlla de sota de CALAIX, la vora del prestatge de les begudes i el rètol
PARETS = {"mig-oberta": [], "oberta": [((205, 460), (260, 459), (330, 465), (400, 463), (470, 455), (540, 456), (600, 447)), ((592, 491), (660, 490), (790, 486), (880, 491), (950, 490))]}


def zona(nom, alfa, gruix=7):
    """la zona tancada pel traç (engreixat, perquè no s'escapi pels forats), fins sota de la ratlla"""
    dibuix, punts, lletres = ZONES[nom]
    murs = alfa.point(lambda v: 255 if v > 45 else 0).filter(ImageFilter.MaxFilter(gruix))
    for linia in PARETS[dibuix]:
        ImageDraw.Draw(murs).line(linia, fill=255, width=4)
    for p in punts:
        if murs.getpixel(p) == 0:
            ImageDraw.floodfill(murs, p, 128)
    z = murs.point(lambda v: 255 if v == 128 else 0).filter(ImageFilter.MaxFilter(gruix + 4))
    if lletres:
        z = z.filter(ImageFilter.MaxFilter(31)).filter(ImageFilter.MinFilter(31))
    if nom == "begudes":   # (una mica més amunt, fins a la ratlla de dalt: no s'hi ha de veure cap beguda a través)
        z = ImageChops.lighter(z, ImageChops.offset(z, 0, -4))
    im = Image.new("LA", z.size, 0)
    im.putalpha(z.filter(ImageFilter.GaussianBlur(0.8)))
    return im


if __name__ == "__main__":
    traços = {nom: traç(nom) for nom in CANTONS}
    costats = {nom: (costat(a, 184, 214), costat(a, 575, 606)) for nom, a in traços.items()}
    for nom, a in traços.items():
        alfa = encaixa(a, costats[nom], list(costats.values()))
        fi = encaixa(llapis(nom, a), costats[nom], list(costats.values()), fi=FI)
        im = Image.new("RGBA", fi.size, 0)
        im.putalpha(fi)
        im.save(f"public/nevera-{nom}.webp", quality=60, alpha_quality=70, method=6)
        if nom != "oberta":
            # les petites de la caixa del perfil d'un amic: el traç, més gruixut perquè es vegi
            petita = alfa.crop((0, 8, 606, 922)).point(lambda v: min(255, int(v * 1.6))).filter(ImageFilter.MaxFilter(7)).resize((153, 231), Image.LANCZOS)
            im = Image.new("LA", petita.size, 0)
            im.putalpha(petita)
            im.save(f"public/nevera-petita-{nom}.png", optimize=True)
        for z, (dibuix, *_) in ZONES.items():
            if dibuix == nom:
                zona(z, alfa).save(f"public/nevera-zona-{z}.png", optimize=True)
