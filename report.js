/* Share report: one self-contained HTML file with lists, notes, photos and recordings.
   Email it, open it on any device later, or print it to PDF from the file's own Print button. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const toDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
  const fmtDate = (ts) => new Date(ts).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

  function mapSvg(fair, stops, colors) {
    const m = fair.map, mine = new Map(stops.map((b, i) => [b.booth, i + 1]));
    let out = `<svg class="map" viewBox="0 0 ${m.width} ${m.height}" role="img" aria-label="Floor plan with the list's booths numbered">`;
    (m.landmarks || []).forEach((l) => { out += `<text x="${l.x}" y="${l.y + 8}" class="lm">${esc(l.label.toUpperCase())}</text>`; });
    fair.booths.forEach((b) => {
      const n = mine.get(b.booth);
      out += `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="1.5" fill="${n ? "#2f5d50" : colors[b.sector] || "#ddd"}" opacity="${n ? 1 : 0.55}"/>`;
    });
    if (stops.length > 1) out += `<polyline points="${stops.map((b) => `${b.x + b.w / 2},${b.y + b.h / 2}`).join(" ")}" class="route"/>`;
    stops.forEach((b, i) => {
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      out += `<circle cx="${cx}" cy="${cy}" r="12" fill="#fff" stroke="#2f5d50" stroke-width="2"/><text x="${cx}" y="${cy}" class="num">${i + 1}</text>`;
    });
    return out + "</svg>";
  }

  async function mediaSrc(a) { return a.url ? esc(safeUrl(a.url)) : await toDataUrl(a.blob); }

  async function noteHtml(n, withBooth) {
    let h = `<div class="note"><div class="note-meta">${withBooth ? withBooth + " · " : ""}${esc(fmtDate(n.created))}</div>`;
    if (n.text) h += `<p class="note-text">${esc(n.text)}</p>`;
    for (const a of n.attachments.filter((x) => x.kind === "audio")) {
      h += `<audio controls preload="none" src="${await mediaSrc(a)}"></audio><p class="print-only">Voice note: open the report file on a computer or phone to play it.</p>`;
    }
    const imgs = n.attachments.filter((x) => x.kind === "image");
    if (imgs.length) {
      h += `<div class="photos">`;
      for (const a of imgs) h += `<img src="${await mediaSrc(a)}" alt="Photo from the note">`;
      h += `</div>`;
    }
    return h + `</div>`;
  }

  function boothHead(b, num, meta) {
    const site = (b.galleries || []).map((g) => safeUrl(g.url) ? `<a href="${esc(g.url)}">${esc(b.galleries.length > 1 ? g.name : "website")}</a>` : "").filter(Boolean).join(" · ");
    return `<div class="booth-head">${num ? `<span class="num-chip">${num}</span>` : ""}<span class="code">${esc(b.booth)}</span><div><div class="name">${esc(b.name)}</div>` +
      `<div class="meta">${esc(meta(b))}${b.sector ? " · " + esc(b.sector) : ""}${b.area ? " · " + esc(b.area) : ""}${site ? " · " + site : ""}</div>` +
      `${b.artists ? `<div class="artists">${esc(b.artists)}</div>` : ""}</div></div>`;
  }

  async function build(listId) {
    const A = window.afg, store = A.state.store;
    const lists = (listId ? store.lists.filter((l) => l.id === listId) : store.lists).filter((l) => l.codes.length);
    if (listId && !lists.length) return null;
    const html = await render({
      fair: A.state.fair, lists, notes: window.afgNotes ? window.afgNotes.all() : [], includeOthers: !listId,
      title: listId ? lists[0].name : "Lists and notes", route: A.route, metaLine: A.metaLine, repo: (A.state.index || {}).repo,
    });
    if (!html) return null;
    const title = listId ? lists[0].name : "Lists and notes", fair = A.state.fair;
    const slug = (fair.id + "-" + title).replace(/[^\w-]+/g, "-").replace(/-+/g, "-").toLowerCase();
    return { html, filename: `${slug}-${new Date().toISOString().slice(0, 10)}.html`, title: `${fair.name}: ${title}` };
  }

  // opts: {fair, lists:[{name,codes,notes,done}], notes:[{booth,text,created,attachments:[{kind,blob|url}]}], includeOthers, title, route, metaLine, repo, live}
  async function render(opts) {
    const A = { route: opts.route, metaLine: opts.metaLine, state: { byCode: new Map(opts.fair.booths.map((b) => [b.booth, b])) } };
    const fair = opts.fair, notes = opts.notes, lists = opts.lists.filter((l) => l.codes.length), listId = !opts.includeOthers;
    const colors = {}; fair.sectors.forEach((s) => { colors[s.name] = s.color; });
    const byBooth = (code) => notes.filter((n) => n.booth === code).sort((a, b) => a.created - b.created);
    const covered = new Set();
    let body = "", counts = { booths: 0, notes: 0, photos: 0, audio: 0 };
    const tally = (ns) => ns.forEach((n) => { counts.notes++; n.attachments.forEach((a) => { if (a.kind === "image") counts.photos++; else counts.audio++; }); });

    for (const l of lists) {
      const stops = A.route(l.codes);
      const done = stops.filter((b) => l.done[b.booth]).length;
      body += `<section class="list"><h2>${esc(l.name)}</h2><p class="sub">${stops.length} ${stops.length === 1 ? "booth" : "booths"} in walking order${done ? ` · ${done} visited` : ""}</p>${mapSvg(fair, stops, colors)}`;
      for (let i = 0; i < stops.length; i++) {
        const b = stops[i], ns = byBooth(b.booth); covered.add(b.booth); counts.booths++; tally(ns);
        body += `<article class="stop">${boothHead(b, i + 1, A.metaLine)}`;
        if (l.done[b.booth]) body += `<p class="visited">Visited</p>`;
        if (l.notes[b.booth]) body += `<p class="note-text list-note">${esc(l.notes[b.booth])}</p>`;
        for (const n of ns) body += await noteHtml(n, "");
        body += `</article>`;
      }
      body += `</section>`;
    }

    if (!listId) {
      const others = [...new Set(notes.map((n) => n.booth).filter((c) => c && !covered.has(c) && A.state.byCode.has(c)))]
        .map((c) => A.state.byCode.get(c)).sort((a, b) => a.walk - b.walk);
      if (others.length) {
        body += `<section class="list"><h2>Other booths with notes</h2>`;
        for (const b of others) { const ns = byBooth(b.booth); counts.booths++; tally(ns); body += `<article class="stop">${boothHead(b, 0, A.metaLine)}`; for (const n of ns) body += await noteHtml(n, ""); body += `</article>`; }
        body += `</section>`;
      }
      const loose = notes.filter((n) => !n.booth).sort((a, b) => a.created - b.created);
      if (loose.length) {
        tally(loose);
        body += `<section class="list"><h2>General notes</h2>`;
        for (const n of loose) body += await noteHtml(n, "");
        body += `</section>`;
      }
    }

    if (!body) return null;
    const title = opts.title;
    const repo = safeUrl(opts.repo);
    const live = opts.live;
    const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const summary = [pl(counts.booths, "booth", "booths"), pl(counts.notes, "note", "notes"), counts.photos && pl(counts.photos, "photo", "photos"), counts.audio && pl(counts.audio, "voice note", "voice notes")].filter(Boolean).join(" · ");
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fair.name)}: ${esc(title)}</title>
<style>
:root{--fg:#1d1f1c;--muted:#636961;--line:#dcdcd5;--accent:#2f5d50;--bg:#fff}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif}
main{max-width:820px;margin:0 auto;padding:28px 16px 48px}
h1{font:600 1.8rem/1.2 Georgia,serif;margin:0}h2{font:600 1.35rem/1.25 Georgia,serif;margin:0}
.sub,.meta,.note-meta{color:var(--muted);font-size:.88rem}.sub{margin:4px 0 12px}
.top{display:flex;justify-content:space-between;gap:12px;align-items:start;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:14px;margin-bottom:8px}
button{font:inherit;padding:8px 14px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:#fff;cursor:pointer}
.list{margin-top:28px}.map{width:100%;height:auto;border:1px solid var(--line);border-radius:10px;background:#f6f5f1;margin-bottom:14px}
.map .lm{font:600 9px sans-serif;fill:#888}.map .num{font:700 13px sans-serif;fill:#2f5d50;text-anchor:middle;dominant-baseline:central}
.map .route{fill:none;stroke:#2f5d50;stroke-width:1.4;stroke-dasharray:4 3}
.stop{border-top:1px solid var(--line);padding:14px 0;break-inside:avoid}
.booth-head{display:grid;grid-template-columns:auto auto 1fr;gap:10px;align-items:start}
.num-chip{font-weight:700;color:var(--accent);min-width:1.4em;text-align:right}
.code{font-weight:600;font-size:.85rem;padding:3px 7px;border-radius:6px;background:#ecebe5}
.name{font-weight:600}.artists{color:var(--muted);font-style:italic;font-size:.85rem}
.visited{color:var(--accent);font-size:.85rem;font-weight:600;margin:6px 0 0}
.note{margin:10px 0 0;padding:10px 12px;background:#f6f5f1;border-radius:10px;break-inside:avoid}
.note-text{white-space:pre-wrap;margin:4px 0}.list-note{margin-top:8px}
audio{width:100%;margin-top:6px}.photos{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;margin-top:8px}
.photos img{width:100%;border-radius:8px;display:block}
a{color:var(--accent)}footer{margin-top:36px;color:var(--muted);font-size:.8rem;border-top:1px solid var(--line);padding-top:12px}
.print-only{display:none}
@media print{button,audio{display:none}.print-only{display:block;color:var(--muted);font-size:.8rem;margin:4px 0 0}main{padding:0}.list{break-before:page}.list:first-of-type{break-before:auto}}
</style></head><body><main>
<div class="top"><div><h1>${esc(fair.name)}</h1><p class="sub">${esc(title)} · ${esc(summary)}<br>${esc([fair.dates, fair.venue].filter(Boolean).join(" · "))}<br>${live ? `Shared list, read-only. Last changed ${esc(new Date(live.updated).toLocaleString(undefined, { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" }))}. This page shows the latest version each time it's opened.` : `Prepared ${esc(new Date().toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }))}`}</p></div>
<button onclick="window.print()">Print or save as PDF</button></div>
${body}
<footer>Made with Art Fair Guide${repo ? ` (<a href="${esc(repo)}">${esc(repo.replace(/^https:\/\//, ""))}</a>)` : ""}. Booth data is from the fair's published floor plan; an unofficial guide.</footer>
</main></body></html>`;
    return html;
  }

  // After building, offer Send (phones), Download and Open. Send runs on its own tap so phones allow it.
  function offer(panel, statusEl, rep) {
    const file = new File([rep.html], rep.filename, { type: "text/html" });
    const url = URL.createObjectURL(file);
    panel.replaceChildren(); panel.hidden = false;
    const mk = (label, cls, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn " + cls; b.textContent = label; b.addEventListener("click", fn); panel.append(b); return b; };
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      mk("Send…", "primary", async () => {
        try { await navigator.share({ files: [file], title: rep.title }); statusEl.textContent = "Sent."; }
        catch (e) { if (e.name !== "AbortError") statusEl.textContent = "Sharing didn't work here. Use Download instead."; }
      });
    }
    mk("Download", "", () => { const a = document.createElement("a"); a.href = url; a.download = rep.filename; document.body.append(a); a.click(); a.remove(); statusEl.textContent = "Downloaded. Attach the file to an email, or open it and use Print to save a PDF."; });
    mk("Open", "", () => { window.open(url, "_blank", "noopener"); });
    const size = file.size > 1e6 ? (file.size / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(file.size / 1e3)) + " KB";
    statusEl.textContent = `Report ready (${size}). It opens in any browser and includes the photos and recordings.`;
    if (file.size > 20e6) statusEl.textContent += " It's large for email; use a file link (Drive, Dropbox) if it bounces.";
  }

  async function make(listId, statusId, panelId) {
    const statusEl = $(statusId), panel = $(panelId);
    panel.hidden = true; statusEl.textContent = "Building the report…";
    try {
      const rep = await build(listId);
      if (!rep) { statusEl.textContent = listId ? "This list is empty. Add booths first." : "Nothing to report yet. Add booths to a list or write a note."; return; }
      offer(panel, statusEl, rep);
    } catch (e) { statusEl.textContent = "Couldn't build the report."; }
  }

  window.afgReport = { render };

  document.addEventListener("DOMContentLoaded", () => {
    $("list-report").addEventListener("click", () => make(window.afg.state.store.active, "list-status", "list-report-panel"));
    $("note-report").addEventListener("click", () => make(null, "note-status-2", "note-report-panel"));
  });
})();
