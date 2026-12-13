"""Fill in each exhibitor's home city, country, region, gallery type and website with Claude.

    pip install anthropic
    export ANTHROPIC_API_KEY=...
    python tools/enrich.py sources/<fair-id>

Reads sources/<fair-id>/booths.json (booth codes and names from the floor plan) and
sources/<fair-id>/galleries.tsv if it exists. Only rows with a blank city or type are
researched, so you can re-run it safely and fix rows by hand in between.
Writes galleries.tsv back. Every value comes from a web search; check the "things to
check" list that build_fair.py prints afterwards.
"""
import csv, json, os, re, sys
from concurrent.futures import ThreadPoolExecutor

import anthropic

FIELDS = ["booth", "name", "city", "country", "region", "type", "url", "artists", "kabinett"]
REGIONS = ["North America", "Latin America", "Europe", "Africa", "Middle East", "Asia", "Oceania"]
client = anthropic.Anthropic()


def ask(fair, types, batch):
    lines = "\n".join(f"- {r['booth']}: {r['name']}" for r in batch)
    prompt = f"""These exhibitors are at {fair}. For each one, search the web and find:
- city: the gallery's home city (its first or main space). Leave blank if you can't confirm it.
- country
- region: one of {", ".join(REGIONS)}
- type: one of {", ".join(types)}. "Blue chip" means a large multi-city gallery with major estates and
  market-leading artists. "Emerging" means a young program, usually under ten years old, showing early-career
  artists. "Modern & secondary" means mostly resale of 20th century work. "Prints & editions" means
  a print publisher. "Digital" means digital or new-media art. Otherwise "Established".
- url: the gallery's own website
Names may be shortened or combine two galleries ("A / B"); for a combined booth, describe the first gallery.
Never guess a city. Reply with only a JSON array, one object per exhibitor:
{{"booth","name","city","country","region","type","url"}}

Exhibitors:
{lines}"""
    messages = [{"role": "user", "content": prompt}]
    for _ in range(5):  # web search can pause a long turn; resume it
        resp = client.messages.create(
            model="claude-opus-5-5", max_tokens=16000,
            output_config={"effort": "medium"},
            tools=[{"type": "web_search_20260209", "name": "web_search", "max_uses": 25}],
            messages=messages)
        if resp.stop_reason != "pause_turn":
            break
        messages.append({"role": "assistant", "content": resp.content})
    text = "".join(b.text for b in resp.content if b.type == "text")
    m = re.search(r"\[.*\]", text, re.S)
    try:
        return json.loads(m.group(0)) if m else []
    except json.JSONDecodeError:
        print("Could not read the answer for:", [r["name"] for r in batch])
        return []


def main(src):
    cfg = json.load(open(os.path.join(src, "config.json")))
    plan = json.load(open(os.path.join(src, "booths.json")))
    path = os.path.join(src, "galleries.tsv")
    rows = list(csv.DictReader(open(path), delimiter="\t")) if os.path.exists(path) else []
    have = {(r["booth"], r["name"]) for r in rows}
    for b in plan["booths"]:  # one row per name in the floor plan index
        for n in b.get("names", []):
            if (b["booth"], n) not in have:
                rows.append({"booth": b["booth"], "name": n})
    todo = [r for r in rows if not r.get("city") or not r.get("type")]
    print(f"{len(rows)} exhibitors, researching {len(todo)}")
    types = cfg.get("types") or ["Blue chip", "Established", "Emerging", "Modern & secondary", "Prints & editions", "Digital"]
    batches = [todo[i:i + 12] for i in range(0, len(todo), 12)]
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda b: ask(cfg["name"], types, b), batches))
    found = {(x.get("booth"), x.get("name")): x for res in results for x in res}
    for r in todo:
        x = found.get((r["booth"], r["name"])) or next((v for k, v in found.items() if k[0] == r["booth"]), None)
        if not x:
            continue
        for k in ("city", "country", "region", "type", "url"):
            if not r.get(k) and x.get(k):
                r[k] = str(x[k]).strip()
    rows.sort(key=lambda r: (re.sub(r"\d", "", r["booth"]), int(re.sub(r"\D", "", r["booth"]) or 0)))
    with open(path, "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, delimiter="\t", extrasaction="ignore")
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in FIELDS})
    print(f"wrote {path}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1].rstrip("/"))
