"""Generate crisp Monolith Audio Android launcher icons matching public/icon.svg."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RES_DIR = ROOT / "android" / "app" / "src" / "main" / "res"

DENSITIES = {
    "mdpi": (48, 108),
    "hdpi": (72, 162),
    "xhdpi": (96, 216),
    "xxhdpi": (144, 324),
    "xxxhdpi": (192, 432),
}

BARS = [
    (24, 68, 12, 32, (228, 228, 231, 255)),
    (42, 44, 12, 56, (255, 255, 255, 255)),
    (60, 28, 12, 72, (255, 255, 255, 255)),
    (78, 52, 12, 48, (212, 212, 216, 255)),
    (96, 64, 12, 36, (161, 161, 170, 255)),
]


def draw_bars(draw: ImageDraw.ImageDraw, size: int, padding_ratio: float) -> None:
    inner = size * (1.0 - padding_ratio * 2.0)
    offset = size * padding_ratio
    scale = inner / 128.0
    for x, y, w, h, color in BARS:
        x0 = offset + x * scale
        y0 = offset + y * scale
        x1 = x0 + w * scale
        y1 = y0 + h * scale
        r = max(1.0, 2.0 * scale)
        draw.rounded_rectangle([x0, y0, x1, y1], radius=r, fill=color)


def make_square_icon(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    r = max(4, round(size * 28.0 / 128.0))
    stroke = max(1, round(size * 2.0 / 128.0))
    draw.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=(9, 9, 11, 255))
    draw.rounded_rectangle(
        [stroke, stroke, size - 1 - stroke, size - 1 - stroke],
        radius=max(3, r - stroke),
        outline=(255, 255, 255, 42),
        width=stroke,
    )
    draw_bars(draw, size, 0.0)
    return img


def make_round_icon(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    stroke = max(1, round(size * 2.0 / 128.0))
    draw.ellipse([0, 0, size - 1, size - 1], fill=(9, 9, 11, 255))
    draw.ellipse(
        [stroke, stroke, size - 1 - stroke, size - 1 - stroke],
        outline=(255, 255, 255, 42),
        width=stroke,
    )
    draw_bars(draw, size, 0.06)
    return img


def make_foreground_icon(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw_bars(draw, size, 0.18)
    return img


def make_splash(width: int, height: int) -> Image.Image:
    img = Image.new("RGBA", (width, height), (9, 9, 11, 255))
    badge_size = max(96, int(min(width, height) * 0.24))
    badge = make_square_icon(badge_size)
    x = (width - badge_size) // 2
    y = (height - badge_size) // 2
    img.paste(badge, (x, y), badge)
    return img


def main() -> None:
    values_dir = RES_DIR / "values"
    values_dir.mkdir(parents=True, exist_ok=True)
    bg_xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        '    <color name="ic_launcher_background">#09090B</color>\n'
        "</resources>\n"
    )
    (values_dir / "ic_launcher_background.xml").write_text(bg_xml, encoding="utf-8")

    for density, (icon_px, fg_px) in DENSITIES.items():
        mdir = RES_DIR / f"mipmap-{density}"
        mdir.mkdir(parents=True, exist_ok=True)
        make_square_icon(icon_px).save(mdir / "ic_launcher.png")
        make_round_icon(icon_px).save(mdir / "ic_launcher_round.png")
        make_foreground_icon(fg_px).save(mdir / "ic_launcher_foreground.png")

    splash_count = 0
    for splash_path in RES_DIR.glob("drawable*/splash.png"):
        try:
            with Image.open(splash_path) as orig:
                w, h = orig.size
            make_splash(w, h).save(splash_path)
            splash_count += 1
        except Exception:
            pass
    print(f"Generated Monolith Audio Android icons & {splash_count} obsidian splash screens.")


if __name__ == "__main__":
    main()
