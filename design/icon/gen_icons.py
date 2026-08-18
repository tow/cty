#!/usr/bin/env python3
"""CTY icon — round three: the letters ARE the mark.

i: inline serif CTY, tight-set, cream on deep red
j: two-tone geometric CTY, the Y in gold
k: constructed mark — geometric C + a merged TY glyph (T bar capping the Y)
l: stair-step CTY descending across the tile
"""

CANVAS = 1024
CX = CY = CANVAS / 2
SQ = 824
R = 185
SQUIRCLE = (
    f'<rect x="{(CANVAS-SQ)/2}" y="{(CANVAS-SQ)/2}" width="{SQ}" height="{SQ}" '
    f'rx="{R}" ry="{R}"'
)
SHADOW = (
    '<filter id="drop" x="-20%" y="-20%" width="140%" height="140%">'
    '<feDropShadow dx="0" dy="12" stdDeviation="18" flood-color="#000" flood-opacity="0.35"/>'
    '</filter>'
)

SERIF = "Hoefler Text, Baskerville, Times New Roman, serif"
GEO = "Futura, Avenir Next, Helvetica Neue, sans-serif"


def svg(body):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{CANVAS}" height="{CANVAS}" '
        f'viewBox="0 0 {CANVAS} {CANVAS}">{body}</svg>'
    )


# ---------------------------------------------------- i: inline serif
i_body = f"""
<defs>
  <linearGradient id="bgi" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#8a2323"/><stop offset="1" stop-color="#571212"/>
  </linearGradient>
  <linearGradient id="cream" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f7f0dd"/><stop offset="1" stop-color="#e2d5b4"/>
  </linearGradient>
  {SHADOW}
</defs>
{SQUIRCLE} fill="url(#bgi)" filter="url(#drop)"/>
<text x="{CX}" y="628" font-family="{SERIF}" font-size="332" letter-spacing="-6"
      text-anchor="middle" fill="url(#cream)">CTY</text>
<rect x="330" y="692" width="364" height="12" rx="6" fill="#d9b45a"/>
"""

# ---------------------------------------------------- j: two-tone geometric
j_body = f"""
<defs>
  <linearGradient id="bgj" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#1f3c5f"/><stop offset="1" stop-color="#101f33"/>
  </linearGradient>
  {SHADOW}
</defs>
{SQUIRCLE} fill="url(#bgj)" filter="url(#drop)"/>
<text x="{CX + 4}" y="640" font-family="{GEO}" font-weight="700" font-size="360" letter-spacing="-14"
      text-anchor="middle" fill="#f2ecdd">CT<tspan fill="#d9a83c">Y</tspan></text>
"""

# ---------------------------------------------------- k: constructed C + TY glyph
# Mono-weight geometric mark: a C drawn as an arc, and a single glyph that is
# a Y whose arms are capped by the T's crossbar.
STROKE = 74
k_mark = f"""
<g fill="none" stroke="#f2ecdd" stroke-width="{STROKE}" stroke-linecap="round">
  <!-- C: open arc -->
  <path d="M 447 330 A 186 186 0 1 0 447 694"/>
</g>
<g stroke-linejoin="round">
  <!-- TY glyph: crossbar + arms meeting at a stem -->
  <rect x="500" y="293" width="360" height="{STROKE}" rx="{STROKE//2}" fill="#d9a83c"/>
  <path d="M 537 {293 + STROKE} L 645 528 L 645 694 L 715 694 L 715 528 L 823 {293 + STROKE}
           L 741 {293 + STROKE} L 680 462 L 619 {293 + STROKE} Z" fill="#f2ecdd"/>
</g>
"""
k_body = f"""
<defs>
  <linearGradient id="bgk" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#0f4c4a"/><stop offset="1" stop-color="#072d2c"/>
  </linearGradient>
  {SHADOW}
</defs>
{SQUIRCLE} fill="url(#bgk)" filter="url(#drop)"/>
<g transform="translate(-25,10)">{k_mark}</g>
"""

# ---------------------------------------------------- l: stair-step
l_body = f"""
<defs>
  <linearGradient id="bgl" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="#3b3266"/><stop offset="1" stop-color="#201a3d"/>
  </linearGradient>
  {SHADOW}
</defs>
{SQUIRCLE} fill="url(#bgl)" filter="url(#drop)"/>
<g font-family="{SERIF}" text-anchor="middle">
  <text x="360" y="475" font-size="300" fill="#f2ecdd">C</text>
  <text x="533" y="622" font-size="300" fill="#d9a83c">T</text>
  <text x="700" y="772" font-size="300" fill="#f2ecdd">Y</text>
</g>
"""

for name, body in (
    ("i-serif", i_body),
    ("j-geo", j_body),
    ("k-mark", k_body),
    ("l-stair", l_body),
):
    with open(f"{name}.svg", "w") as f:
        f.write(svg(body))
    print(f"wrote {name}.svg")
