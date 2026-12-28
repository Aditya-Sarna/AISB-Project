# Makes extension/fonts/sovereign-pixel.woff: our own pixel capitals, for headings and buttons. (The website's pixel font may not
# be shared.) Each letter is drawn below on a grid 7 high; one em is 8 squares, so it is sharp at 16, 24, 32 and 48 px.
# Lowercase shows as capitals; what isn't here (Chinese) falls back to the next font. Needs: pip install fonttools
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
import os
G = {}
def draw(chars, *rows):
    for c, *g in zip(chars.split(), *[r.split() for r in rows]): G[c] = [x.replace(".", " ") for x in g]
draw("A B C D E F G H",
 ".###. ####. .#### ####. ##### ##### .#### #...#", "#...# #...# #.... #...# #.... #.... #.... #...#", "#...# #...# #.... #...# #.... #.... #.... #...#",
 "##### ####. #.... #...# ####. ####. #..## #####", "#...# #...# #.... #...# #.... #.... #...# #...#", "#...# #...# #.... #...# #.... #.... #...# #...#", "#...# ####. .#### ####. ##### #.... .#### #...#")
draw("I J K L M N O P",
 "### ..### #...# #.... #...# #...# .###. ####.", ".#. ....# #..#. #.... ##.## ##..# #...# #...#", ".#. ....# #.#.. #.... #.#.# #.#.# #...# #...#",
 ".#. ....# ##... #.... #.#.# #.#.# #...# ####.", ".#. ....# #.#.. #.... #...# #..## #...# #....", ".#. #...# #..#. #.... #...# #...# #...# #....", "### .###. #...# ##### #...# #...# .###. #....")
draw("Q R S T U V W X",
 ".###. ####. .#### ##### #...# #...# #...# #...#", "#...# #...# #.... ..#.. #...# #...# #...# #...#", "#...# #...# #.... ..#.. #...# #...# #...# .#.#.",
 "#...# ####. .###. ..#.. #...# #...# #.#.# ..#..", "#.#.# #.#.. ....# ..#.. #...# #...# #.#.# .#.#.", "#..#. #..#. ....# ..#.. #...# .#.#. ##.## #...#", ".##.# #...# ####. ..#.. .###. ..#.. #...# #...#")
draw("Y Z 0 1 2 3 4 5",
 "#...# ##### .###. .#. .###. ####. #..#. #####", "#...# ....# #...# ##. #...# ....# #..#. #....", ".#.#. ...#. #..## .#. ....# ....# #..#. ####.",
 "..#.. ..#.. #.#.# .#. ..##. .###. ##### ....#", "..#.. .#... ##..# .#. .#... ....# ...#. ....#", "..#.. #.... #...# .#. #.... ....# ...#. #...#", "..#.. ##### .###. ### ##### ####. ...#. .###.")
draw("6 7 8 9 ? ! ¿ ¡",
 ".###. ##### .###. .###. .###. # ..#.. #", "#.... ....# #...# #...# #...# # ..... .", "#.... ....# #...# #...# ....# # ..#.. #",
 "####. ...#. .###. .#### ..##. # .##.. #", "#...# ..#.. #...# ....# ..#.. # #.... #", "#...# ..#.. #...# ....# ..... . #...# #", ".###. ..#.. .###. .###. ..#.. # .###. #")
draw(". , : ; ' ’ - – / %",
 ". .. . .. # # ... .... ....# ##..#", ". .. . .. # # ... .... ....# ##..#", ". .. # .# . . ... .... ...#. ...#.",
 ". .. . .. . . ### #### ..#.. ..#..", ". .. . .. . . ... .... .#... .#...", ". .# # .# . . ... .... #.... #..##", "# #. . #. . . ... .... #.... #..##")
draw("( ) + & · → ← \" …",
 ".# #. ..... .##.. . ..... ..... #.# .....", "#. .# ..#.. #..#. . ..#.. ..#.. #.# .....", "#. .# ..#.. #..#. . ...#. .#... ... .....",
 "#. .# ##### .##.. # ##### ##### ... .....", "#. .# ..#.. #.#.# . ...#. .#... ... .....", "#. .# ..#.. #..#. . ..#.. ..#.. ... .....", ".# #. ..... .##.# . ..... ..... ... #.#.#")
MARKS = {"´": ["  #", " # "], "`": ["#  ", " # "], "^": [" # ", "# #"], "~": [" # #", "# # "], "¨": ["# #", "   "]}
ACCENTS = {"Á": "A´", "À": "A`", "Â": "A^", "É": "E´", "È": "E`", "Ê": "E^", "Ë": "E¨", "Í": "I´", "Î": "I^", "Ï": "I¨", "Ñ": "N~", "Ó": "O´", "Ô": "O^", "Ú": "U´", "Ù": "U`", "Û": "U^", "Ü": "U¨"}
P, EM = 125, 1000
def glyph(rows, mark=None, tail=False):
    pen = TTGlyphPen(None)
    def row(line, y, dx=0):
        x = 0
        while x < len(line):
            if line[x] != "#": x += 1; continue
            e = x
            while e < len(line) and line[e] == "#": e += 1
            a, b, lo, hi = (x + dx) * P, (e + dx) * P, y * P, (y + 1) * P
            pen.moveTo((a, lo)); pen.lineTo((a, hi)); pen.lineTo((b, hi)); pen.lineTo((b, lo)); pen.closePath(); x = e
    for i, r in enumerate(rows): row(r, 6 - i)
    if mark:
        dx = (len(rows[0]) - len(mark[0])) // 2
        for i, r in enumerate(mark): row(r, 9 - i, dx)
    if tail: row("  # ", -1); row(" #  ", -2)
    return pen.glyph(), (max(len(r) for r in rows) + 1) * P
glyphs, widths, cmap = {".notdef": glyph(["#####", "#   #", "#   #", "#   #", "#   #", "#   #", "#####"])}, {}, {}
glyphs["space"] = (TTGlyphPen(None).glyph(), 4 * P); cmap[32] = cmap[0xA0] = "space"
def put(c, g):
    n = "u%04X" % ord(c); glyphs[n] = g; cmap[ord(c)] = n
    if c.lower() != c and len(c.lower()) == 1: cmap[ord(c.lower())] = n
for c, r in G.items(): put(c, glyph(r))
for c, (b, m) in ACCENTS.items(): put(c, glyph(G[b], MARKS[m]))
put("Ç", glyph(G["C"], tail=True))
fb = FontBuilder(EM, isTTF=True)
fb.setupGlyphOrder(list(glyphs)); fb.setupCharacterMap(cmap); fb.setupGlyf({n: g for n, (g, _) in glyphs.items()})
fb.setupHorizontalMetrics({n: (w, 0) for n, (_, w) in glyphs.items()}); fb.setupHorizontalHeader(ascent=1125, descent=-250)
fb.setupNameTable({"familyName": "Sovereign Pixel", "styleName": "Regular"}); fb.setupOS2(sTypoAscender=1125, sTypoDescender=-250, usWinAscent=1250, usWinDescent=250); fb.setupPost()
fb.font.flavor = "woff"; out = os.path.join(os.path.dirname(__file__), "..", "extension", "fonts", "sovereign-pixel.woff"); fb.save(out)
print(len(cmap), "characters,", os.path.getsize(out), "bytes")
