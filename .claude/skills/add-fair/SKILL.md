---
name: add-fair
description: Add a new art fair to this guide (booth list, map positions, home city and gallery type for every exhibitor). Use when someone asks to add, set up or update a fair, e.g. "add Frieze London 2027" or "set this up for NADA Miami".
---

# Add a fair

The goal is one new file, `fairs/<fair-id>.json`, built from three inputs in `sources/<fair-id>/`:

| File | What it holds | Where it comes from |
|---|---|---|
| `config.json` | name, dates, venue, sectors (booth-code prefixes and colors), links | you write it |
| `booths.json` | every booth code, its rectangle on the floor plan, exhibitor names | `tools/extract_floorplan.py` |
| `galleries.tsv` | one row per exhibitor: booth, name, city, country, region, type, url, artists, kabinett | web research |

Look at `sources/art-basel-miami-beach-2026/` for a finished example of all three.

## Steps

1. **Find the sources.** Search for the fair's official floor plan (usually a PDF linked from a "visit" or "plan your visit" page) and its exhibitor list. Ask the user only if you can't find a floor plan.

2. **Start the folder.** Pick an id like `frieze-london-2027`. Copy `config.json` from the Basel example and change the name, dates, venue and links. Work out the sectors from the floor plan legend: each sector gets the booth-code letter prefixes it uses and a light color. Put the main sector first. Keep `types` as is unless the fair is unusual (a design fair, a photography fair).

3. **Extract booths.** Download the PDF to `work/` (gitignored, never commit the PDF) and run:
   ```
   pip install pymupdf
   python3 tools/extract_floorplan.py work/floorplan.pdf --page <n> --out sources/<id>/booths.json \
     --map-bottom <y where the index starts, if the page has one> --landmark "Entrance" --landmark "Café" ...
   ```
   Render the page to a PNG and look at it to choose `--page`, `--map-bottom` and the landmarks (plazas, entrances, lounges people use to orient). Read the script's summary:
   - "placed from label only" means the booth shape wasn't found (rotated or unusual shape). Look at the image and fix those rectangles by hand if they matter.
   - If it finds almost nothing, the code format is different. Change `--code-regex` (for example `\d{1,3}` for numbered booths, or `[A-Z]\d{1,2}[a-z]?`).
   - If the PDF is a scanned image (no selectable text), write `booths.json` yourself: view the image, and for each booth record its code and rectangle `[x, y, width, height]` in the image's pixel space. Set `"exact": false`. Approximate is fine; the map only has to show what is next to what.

4. **Research the galleries.** Either:
   - run `python3 tools/enrich.py sources/<id>` (needs `ANTHROPIC_API_KEY`; it only fills blank cells), or
   - fill `galleries.tsv` yourself with web search, in batches.
   Rules: never guess a city; leave it blank instead. `type` is one of the config's types. `region` is one of North America, Latin America, Europe, Africa, Middle East, Asia, Oceania. For booths in curated sectors, put the featured artists in `artists`.

5. **Build and check.**
   ```
   python3 tools/build_fair.py sources/<id>
   python3 -m http.server 8000   # then open http://localhost:8000/?fair=<id>
   ```
   Fix whatever `build_fair.py` lists under "things to check". On the Map tab, compare against the PDF: booths should sit where the floor plan has them, and "Closest booths" for a booth should name its real neighbors.

6. **Commit** `sources/<id>/` and `fairs/`. Pushing to `main` republishes the site.

## Don't

- Don't commit the floor plan PDF or images from the fair's site. Link to them in `config.json` instead.
- Don't put anyone's personal notes in the repo. Lists and notes live in each visitor's browser.
- Don't present the guide as official. The footer says it's unofficial; keep it that way.
