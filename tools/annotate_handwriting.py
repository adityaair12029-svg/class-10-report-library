"""Render a teacher-style review from a public, redacted answer-sheet PDF.

Requires Pillow and Poppler's pdftoppm. The review JSON supplies coordinates in
the configured page size, question notes, and the marks to draw.
"""
import argparse
import json
import math
import subprocess
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

parser = argparse.ArgumentParser()
parser.add_argument("--source", required=True, type=Path)
parser.add_argument("--config", required=True, type=Path)
parser.add_argument("--output", required=True, type=Path)
parser.add_argument("--font-dir", type=Path, default=Path("C:/Windows/Fonts"))
args = parser.parse_args()
config = json.loads(args.config.read_text(encoding="utf-8"))
width, height = config["pageSize"]
red = (192, 40, 45)

def font(name, fallback, size):
    for path in (args.font_dir / name, Path(fallback)):
        try:
            return ImageFont.truetype(str(path), size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)

pen = font("segoepr.ttf", "DejaVuSans.ttf", 24)
pen_bold = font("segoeprb.ttf", "DejaVuSans-Bold.ttf", 28)
sans = font("segoeui.ttf", "DejaVuSans.ttf", 22)
bold = font("segoeuib.ttf", "DejaVuSans-Bold.ttf", 31)
tiny = font("segoeui.ttf", "DejaVuSans.ttf", 18)

def oval(draw, box):
    x1, y1, x2, y2 = box
    cx, cy, rx, ry = (x1+x2)/2, (y1+y2)/2, (x2-x1)/2, (y2-y1)/2
    points = []
    for i in range(81):
        a = 2 * math.pi * i / 80
        wobble = 1 + .012 * math.sin(3*a + .7)
        points.append((cx + rx*math.cos(a)*wobble, cy + ry*math.sin(a)*wobble))
    draw.line(points, fill=red, width=4, joint="curve")

def lines(draw, text, face, max_width):
    line = ""
    for word in text.split():
        candidate = (line + " " + word).strip()
        if line and draw.textlength(candidate, font=face) > max_width:
            yield line
            line = word
        else:
            line = candidate
    if line:
        yield line

pages = []
with tempfile.TemporaryDirectory() as tmp:
    prefix = Path(tmp) / "page"
    subprocess.run(["pdftoppm", "-scale-to", str(height), "-png", str(args.source), str(prefix)], check=True)
    images = sorted(Path(tmp).glob("page-*.png"), key=lambda p: int(p.stem.split("-")[-1]))
    if len(images) != len(config["pages"]):
        raise ValueError("Source page count does not match review configuration")
    for n, (path, page) in enumerate(zip(images, config["pages"]), 1):
        with Image.open(path) as original:
            scan = original.convert("RGB").resize((width, height), Image.Resampling.LANCZOS)
        draw = ImageDraw.Draw(scan)
        for box in page.get("circles", []):
            oval(draw, box)
        for x, y in page.get("ticks", []):
            draw.line([(x,y),(x+10,y+12),(x+32,y-15)], fill=red, width=5, joint="curve")
        for x, y in page.get("crosses", []):
            draw.line([(x-9,y-9),(x+9,y+9)], fill=red, width=4)
            draw.line([(x-9,y+9),(x+9,y-9)], fill=red, width=4)
        for x1,y1,x2,y2 in page.get("underlines", []):
            draw.line([(x1,y1),((x1+x2)/2,y2+2),(x2,y2)], fill=red, width=3)
        for x,y in page.get("grace", []):
            draw.text((x,y), "G", font=pen_bold, fill=red)
        for x,y,text in page.get("labels", []):
            draw.text((x,y), text, font=tiny, fill=red)
        for x,y,x2,y2 in page.get("blanks", []):
            draw.line([(x+12,y),(x,y),(x,y2),(x+12,y2)], fill=red, width=3)
        margin = 470
        canvas = Image.new("RGB", (width+margin+48, height+142), "#fffefa")
        canvas.paste(scan, (24,90))
        d = ImageDraw.Draw(canvas)
        d.text((26,15), config["title"], font=bold, fill="#263342")
        d.text((width-130,22), f'{config["score"]}  |  Page {n}/{len(images)}', font=sans, fill="#465563")
        d.line([(25,74),(width+margin+15,74)], fill="#c7cdd0", width=2)
        d.line([(width+43,90),(width+43,height+90)], fill="#e6b1b1", width=2)
        x = width+62
        d.text((x,100), "Review notes", font=pen_bold, fill=red)
        y = 157
        for item in page["notes"]:
            d.text((x,y), item["q"], font=pen_bold, fill=red)
            y += 38
            d.text((x,y), item["score"], font=pen, fill=red)
            y += 35
            for line in lines(d, item["note"], pen, margin-30):
                d.text((x,y), line, font=pen, fill=red)
                y += 32
            y += 13
            d.line([(x,y),(width+margin+13,y)], fill="#e6b1b1", width=2)
            y += 18
        if y > height+84:
            raise ValueError(f"Notes overflow on page {n}: {y}")
        d.text((26,height+104), "AI-assisted teacher-style review | Ticks: accepted | Circles: review | G: grace", font=tiny, fill="#465563")
        pages.append(canvas)
args.output.parent.mkdir(parents=True, exist_ok=True)
pages[0].save(args.output, "PDF", save_all=True, append_images=pages[1:], resolution=150,
              quality=91, title=config["title"]+" - Annotated Review", author="AI-assisted review")
for page in pages:
    page.close()
print(f"Created {args.output} with {len(pages)} pages")
