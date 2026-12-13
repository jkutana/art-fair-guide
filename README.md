# Art Fair Guide

Every booth at an art fair on your phone, with a map.

- **All booths.** Search by gallery, artist or city.
- **Sort and filter.** Sort by location on the floor, booth number, home city, home region, gallery type or sector. Filter by sector, type and region.
- **Map.** The floor plan, zoomable. Tap a booth to see who it is, where they're from, and the closest booths around it.
- **Your lists.** Tap + to add a booth. Each list sorts itself into a walking route, numbered on the map, with a visited checkbox and notes for each stop. Make as many lists as you want ("Must see", "Second pass", "Prints"). Share a list as a link, or download it and import it on another device.
- **Notes.** Write a note, record a voice memo, or add photos, on their own or tied to a booth. A booth's notes show up when you tap it on the map or in the list. Back up downloads everything, recordings and photos included, and Restore brings it back on any device.

- **Share report.** One tap builds a single file with your lists in walking order, each on its own floor map, plus every note, photo and voice recording. Email it to a client or partner, open it on any device later, or print it to PDF. On a phone it opens the share sheet.

- **Sign in to sync (optional).** Create an account with your email and a password (or use an emailed sign-in link) and your lists, notes, photos and recordings are saved to the cloud and show up on every device you sign in on. "Share live link" gives a client or partner a read-only page for one list and its notes that stays up to date, and "Stop sharing" turns the link off.

Without signing in, everything still works and is saved on that device, even after you close the browser. To get it onto another device or to someone else, send a report or a backup.

It ships with **Art Basel Miami Beach 2026** (266 booths). It's built so anyone can add the next fair.

## Use it for another fair

There are three ways, from easiest to most hands-on.

### 1. From GitHub, no code

1. Fork this repo (or use it as a template).
2. Settings → Pages → Source: **GitHub Actions**. Your site will be at `https://<you>.github.io/<repo>/`.
3. Settings → Secrets and variables → Actions → add `ANTHROPIC_API_KEY` (from console.anthropic.com).
4. Actions → **Add a fair** → Run workflow. Give it the fair's name and the link to its floor plan PDF.

The workflow reads the booths off the floor plan, has Claude look up each gallery's city and type, and opens a pull request. Set the sectors in `sources/<fair-id>/config.json`, spot-check the gallery list, and merge. The site updates on its own.

A run looks up a few hundred galleries with web search. Expect a few dollars of API usage per fair.

### 2. With Claude Code

Clone the repo, open it in Claude Code, and ask:

> Add Frieze London 2027 to the guide.

The repo includes a `CLAUDE.md` and an `add-fair` skill, so Claude knows the steps. It finds the floor plan, extracts the booths, researches the galleries, builds the fair file and checks the map with you. This route also handles floor plans that are scanned images, which the GitHub workflow can't read.

### 3. By hand

```
pip install pymupdf
python3 tools/extract_floorplan.py floorplan.pdf --page 2 --out sources/<id>/booths.json
# write sources/<id>/config.json and sources/<id>/galleries.tsv (see the Basel folder for the format)
python3 tools/build_fair.py sources/<id>
python3 -m http.server 8000
```

## Turning on sync for your own copy

Sync is off in copies of this repo until you connect your own Supabase project (the free tier is plenty for one person):

1. Create a project at supabase.com.
2. SQL Editor → paste `supabase/setup.sql` → Run. It creates the tables, a private file bucket, and rules so each person only sees their own data.
3. Authentication → URL Configuration: set Site URL to your GitHub Pages address and add `https://<you>.github.io/<repo>/**` as a redirect URL.
4. Put the Project URL, the publishable key and your site's hostname in `config.js`, then push.

Supabase's built-in email sends only a few sign-in emails an hour. For more users, add your own email provider under Authentication → Emails.

## How "location on the floor" works

Every booth has its rectangle from the official floor plan. "Location on the floor" walks the hall in bands, row by row, switching direction each row the way you'd walk the aisles. "Closest booths" measures the gap between booth edges, so a booth's neighbors and the booths across the aisle come first. A list's route is the shortest walk through its stops that the app can find: it tries starting from each stop, always goes to the closest unvisited one, then removes any crossings.

## Data

| File | What it is |
|---|---|
| `sources/<id>/config.json` | Name, dates, venue, sectors (booth-code prefixes and colors), links |
| `sources/<id>/booths.json` | Booth codes, rectangles and exhibitor names, from the floor plan |
| `sources/<id>/galleries.tsv` | One row per exhibitor: booth, name, city, country, region, type, url, artists, kabinett |
| `fairs/<id>.json` | The built file the site reads |

Gallery types: Blue chip, Established, Emerging, Modern & secondary, Prints & editions, Digital. They're judgment calls, made to help you plan a walk, not rankings.

For Art Basel Miami Beach 2026, booths and positions come from the fair's published floor plan and exhibitor list. Home cities and types were added afterwards and may have mistakes. Two cities are blank because they couldn't be confirmed. Corrections are welcome as pull requests to `galleries.tsv`.

This is an unofficial guide and isn't affiliated with Art Basel or any fair.
