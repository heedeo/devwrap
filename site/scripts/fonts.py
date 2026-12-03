# Make static, Latin-subset TTF files from the repo's Geist WOFF2 files.
# Satori (the OG image renderer) reads TTF, OTF and WOFF, but not WOFF2,
# and it does not read variable fonts. Run once when the fonts change:
#   python3 -m venv .venv && .venv/bin/pip install fonttools brotli
#   .venv/bin/python site/scripts/fonts.py
import io, pathlib
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

root = pathlib.Path(__file__).resolve().parents[2]
out = root / "site" / "fonts"
out.mkdir(exist_ok=True)
# Basic Latin, the middle dot, the en dash and the right single quote.
UNICODES = list(range(0x20, 0x7F)) + [0xB7, 0x2013, 0x2019]


def small(font: TTFont, path: pathlib.Path):
    opts = subset.Options()
    opts.layout_features = ["kern", "liga", "tnum"]
    opts.flavor = None
    opts.name_IDs = ["*"]
    s = subset.Subsetter(opts)
    s.populate(unicodes=UNICODES)
    s.subset(font)
    font.flavor = None
    font.save(str(path))
    print(path.name, path.stat().st_size, "bytes")


for w in (450, 550, 650):
    f = TTFont(str(root / "assets" / "Geist-Variable.woff2"))
    f = instancer.instantiateVariableFont(f, {"wght": w})
    small(f, out / f"Geist-{w}.ttf")

small(TTFont(str(root / "assets" / "GeistPixel-Square.woff2")), out / "GeistPixel-Square.ttf")
