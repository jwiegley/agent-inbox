#!/usr/bin/env python3
"""Makes the page's one bundled font, fonts/inbox-sans.woff2, from nixpkgs' IBM Plex Sans (the Agenda look's plan,
stage 1): the family's variable roman with its width fixed at 100 and its weight kept from 400 to 700, subset to
Latin, Latin Extended-A, punctuation and arrows, without hinting, as WOFF2. The file's own names say "Inbox Sans":
the licence (fonts/LICENSE.txt, the SIL Open Font License 1.1) reserves the name "Plex" for the fonts as IBM ships
them, and a subset is a modified version. The copyright and the licence's own lines stay in the file.

    make-fonts.py <source> <directory>          writes inbox-sans.woff2, LICENSE.txt and fonts.json there
    make-fonts.py <source> <directory> --check  writes nothing; fails unless the files there are what it would write

<source> is the unpacked source of nixpkgs' `ibm-plex.sans-variable`; scripts/make-fonts.sh finds it and runs this
under a Python that has fonttools and brotli, both nixpkgs' own. Nothing is downloaded from anywhere else. The
output is the same bytes at every run: no time is written into the font, and fonts.json holds no date.
"""
import hashlib
import io
import json
import os
import sys

import brotli
import fontTools
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROMAN = "fonts/complete/ttf/IBM Plex Sans Var-Roman.ttf"
LICENCE = "LICENSE.txt"
OUT = "inbox-sans.woff2"
FAMILY = "Inbox Sans"
WEIGHTS = (400, 700)
WIDTH = 100
# What is asked of the font: Basic Latin, Latin-1 and Latin Extended-A; the spacing accents; dashes, quotes, daggers,
# the bullet, the ellipsis, per mille, primes, the single guillemets and the fraction slash; the euro and the
# trademark sign; the arrows; and the minus, the division slash and four signs of comparison. A code point the font
# has no glyph for is left out, and what is left is the `unicode-range` that fonts.json records for the style sheet.
WANTED = ("U+0020-007E,U+00A0-017F,U+02C6,U+02DA,U+02DC,U+2010-2015,U+2018-201E,U+2020-2022,U+2026,U+2030,"
          "U+2032-2033,U+2039-203A,U+2044,U+20AC,U+2122,U+2190-21FF,U+2212,U+2215,U+2248,U+2260,U+2264-2265")
# The names the file keeps: the copyright, the family's four, the version, the licence and its address.
NAME_IDS = [0, 1, 2, 3, 4, 5, 6, 13, 14]


def ranges(points):
    """Code points as a CSS `unicode-range`: ascending, a run written `U+XXXX-YYYY`."""
    out, run = [], []
    for point in sorted(points) + [None]:
        if run and point is not None and point == run[-1] + 1:
            run.append(point)
            continue
        if run:
            out.append("U+%04X" % run[0] if len(run) == 1 else "U+%04X-%04X" % (run[0], run[-1]))
        run = [point]
    return ", ".join(out)


def build(source):
    """The font's bytes, and the code points it holds."""
    font = TTFont(os.path.join(source, ROMAN), recalcTimestamp=False)
    version = font["name"].getDebugName(5)
    font = instancer.instantiateVariableFont(font, {"wdth": WIDTH, "wght": WEIGHTS})
    # Saved and read again: the subsetter reads the variations of an instance from a file's own tables.
    held = io.BytesIO()
    font.save(held)
    held.seek(0)
    font = TTFont(held, recalcTimestamp=False)

    wanted = set(subset.parse_unicodes(WANTED)) & set(font.getBestCmap())
    options = subset.Options()
    options.hinting = False
    options.notdef_outline = True
    options.name_IDs = NAME_IDS
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=sorted(wanted))
    subsetter.subset(font)

    # The names: the family's own, and the PostScript name of each named weight, which the source spells
    # `IBMPlexSansVar-...`. Afterwards "Plex" stands only where the file says what it was made from.
    short = FAMILY.replace(" ", "")
    for record in font["name"].names:
        if record.nameID == 1 or record.nameID == 4:
            record.string = FAMILY
        elif record.nameID == 6:
            record.string = short
        elif record.nameID == 3:
            record.string = FAMILY + ": a subset of IBM Plex Sans Var, " + version
        elif record.nameID >= 256:
            record.string = record.toUnicode().replace("IBMPlexSansVar", short)
    reserved = [record.nameID for record in font["name"].names if record.nameID != 3 and "plex" in record.toUnicode().lower()]
    if reserved:
        sys.exit("the reserved name is still in the names " + str(reserved))
    held = io.BytesIO()
    font.flavor = "woff2"
    font.save(held)
    return held.getvalue(), sorted(font.getBestCmap()), version


def files(source):
    """What stands in the directory, by name: the font, the licence as IBM ships it, and the record of both."""
    font, points, version = build(source)
    with open(os.path.join(source, LICENCE), "rb") as licence:
        licence = licence.read()
    record = {
        "family": FAMILY,
        "source": {"package": "nixpkgs#ibm-plex.sans-variable", "file": ROMAN, "version": version,
                   "fonttools": fontTools.version, "brotli": brotli.__version__},
        "axes": {"wght": list(WEIGHTS), "wdth": WIDTH},
        "unicodeRange": ranges(points),
        "files": {name: {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
                  for name, data in ((OUT, font), (LICENCE, licence))},
    }
    return {OUT: font, LICENCE: licence, "fonts.json": (json.dumps(record, indent=2) + "\n").encode("ascii")}


def main(argv):
    if len(argv) not in (3, 4) or (len(argv) == 4 and argv[3] != "--check"):
        sys.exit(__doc__)
    source, directory, check = argv[1], argv[2], len(argv) == 4
    made = files(source)
    if check:
        differ = []
        for name, data in made.items():
            try:
                with open(os.path.join(directory, name), "rb") as there:
                    same = there.read() == data
            except OSError:
                same = False
            if not same:
                differ.append(name)
        if differ:
            sys.exit("not what this script makes: " + ", ".join(differ))
        print("the files of " + directory + " are what this script makes")
        return
    for name, data in made.items():
        with open(os.path.join(directory, name), "wb") as out:
            out.write(data)
        print("%s  %d bytes  %s" % (name, len(data), hashlib.sha256(data).hexdigest()))


if __name__ == "__main__":
    main(sys.argv)
