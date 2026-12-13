"""Pull booth positions out of a fair's floor plan PDF.

Most fairs publish the floor plan as a vector PDF: every booth is a filled
rectangle with its booth code printed inside, and there is usually an A to Z
index ("Gallery Name  B12"). This script reads both and writes booths.json.

    pip install pymupdf
    python tools/extract_floorplan.py floorplan.pdf --page 2 --out work/booths.json

Options you may need for a new fair:
  --code-regex   what a booth code looks like (default: letters then digits, e.g. A12, N3, Z10)
  --map-bottom   y coordinate (PDF points) where the map ends and the index begins
  --landmark     text on the map worth showing (repeatable), e.g. --landmark "Plaza A" --landmark "East A"

If the PDF is a scanned image (no selectable text), this script finds nothing.
Use the Claude route in CLAUDE.md instead: Claude reads the image and estimates positions.
"""
import argparse, json, re, sys

import fitz  # pymupdf


def hexcolor(rgb):
    return "#" + "".join(f"{round(c * 255):02x}" for c in rgb[:3])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf")
    ap.add_argument("--page", type=int, default=1, help="1-based page number of the floor plan")
    ap.add_argument("--code-regex", default=r"[A-Z]{1,2}\d{1,3}")
    ap.add_argument("--map-bottom", type=float, default=None, help="ignore booth labels below this y (the index)")
    ap.add_argument("--max-booth-width", type=float, default=200, help="ignore filled shapes wider than this (halls, plazas)")
    ap.add_argument("--landmark", action="append", default=[])
    ap.add_argument("--ignore-color", action="append", default=["#ffffff"], help="fill colors that are never booths (labels, background)")
    ap.add_argument("--out", default="booths.json")
    a = ap.parse_args()

    doc = fitz.open(a.pdf)
    page = doc[a.page - 1]
    code_re = re.compile(rf"^{a.code_regex}$")
    bottom = a.map_bottom or page.rect.height

    # 1. Filled shapes: candidate booth outlines
    shapes = []
    for d in page.get_drawings():
        r, fill = d["rect"], d.get("fill")
        if fill and hexcolor(fill) not in a.ignore_color and 8 < r.width < a.max_booth_width and r.height > 8 and r.y1 <= bottom + 5:
            shapes.append((r, hexcolor(fill)))

    # 2. Booth code labels on the map, matched to the smallest shape that contains them
    booths, unmatched = {}, []
    for x0, y0, x1, y1, word, *_ in page.get_text("words"):
        if y0 > bottom or not code_re.match(word):
            continue
        p = fitz.Point(x0 + 1, y0 + 1)
        inside = [(r, c) for r, c in shapes if r.contains(p)]
        if inside:
            r, c = min(inside, key=lambda t: t[0].width * t[0].height)
            rect, color, exact = [r.x0, r.y0, r.width, r.height], c, True
        else:  # odd shapes (rotated, polygons): a small box at the label
            rect, color, exact = [x0 - 2, y0 - 2, 22, 18], None, False
            unmatched.append(word)
        booths.setdefault(word, {"booth": word, "rect": [round(v, 1) for v in rect], "color": color, "exact": exact, "names": []})

    # 3. The index: lines that end in a booth code ("303 Gallery D24")
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            text = "".join(s["text"] for s in line["spans"]).strip()
            m = re.match(rf"^(.+?)\s+({a.code_regex})$", text)
            if m and line["bbox"][1] > bottom - 5:
                code = m.group(2)
                booths.setdefault(code, {"booth": code, "rect": None, "color": None, "exact": False, "names": []})
                if m.group(1).strip() not in booths[code]["names"]:
                    booths[code]["names"].append(m.group(1).strip())

    # 4. Landmarks
    landmarks = []
    for label in a.landmark:
        hits = page.search_for(label)
        hits = [h for h in hits if h.y0 < bottom]
        if hits:
            h = hits[0]
            landmarks.append({"label": label, "x": round(h.x0, 1), "y": round(h.y0, 1)})

    out = {
        "source": a.pdf.split("/")[-1], "page": a.page,
        "width": round(page.rect.width, 1), "height": round(bottom, 1),
        "booths": sorted(booths.values(), key=lambda b: b["booth"]),
        "landmarks": landmarks,
    }
    with open(a.out, "w") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)

    no_pos = [b["booth"] for b in out["booths"] if not b["rect"]]
    no_name = [b["booth"] for b in out["booths"] if not b["names"]]
    print(f"{len(out['booths'])} booths -> {a.out}")
    print(f"  placed from label only (check on the map): {unmatched or 'none'}")
    print(f"  in the index but not found on the map: {no_pos or 'none'}")
    print(f"  on the map but missing from the index: {no_name or 'none'}")


if __name__ == "__main__":
    sys.exit(main())
