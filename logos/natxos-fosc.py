# Fa public/natxos-color-fosc.png, el plat de natxos per al mode fosc.
# El blanc del paper és transparent: sobre el fons fosc, l'interior dels natxos es veuria negre.
# Es pinta de blanc el que queda tancat pel traç (s'omple des de fora, amb el traç una mica engruixit
# perquè no s'escoli pels foradets), sota el dibuix. Igual que les crispetes (crispetes.py).
# Ús: python3 logos/natxos-fosc.py
from PIL import Image, ImageDraw, ImageFilter

def amb_dins_blanc(im):
    a = im.getchannel("A")
    paret = a.point(lambda v: 255 if v > 40 else 0).filter(ImageFilter.MaxFilter(3))
    fora = Image.new("L", (im.width + 2, im.height + 2), 0)
    fora.paste(paret, (1, 1))
    ImageDraw.floodfill(fora, (0, 0), 128)
    dins = fora.crop((1, 1, im.width + 1, im.height + 1)).point(lambda v: 0 if v == 128 else 255)
    dins = dins.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
    fons = Image.new("RGBA", im.size, (255, 255, 255, 0))
    fons.putalpha(dins)
    return Image.alpha_composite(fons, im)

amb_dins_blanc(Image.open("public/natxos-color.png").convert("RGBA")).save("public/natxos-color-fosc.png", optimize=True)
