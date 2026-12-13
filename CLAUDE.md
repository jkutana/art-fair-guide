# Art Fair Guide

A static site (no build step) that shows every booth at an art fair: a sortable list, a floor map, and personal lists that sort themselves into a walking route.

- `index.html`, `app.js`, `notes.js`, `style.css`: the whole app. Plain JavaScript, no dependencies. `notes.js` stores text, voice and photo notes in IndexedDB (`afg-notes`). `report.js` builds the self-contained HTML report (lists, maps, notes with embedded photos and audio) and the live shared-list page. `sync.js` is optional Supabase sync (email sign-in, lists and notes across devices, read-only live share links); it only runs when `config.js` names a project for the current hostname. Database setup is `supabase/setup.sql`.
- `fairs/index.json`: the fairs the site offers. `fairs/<id>.json`: one fair, built by `tools/build_fair.py`. Don't edit these by hand.
- `sources/<id>/`: the inputs for each fair (`config.json`, `booths.json`, `galleries.tsv`). Edit these, then rebuild.
- `tools/`: `extract_floorplan.py` (booths from a PDF floor plan), `enrich.py` (city and gallery type with Claude), `build_fair.py` (combine into the fair file).
- `.github/workflows/`: `pages.yml` publishes to GitHub Pages on every push to `main`; `add-fair.yml` adds a fair from the Actions tab.

## Adding a fair

Use the `add-fair` skill in `.claude/skills/add-fair/SKILL.md`. It covers finding the floor plan, extracting booths, researching galleries, and checking the map.

## Working on the app

- Run locally with `python3 -m http.server 8000` and open http://localhost:8000. Opening `index.html` directly won't load the data.
- Keep it dependency-free and phone-first; people use it walking the fair floor.
- Lists live in `localStorage` under `afg:v1:<fair-id>`. Changing that shape means migrating old data in `loadStore()`.
- Set `"repo"` in `fairs/index.json` to the repository URL so the footer links back to it.
