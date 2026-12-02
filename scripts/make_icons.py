"""Home Screen icons for the SEEN site, drawn by code from the faculty mark.

The mark is redrawn (green frame + orange "SEEN") because src/assets/seen-logo.png is only
262x99 px and would blur at 512 px. Geometry and colours are measured from that file:
  green frame  x 2-36, y 2-52 (stroke 5)   colour #39B54A
  "SEEN"       x 43-158, y 17-53           colour #F37226
Letters are Arial Bold, stretched to the measured box.

Run:  python3 scripts/make_icons.py      (writes public/icons/*.png)
"""
from __future__ import annotations

import logging
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

CONFIG = {
    'out_dir': Path(__file__).resolve().parent.parent / 'public' / 'icons',
    'font': Path('/System/Library/Fonts/Supplemental/Arial Bold.ttf'),
    'green': (0x39, 0xB5, 0x4A),
    'orange': (0xF3, 0x72, 0x26),
    'background': (255, 255, 255),
    'supersample': 4,
    # name: (size px, mark width as share of the icon)
    'icons': {
        'apple-touch-icon.png': (180, 0.80),
        'icon-192.png': (192, 0.80),
        'icon-512.png': (512, 0.80),
        # Android masks to a circle of 80 % diameter; 0.64 keeps the mark's corners inside it.
        'icon-maskable-512.png': (512, 0.64),
    },
}

# Measured from src/assets/seen-logo.png (logo pixels).
FRAME = (2, 2, 36, 52)
STROKE = 5
TEXT = (43, 17, 158, 53)
MARK = (FRAME[0], FRAME[1], TEXT[2], max(FRAME[3], TEXT[3]))

log = logging.getLogger('make_icons')


def text_image(height: int, width: int) -> Image.Image:
    """'SEEN' in orange, cropped to its ink and stretched to width x height."""
    font = ImageFont.truetype(str(CONFIG['font']), height * 2)
    probe = Image.new('L', (height * 8, height * 3), 0)
    ImageDraw.Draw(probe).text((height // 2, height // 2), 'SEEN', font=font, fill=255)
    box = probe.getbbox()
    if box is None:
        raise RuntimeError('font rendered no ink')
    mask = probe.crop(box).resize((width, height), Image.LANCZOS)
    layer = Image.new('RGBA', (width, height), CONFIG['orange'] + (0,))
    layer.putalpha(mask)
    return layer


def draw_icon(size: int, share: float) -> Image.Image:
    ss = CONFIG['supersample']
    big = size * ss
    canvas = Image.new('RGBA', (big, big), CONFIG['background'] + (255,))
    mark_w = MARK[2] - MARK[0] + 1
    mark_h = MARK[3] - MARK[1] + 1
    scale = big * share / mark_w
    ox = (big - mark_w * scale) / 2 - MARK[0] * scale
    oy = (big - mark_h * scale) / 2 - MARK[1] * scale

    def p(x: float, y: float) -> tuple[int, int]:
        return round(ox + x * scale), round(oy + y * scale)

    d = ImageDraw.Draw(canvas)
    x0, y0 = p(FRAME[0], FRAME[1])
    x1, y1 = p(FRAME[2] + 1, FRAME[3] + 1)
    d.rectangle((x0, y0, x1 - 1, y1 - 1), outline=CONFIG['green'], width=round(STROKE * scale))

    tx0, ty0 = p(TEXT[0], TEXT[1])
    tx1, ty1 = p(TEXT[2] + 1, TEXT[3] + 1)
    canvas.alpha_composite(text_image(ty1 - ty0, tx1 - tx0), (tx0, ty0))
    return canvas.resize((size, size), Image.LANCZOS).convert('RGB')


def main() -> None:
    logging.basicConfig(level=logging.INFO, format='%(message)s')
    if not CONFIG['font'].exists():
        raise FileNotFoundError(f"font not found: {CONFIG['font']}")
    out: Path = CONFIG['out_dir']
    out.mkdir(parents=True, exist_ok=True)
    for name, (size, share) in CONFIG['icons'].items():
        draw_icon(size, share).save(out / name, optimize=True)
        log.info('wrote %s (%d px)', out / name, size)


if __name__ == '__main__':
    main()
