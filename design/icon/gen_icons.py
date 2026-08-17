#!/usr/bin/env python3
"""Generate app icon candidate SVGs for Cato the Younger.

Apple icon-grid conventions: 1024x1024 canvas, squircle artwork 824x824
centred (100px transparent margin), subtle drop shadow. Render the SVGs to
PNG with a browser (see render.sh), then feed the winner to `tauri icon`.
"""

import math

CANVAS = 1024
CX = CY = CANVAS / 2
SQ = 824  # squircle size
R = 185   # macOS squircle corner radius for 824px (~22.4%)

SQUIRCLE = (
    f'<rect x="{(CANVAS-SQ)/2}" y="{(CANVAS-SQ)/2}" width="{SQ}" height="{SQ}" '
    f'rx="{R}" ry="{R}"'
)

SHADOW = (
    '<filter id="drop" x="-20%" y="-20%" width="140%" height="140%">'
    '<feDropShadow dx="0" dy="12" stdDeviation="18" flood-color="#000" flood-opacity="0.35"/>'
    '</filter>'
)


def leaf_wreath(color_main, color_dark, radius=272, leaf_scale=1.5,
                t_start=14, t_end=148, step=12):
    """Two laurel branches, open at the top, tied at the bottom."""
    parts = []
    leaf = ("M0,-30 C11,-16 11,8 0,24 C-11,8 -11,-16 0,-30")
    for side in (-1, 1):
        # stem: arc along the wreath circle
        a0 = math.radians(90 + side * (t_start - 4))
        a1 = math.radians(90 + side * (t_end + 2))
        x0, y0 = CX + radius * math.cos(a0), CY + radius * math.sin(a0)
        x1, y1 = CX + radius * math.cos(a1), CY + radius * math.sin(a1)
        large = 0
        sweep = 1 if side == 1 else 0
        parts.append(
            f'<path d="M{x0:.1f},{y0:.1f} A{radius},{radius} 0 {large} {sweep} '
            f'{x1:.1f},{y1:.1f}" fill="none" stroke="{color_dark}" stroke-width="7"/>'
        )
        i = 0
        t = t_start
        while t <= t_end:
            a = 90 + side * t          # 90deg = bottom (y down)
            rad = math.radians(a)
            rr = radius + (16 if i % 2 == 0 else -16)
            x = CX + rr * math.cos(rad)
            y = CY + rr * math.sin(rad)
            # leaf points along direction of travel (towards the top)
            rot = a + side * 90 + side * (18 if i % 2 == 0 else -14)
            fill = color_main if i % 2 == 0 else color_dark
            parts.append(
                f'<path d="{leaf}" fill="{fill}" transform="translate({x:.1f},{y:.1f}) '
                f'rotate({rot + 180:.1f}) scale({leaf_scale})"/>'
            )
            i += 1
            t += step
    # tie at the bottom
    parts.append(
        f'<circle cx="{CX}" cy="{CY + radius}" r="13" fill="{color_dark}"/>'
    )
    return "".join(parts)


def svg(body):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{CANVAS}" height="{CANVAS}" '
        f'viewBox="0 0 {CANVAS} {CANVAS}">{body}</svg>'
    )


SERIF = "Hoefler Text, Baskerville, Times New Roman, serif"

# ---------------------------------------------------------------- A: wreath
a_body = f"""
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#8a2323"/>
    <stop offset="1" stop-color="#4c0f0f"/>
  </linearGradient>
  <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#f0d78a"/>
    <stop offset="1" stop-color="#c49a3c"/>
  </linearGradient>
  {SHADOW}
</defs>
{SQUIRCLE} fill="url(#bg)" filter="url(#drop)"/>
{SQUIRCLE} fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="3"/>
{leaf_wreath('#e8c96a', '#b8862f')}
<text x="{CX}" y="{CY + 104}" font-family="{SERIF}" font-size="290"
      text-anchor="middle" fill="url(#gold)" letter-spacing="6">CY</text>
"""

# ------------------------------------------------------------ B: inscription
veins = "".join(
    f'<path d="M{x},60 C{x+70},340 {x-90},620 {x+40},964" stroke="#b9b4ab" '
    f'stroke-opacity="{o}" stroke-width="{w}" fill="none"/>'
    for x, o, w in ((300, 0.5, 4), (620, 0.4, 6), (800, 0.35, 3), (170, 0.3, 2))
)
b_body = f"""
<defs>
  <linearGradient id="marble" x1="0" y1="0" x2="0.3" y2="1">
    <stop offset="0" stop-color="#f4f1ea"/>
    <stop offset="1" stop-color="#d8d3c8"/>
  </linearGradient>
  <clipPath id="sq">{SQUIRCLE}/></clipPath>
  {SHADOW}
</defs>
{SQUIRCLE} fill="url(#marble)" filter="url(#drop)"/>
<g clip-path="url(#sq)">{veins}</g>
{SQUIRCLE} fill="none" stroke="#a49e92" stroke-width="4"/>
<g font-family="{SERIF}" text-anchor="middle" fill="#8f2a22">
  <text x="{CX}" y="470" font-size="252" letter-spacing="10">CATO</text>
  <text x="{CX}" y="672" font-size="150" letter-spacing="26">CT·600</text>
</g>
<g stroke="#8f7a3f" stroke-width="7" fill="none">
  <path d="M{CX-130},762 C{CX-60},742 {CX+60},742 {CX+130},762"/>
</g>
{"".join(f'<path d="M0,-30 C11,-16 11,8 0,24 C-11,8 -11,-16 0,-30" fill="#8f7a3f" transform="translate({CX + dx},{748 + abs(dx)*0.12}) rotate({90 + dx*0.35}) scale(0.9)"/>' for dx in range(-120, 121, 30))}
"""

# ----------------------------------------------------------------- C: coin
c_body = f"""
<defs>
  <linearGradient id="bgc" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#1d3a5f"/>
    <stop offset="1" stop-color="#0d1d33"/>
  </linearGradient>
  <radialGradient id="coin" cx="0.38" cy="0.3" r="0.9">
    <stop offset="0" stop-color="#f4dd94"/>
    <stop offset="0.6" stop-color="#d9b45a"/>
    <stop offset="1" stop-color="#a87d2c"/>
  </radialGradient>
  {SHADOW}
</defs>
{SQUIRCLE} fill="url(#bgc)" filter="url(#drop)"/>
<circle cx="{CX}" cy="{CY}" r="332" fill="url(#coin)"/>
<circle cx="{CX}" cy="{CY}" r="332" fill="none" stroke="#7c5a1d" stroke-width="6"/>
{"".join(f'<circle cx="{CX + 308*math.cos(math.radians(t)):.1f}" cy="{CY + 308*math.sin(math.radians(t)):.1f}" r="9" fill="#8a6621"/>' for t in range(0, 360, 8))}
<circle cx="{CX}" cy="{CY}" r="272" fill="none" stroke="#8a6621" stroke-width="4"/>
{leaf_wreath('#a87d2c', '#7c5a1d', radius=215, leaf_scale=1.05, t_start=16, t_end=140, step=14)}
<text x="{CX}" y="{CY + 80}" font-family="{SERIF}" font-size="216"
      text-anchor="middle" fill="#7c5a1d" letter-spacing="4">CY</text>
"""

for name, body in (("a-wreath", a_body), ("b-inscription", b_body), ("c-coin", c_body)):
    with open(f"{name}.svg", "w") as f:
        f.write(svg(body))
    print(f"wrote {name}.svg")
