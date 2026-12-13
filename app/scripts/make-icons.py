"""Draws the Crash2Care icons from the same shapes as src/app/icon.svg.

Run from app/ after changing the design:  python scripts/make-icons.py   (needs Pillow)

Writes:
  src/app/favicon.ico          16, 24, 32, 48 and 64 px, for browser tabs and bookmarks
  src/app/apple-icon.png       180 px, full square (iOS rounds the corners itself)
  public/icon-192.png          for "Add to home screen" on Android
  public/icon-512.png
  public/icon-maskable-512.png full square, cross kept inside the safe zone for round masks
"""

from pathlib import Path

from PIL import Image, ImageDraw

NAVY = (10, 16, 32, 255)  # #0A1020, the app's background
AMBER = (255, 176, 32, 255)  # #FFB020, the app's accent
APP = Path(__file__).resolve().parents[1]
BIG = 1024  # drawn large once, then scaled down, so every size is smooth

# the shapes of icon.svg, in its 64 x 64 units
CROSS = [(23, 8, 18, 48), (8, 23, 48, 18)]  # x, y, width, height; corner radius 4
PULSE = [(8, 32), (20, 32), (24, 26), (30, 38), (35, 29), (38, 32), (56, 32)]


def draw(rounded: bool = True, content: float = 1.0) -> Image.Image:
    """The icon at 1024 px. rounded=False fills the whole square, for systems that cut their
    own shape; content shrinks the cross toward the middle (0.8 keeps it in a mask's safe zone)."""
    img = Image.new("RGBA", (BIG, BIG), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    unit = BIG / 64
    if rounded:
        d.rounded_rectangle((0, 0, BIG - 1, BIG - 1), radius=14 * unit, fill=NAVY)
    else:
        d.rectangle((0, 0, BIG, BIG), fill=NAVY)

    k = unit * content
    off = (BIG - 64 * k) / 2

    def at(x: float, y: float) -> tuple[float, float]:
        return off + x * k, off + y * k

    for x, y, w, h in CROSS:
        d.rounded_rectangle((*at(x, y), *at(x + w, y + h)), radius=4 * k, fill=AMBER)

    width = 3.5 * k
    d.line([at(x, y) for x, y in PULSE], fill=NAVY, width=round(width), joint="curve")
    for x, y in (PULSE[0], PULSE[-1]):  # round line ends, as in the SVG
        cx, cy = at(x, y)
        d.ellipse((cx - width / 2, cy - width / 2, cx + width / 2, cy + width / 2), fill=NAVY)
    return img


def png(img: Image.Image, size: int, path: Path, opaque: bool = False) -> None:
    out = img.resize((size, size), Image.Resampling.LANCZOS)
    (out.convert("RGB") if opaque else out).save(path, optimize=True)
    print(f"{path.relative_to(APP)}  {size} px")


def main() -> None:
    icon = draw()
    full = draw(rounded=False)
    ico = APP / "src" / "app" / "favicon.ico"
    icon.save(ico, format="ICO", sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64)])
    print(f"{ico.relative_to(APP)}  16, 24, 32, 48, 64 px")
    png(full, 180, APP / "src" / "app" / "apple-icon.png", opaque=True)
    png(icon, 192, APP / "public" / "icon-192.png")
    png(icon, 512, APP / "public" / "icon-512.png")
    png(draw(rounded=False, content=0.8), 512, APP / "public" / "icon-maskable-512.png", opaque=True)


if __name__ == "__main__":
    main()
