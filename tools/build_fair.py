"""Combine a fair's inputs into the one file the app reads.

    python tools/build_fair.py sources/<fair-id>

Reads from sources/<fair-id>/:
  config.json    fair name, dates, sectors (booth-code prefixes and colors), links
  booths.json    booth positions from tools/extract_floorplan.py
  galleries.tsv  one row per exhibitor: booth, name, city, country, region, type, url, artists, kabinett

Writes fairs/<fair-id>.json and adds the fair to fairs/index.json.
No third-party packages needed.
"""
import csv, json, math, os, re, sys
from statistics import median

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def sector_for(code, sectors):
    m = re.match(r"[A-Z]+", code)
    letters = m.group(0) if m else ""
    for s in sectors:
        if letters in s["prefixes"]:
            return s["name"]
    return sectors[0]["name"]


def main(src):
    cfg = json.load(open(os.path.join(src, "config.json")))
    plan = json.load(open(os.path.join(src, "booths.json")))
    rows = list(csv.DictReader(open(os.path.join(src, "galleries.tsv")), delimiter="\t"))

    by_booth = {}
    for r in rows:
        by_booth.setdefault(r["booth"], []).append(r)

    placed = [b for b in plan["booths"] if b.get("rect")]
    if not placed:
        sys.exit("booths.json has no booth positions")
    pad = 12
    minx = min(b["rect"][0] for b in placed) - pad
    miny = min(b["rect"][1] for b in placed) - pad
    maxx = max(b["rect"][0] + b["rect"][2] for b in placed) + pad
    maxy = max(b["rect"][1] + b["rect"][3] for b in placed) + pad

    booths, problems = [], []
    for b in plan["booths"]:
        code = b["booth"]
        gals = by_booth.get(code) or [{"name": n} for n in b.get("names", [])]
        if not gals:
            problems.append(f"{code}: no exhibitor name")
            continue
        if not b.get("rect"):
            problems.append(f"{code}: no position on the map")
            continue
        x, y, w, h = b["rect"]
        first = gals[0]
        booths.append({
            "booth": code,
            "name": " / ".join(g["name"] for g in gals),
            "sector": sector_for(code, cfg["sectors"]),
            "city": first.get("city", ""),
            "country": first.get("country", ""),
            "region": first.get("region", ""),
            "type": first.get("type", ""),
            "kabinett": any(g.get("kabinett") == "yes" for g in gals),
            "artists": "; ".join(sorted({g["artists"] for g in gals if g.get("artists")})),
            "galleries": [{k: g.get(k, "") for k in ("name", "city", "country", "url")} for g in gals],
            "x": round(x - minx, 1), "y": round(y - miny, 1), "w": round(w, 1), "h": round(h, 1),
        })
        if not first.get("city"):
            problems.append(f"{code} {first['name']}: no home city")

    # Walking order: sweep the floor in horizontal bands, alternating direction,
    # the way you would walk aisle by aisle. Band height comes from booth size.
    band = cfg.get("walk_band") or median(bk["h"] for bk in booths) * 1.6
    for bk in booths:
        bk["_cx"], bk["_cy"] = bk["x"] + bk["w"] / 2, bk["y"] + bk["h"] / 2
    booths.sort(key=lambda bk: (int(bk["_cy"] // band), bk["_cx"] if int(bk["_cy"] // band) % 2 == 0 else -bk["_cx"]))
    for i, bk in enumerate(booths):
        bk["walk"] = i + 1

    # Nearest landmark, so a booth reads as "near Plaza B"
    marks = [{"label": l["label"], "x": round(l["x"] - minx, 1), "y": round(l["y"] - miny, 1)} for l in plan.get("landmarks", [])]
    if marks:
        for bk in booths:
            near = min(marks, key=lambda l: math.hypot(l["x"] - bk["_cx"], l["y"] - bk["_cy"]))
            bk["area"] = "Near " + near["label"]
    for bk in booths:
        del bk["_cx"], bk["_cy"]

    out = {
        "id": cfg["id"], "name": cfg["name"], "dates": cfg.get("dates", ""), "venue": cfg.get("venue", ""),
        "links": cfg.get("links", {}), "note": cfg.get("note", ""),
        "sectors": [{"name": s["name"], "color": s["color"], "about": s.get("about", "")} for s in cfg["sectors"]],
        "types": cfg.get("types", []),
        "map": {"width": round(maxx - minx, 1), "height": round(maxy - miny, 1), "landmarks": marks},
        "booths": sorted(booths, key=lambda bk: bk["walk"]),
    }
    os.makedirs(os.path.join(ROOT, "fairs"), exist_ok=True)
    path = os.path.join(ROOT, "fairs", cfg["id"] + ".json")
    with open(path, "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))

    idx_path = os.path.join(ROOT, "fairs", "index.json")
    idx = json.load(open(idx_path)) if os.path.exists(idx_path) else {"fairs": []}
    idx["fairs"] = [x for x in idx["fairs"] if x["id"] != cfg["id"]] + [{"id": cfg["id"], "name": cfg["name"], "dates": cfg.get("dates", "")}]
    with open(idx_path, "w") as f:
        json.dump(idx, f, ensure_ascii=False, indent=1)

    print(f"{len(booths)} booths -> {os.path.relpath(path, ROOT)}")
    if problems:
        print(f"{len(problems)} things to check:")
        for p in problems:
            print("  " + p)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1].rstrip("/"))
