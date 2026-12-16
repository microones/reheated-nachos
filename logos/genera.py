import sys, numpy as np, potrace
from PIL import Image, ImageFilter
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = sys.argv[1]; OUT = f"{ROOT}/logos"
RED = "#f0302a"; INK = "#000000"
UP = 4  # sobremostreig abans de vectoritzar

def trace(png):
    im = Image.open(png).convert("RGBA")
    a = im.getchannel("A").resize((im.width*UP, im.height*UP), Image.LANCZOS).filter(ImageFilter.GaussianBlur(UP*0.6))
    arr = np.array(a) > 127
    bm = potrace.Bitmap(~arr)
    pl = bm.trace(turdsize=20, alphamax=1.1, opticurve=True, opttolerance=0.4)
    f = lambda p: f"{p.x/UP:.2f} {p.y/UP:.2f}"
    d = []
    for c in pl:
        d.append(f"M{f(c.start_point)}")
        for s in c.segments:
            d.append(f"L{f(s.c)}L{f(s.end_point)}" if s.is_corner else f"C{f(s.c1)} {f(s.c2)} {f(s.end_point)}")
        d.append("Z")
    return "".join(d), im.size, a.resize(im.size).point(lambda v: 255 if v>127 else 0)

fum_d, (fw, fh), fum_mask = trace(f"{ROOT}/public/fum.png")
nat_d, (nw, nh), nat_mask = trace(f"{ROOT}/public/natxo.png")

def svg(w, h, body, bg=None):
    r = f'<rect width="100%" height="100%" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w:.1f} {h:.1f}">{r}{body}</svg>\n'
def write(name, s): open(f"{OUT}/{name}", "w").write(s)

# peces soltes
write("fum.svg", svg(fw, fh, f'<path fill="{RED}" fill-rule="evenodd" d="{fum_d}"/>'))
write("natxo.svg", svg(nw, nh, f'<path fill="{RED}" fill-rule="evenodd" d="{nat_d}"/>'))

# ---- icona: natxo girat (-14°, com al títol) amb el fum a sobre ----
rot = nat_mask.rotate(14, expand=True, resample=Image.BICUBIC)   # PIL: antihorari
rb = rot.getbbox()                                  # caixa del natxo girat (px del llenç expandit)
rw, rh = rb[2]-rb[0], rb[3]-rb[1]
fbb = fum_mask.getbbox(); fwid = fbb[2]-fbb[0]; fhei = fbb[3]-fbb[1]
sc = (rw*0.85)/fwid                                 # el fum fa el 85% d'ample del natxo
gap = -fhei*sc*0.30
W = max(rw, fwid*sc); H = fhei*sc + gap + rh
pad = 0.04*max(W, H)
# natxo: gira al voltant del centre de la imatge i després el col·loquem
ncx, ncy = nw/2, nh/2
ex, ey = rot.width/2, rot.height/2
nat_x = (W/2) - ((rb[0]+rb[2])/2 - ex) - ncx
nat_y = fhei*sc + gap - rb[1] + ey - ncy - ((ey) - ey)
# (rb és relatiu al llenç expandit, el seu centre és (ex,ey))
nat_y = fhei*sc + gap - (rb[1]-ey) - ncy
icon_body = (f'<g fill="{RED}" fill-rule="evenodd">'
  f'<path transform="translate({(W-fwid*sc)/2 - fbb[0]*sc+pad:.2f} {-fbb[1]*sc+pad:.2f}) scale({sc:.4f})" d="{fum_d}"/>'
  f'<path transform="translate({nat_x+pad:.2f} {nat_y+pad:.2f}) rotate(-14 {ncx} {ncy})" d="{nat_d}"/></g>')
side = max(W, H)+2*pad
def square(body, w, h, pad_):
    s = max(w, h)
    return f'<g transform="translate({(s-w)/2:.2f} {(s-h)/2:.2f})">{body}</g>', s
ib, isz = square(icon_body, W+2*pad, H+2*pad, pad)
write("icona.svg", svg(isz, isz, ib))
write("icona-fons-blanc.svg", svg(isz, isz, ib, bg="#ffffff"))

# ---- text amb Georgia Bold (com l'h1) convertit a traços ----
font = TTFont("/System/Library/Fonts/Supplemental/Georgia Bold.ttf")
gs = font.getGlyphSet(); cmap = font.getBestCmap(); upm = font["head"].unitsPerEm
def text_path(txt, size=100):
    s = size/upm; x = 0; ds = []; pos = {}
    for i, ch in enumerate(txt):
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs); tp = TransformPen(pen, (s, 0, 0, -s, x, 0)); gs[g].draw(tp)
        ds.append(pen.getCommands()); pos[i] = x; x += gs[g].width*s
    return "".join(ds), x, pos
td, tw, pos = text_path("reheated nachos")
# natxo gran girat darrere de "nachos" i fum damunt de "reheated" (mides del CSS del títol)
reh_w = pos[8]                                # inici d'"nachos" (després de l'espai)
fum_h = 100; fum_w = fw/fh*fum_h
fum_x = (reh_w - 100*0.28)/2 - fum_w/2 + 0     # centrat sobre "reheated"
nat_h = 150; nat_wd = nw/nh*nat_h
nat_cx = tw + 0.15*100 - nat_wd/2; nat_cy = -35
natxo_g = f'<path transform="translate({nat_cx-nat_wd/2:.2f} {nat_cy-nat_h/2:.2f}) scale({nat_h/nh:.4f}) rotate(-14 {nw/2} {nh/2})" d="{nat_d}"/>'
fum_g = f'<path transform="translate({fum_x:.2f} {-75-fum_h:.2f}) scale({fum_h/fh:.4f})" d="{fum_d}"/>'
def logo_complet(bg=None, ink=INK):
    m = 20; x0, y0 = -m, -75-fum_h-m; w = tw+0.15*100+nat_wd/2+2*m; h = 75+fum_h+58+2*m
    body = (f'<g fill="{RED}" fill-rule="evenodd">{natxo_g}</g><path fill="{ink}" d="{td}"/>'
            f'<g fill="{RED}" fill-rule="evenodd">{fum_g}</g>')
    r = f'<rect x="{x0}" y="{y0}" width="{w}" height="{h}" fill="{bg}"/>' if bg else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0} {y0} {w:.1f} {h:.1f}">{r}{body}</svg>\n'
write("logo-complet.svg", logo_complet())
write("logo-complet-fons-blanc.svg", logo_complet(bg="#ffffff"))

# ---- exporta els PNG grans ----
import cairosvg
for n, w in {"icona":2048, "icona-fons-blanc":2048, "logo-complet":3000, "logo-complet-fons-blanc":3000,
             "fum":1200, "natxo":1600}.items():
    cairosvg.svg2png(url=f"{OUT}/{n}.svg", write_to=f"{OUT}/{n}.png", output_width=w)
