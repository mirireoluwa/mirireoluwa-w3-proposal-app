"""Builds the three PDF fonts in lib/pdf/fonts from the Google Fonts originals.

Run once: pip install fonttools uharfbuzz, then python3 dev/build-pdf-fonts.py <folder with the originals>
The PDF library ignores where a font says to place a loose accent, so ọ́ prints as ọ with the accent beside it.
Letters like that have no single Unicode character. This gives Public Sans one ready-made shape for each.
"""
import sys
import unicodedata
from pathlib import Path

import uharfbuzz as hb
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

source, target = Path(sys.argv[1]), Path(__file__).parent.parent / "lib/pdf/fonts"

for name, file, axes in [
    ("InstrumentSans-Regular", "InstrumentSans.ttf", {"wght": 400, "wdth": 100}),
    ("PublicSans-Regular", "PublicSans.ttf", {"wght": 400}),
    ("SpaceGrotesk-Light", "SpaceGrotesk.ttf", {"wght": 300}),
]:
    instantiateVariableFont(TTFont(source / file), axes).save(target / f"{name}.ttf")

path = target / "PublicSans-Regular.ttf"
font, shaper = TTFont(path), hb.Font(hb.Face(path.read_bytes()))
cmap, glyphs, rules = font.getBestCmap(), font.getGlyphSet(), []
for letter in "aeiounmsẹọịụṣ" + "aeiounmsẹọịụṣ".upper():
    for mark in "\u0300\u0301\u0302\u0304\u030c":
        text = unicodedata.normalize("NFC", letter + mark)
        if len(text) == 1:
            continue                              # Unicode already has it, and so does the font
        run = hb.Buffer()
        run.add_str(text)
        run.guess_segment_properties()
        hb.shape(shaper, run)
        names = [font.getGlyphName(i.codepoint) for i in run.glyph_infos]
        pen, x = TTGlyphPen(glyphs), 0
        for glyph, place in zip(names, run.glyph_positions):
            pen.addComponent(glyph, (1, 0, 0, 1, x + place.x_offset, place.y_offset))
            x += place.x_advance
        made = f"{cmap[ord(text[0])]}_{cmap[ord(mark)]}"
        font["glyf"][made], font["hmtx"][made] = pen.glyph(), (x, 0)
        rules.append(f"sub {cmap[ord(text[0])]} {cmap[ord(mark)]} by {made};")
addOpenTypeFeaturesFromString(font, "feature ccmp { " + " ".join(rules) + " } ccmp;", tables=["GSUB"])
font.save(path)
print(len(rules), "letters added")
