"""Generate the application icon (PNG + multi-size ICO) without external deps.

Design: two interlocking rings on a dark rounded square -- one blue (Codex),
one mint (DSH), joined where they cross. Drawn with 4x supersampling so the
16px taskbar size stays crisp.
"""

import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SS = 4  # supersampling factor

BG = (16, 20, 34)          # #101422 dark blue-black
BG_EDGE = (29, 33, 48)     # #1d2130
BLUE = (91, 124, 250)      # #5b7cfa
BLUE_LIGHT = (126, 162, 255)
MINT = (110, 231, 183)     # #6ee7b7
MINT_LIGHT = (168, 245, 214)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def rounded_rect(x, y, radius=0.23):
    """Signed field for a rounded unit square; <=0 means inside."""
    cx = min(max(x, radius), 1 - radius)
    cy = min(max(y, radius), 1 - radius)
    return math.hypot(x - cx, y - cy) - radius


def ring_field(x, y, cx, cy, outer, inner):
    d = math.hypot(x - cx, y - cy)
    return max(inner - d, d - outer)


def render(size):
    """Return size x size rows of RGBA tuples."""
    rows = []
    n = size * SS
    inv = 1.0 / n
    for py in range(size):
        row = []
        for px in range(size):
            acc = [0, 0, 0, 0]
            for sy in range(SS):
                y = (py * SS + sy + 0.5) * inv
                for sx in range(SS):
                    x = (px * SS + sx + 0.5) * inv
                    colour = sample(x, y, size <= 32)
                    for i in range(4):
                        acc[i] += colour[i]
            row.append(tuple(v // (SS * SS) for v in acc))
        rows.append(row)
    return rows


def sample(x, y, small=False):
    bg_field = rounded_rect(x, y, 0.20 if small else 0.23)
    if bg_field > 0:
        return (0, 0, 0, 0)

    # Background gets a subtle vertical lift so it is not a flat square.
    shade = 0.25 + 0.55 * y
    colour = lerp(BG, BG_EDGE, shade)

    # Small sizes get thicker rings and flat colours: a 1px gradient turns
    # to mush at taskbar scale, while a bold outline stays legible.
    if small:
        left_cx, right_cx, outer, inner = 0.34, 0.66, 0.275, 0.135
        blue, mint = BLUE, MINT
    else:
        left_cx, right_cx, outer, inner = 0.365, 0.635, 0.245, 0.168
        blue = lerp(BLUE, BLUE_LIGHT, max(0.0, (0.62 - y) * 0.9))
        mint = lerp(MINT, MINT_LIGHT, max(0.0, (0.62 - y) * 0.9))

    cy = 0.51
    left = ring_field(x, y, left_cx, cy, outer, inner)
    right = ring_field(x, y, right_cx, cy, outer, inner)

    # Interlock: on the left half the blue ring is in front; on the right
    # half the mint ring is in front. The overlap reads as a chain link.
    if x < 0.5:
        if right <= 0:
            colour = mint
        if left <= 0:
            colour = blue
    else:
        if left <= 0:
            colour = blue
        if right <= 0:
            colour = mint

    # Soft edge on the background, drawn last over the pixel boundary.
    if bg_field > -0.006:
        alpha = max(0.0, min(1.0, -bg_field / 0.006))
        colour = lerp(colour, (0, 0, 0), 1 - alpha)
        return (*colour, round(255 * alpha))
    return (*colour, 255)


def write_png(path, rows):
    size = len(rows)
    raw = b''.join(b'\x00' + bytes(v for px in row for v in px) for row in rows)

    def chunk(tag, data):
        return (struct.pack('>I', len(data)) + tag + data
                + struct.pack('>I', zlib.crc32(tag + data) & 0xFFFFFFFF))

    png = (b'\x89PNG\r\n\x1a\n'
           + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
           + chunk(b'IDAT', zlib.compress(raw, 9))
           + chunk(b'IEND', b''))
    with open(path, 'wb') as f:
        f.write(png)


def write_ico(path, images):
    """images: list of (size, rows). Stores classic BMP DIBs for compatibility."""
    out = bytearray(struct.pack('<HHH', 0, 1, len(images)))
    payloads = []
    for size, rows in images:
        dib = bytearray()
        dib += struct.pack('<IiiHHIIiiII', 40, size, size * 2, 1, 32, 0,
                           size * size * 4 + size * size // 8, 0, 0, 0, 0)
        for row in reversed(rows):  # BMP stores bottom-up
            for r, g, b, a in row:
                dib += bytes((b, g, r, a))
        dib += bytes(size * size // 8)  # AND mask (alpha already in BGRA)
        payloads.append(bytes(dib))

    offset = 6 + 16 * len(images)
    for (size, _), payload in zip(images, payloads):
        out += struct.pack('<BBBBHHII', size % 256, size % 256, 0, 0, 1, 32,
                           len(payload), offset)
        offset += len(payload)
    for payload in payloads:
        out += payload
    with open(path, 'wb') as f:
        f.write(out)


def main():
    sizes = [16, 32, 48, 64, 128, 256]
    cache = {s: render(s) for s in sizes}

    png_path = os.path.join(ROOT, 'build', 'appicon.png')
    write_png(png_path, cache[256])

    ico_path = os.path.join(ROOT, 'build', 'windows', 'icon.ico')
    write_ico(ico_path, [(s, cache[s]) for s in sizes])

    # The legacy desktop button icon uses the same artwork.
    legacy = os.path.join(ROOT, 'scripts', 'switch-to-dsh.ico')
    write_ico(legacy, [(32, cache[32])])

    for path in (png_path, ico_path, legacy):
        print('wrote', path, os.path.getsize(path), 'bytes')


if __name__ == '__main__':
    main()
