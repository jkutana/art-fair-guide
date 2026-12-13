/* Art Fair Guide: one page, no build step. Reads fairs/index.json and fairs/<id>.json. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const SVGNS = "http://www.w3.org/2000/svg";
  const state = {
    fair: null, byCode: new Map(), sectorColor: {},
    tab: "booths", q: "", sort: "walk", sectors: new Set(), type: "", region: "", mine: false,
    store: { lists: [], active: null }, focus: null,
  };

  // ---------- small helpers ----------
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function svg(tag, attrs) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }
  function safeUrl(u) { return /^https?:\/\//i.test(u || "") ? u : ""; }
  function boothKey(code) { const m = /^([A-Z]+)(\d+)/.exec(code) || [, code, 0]; return [m[1], Number(m[2])]; }
  function byBooth(a, b) { const [pa, na] = boothKey(a.booth), [pb, nb] = boothKey(b.booth); return pa === pb ? na - nb : pa < pb ? -1 : 1; }
  function center(b) { return [b.x + b.w / 2, b.y + b.h / 2]; }
  function gap(a, b) { // edge to edge distance between two booth rectangles
    const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
    const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
    return Math.hypot(dx, dy);
  }
  function nearLabel(d) { return d < 3 ? "Next door" : d < 22 ? "Across the aisle" : "Short walk"; }
  function metaLine(b) { return [b.city ? b.city + (b.country && b.country !== b.city ? ", " + b.country : "") : "City not listed", b.type].filter(Boolean).join(" · "); }

  // ---------- storage (per fair, this browser only) ----------
  function storeKey() { return "afg:v1:" + state.fair.id; }
  function loadStore() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(storeKey()) || "null"); } catch (e) { s = null; }
    if (!s || !Array.isArray(s.lists) || !s.lists.length) s = { lists: [newList("My list")], active: null };
    s.lists.forEach((l) => { l.codes = (l.codes || []).filter((c) => state.byCode.has(c)); l.notes = l.notes || {}; l.done = l.done || {}; });
    if (!s.lists.some((l) => l.id === s.active)) s.active = s.lists[0].id;
    state.store = s;
  }
  function saveStore(silent) {
    try { localStorage.setItem(storeKey(), JSON.stringify(state.store)); } catch (e) { /* private mode: lists last for this visit */ }
    if (!silent && window.afgSync) window.afgSync.listsChanged(state.store);
  }
  function newList(name) { return { id: "l" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, codes: [], notes: {}, done: {} }; }
  function active() { return state.store.lists.find((l) => l.id === state.store.active); }
  function inActive(code) { return active().codes.includes(code); }
  function toggle(code) {
    const l = active(); const i = l.codes.indexOf(code);
    if (i >= 0) l.codes.splice(i, 1); else l.codes.push(code);
    saveStore(); renderAll();
  }

  // ---------- filters and sorting ----------
  function matches(b) {
    if (!state.sectors.has(b.sector)) return false;
    if (state.type && b.type !== state.type) return false;
    if (state.region && b.region !== state.region) return false;
    if (state.mine && !inActive(b.booth)) return false;
    const q = state.q.trim().toLowerCase();
    if (!q) return true;
    return [b.booth, b.name, b.city, b.country, b.region, b.type, b.sector, b.artists, b.area].join(" ").toLowerCase().includes(q);
  }
  function groupOf(b) {
    switch (state.sort) {
      case "city": return b.city ? b.city + (b.country && b.country !== b.city ? ", " + b.country : "") : "City not listed";
      case "region": return b.region || "Region not listed";
      case "type": return b.type || "Type not listed";
      case "sector": return b.sector;
      default: return null;
    }
  }
  function sorted(list) {
    const a = list.slice();
    const types = state.fair.types || [];
    const sectors = state.fair.sectors.map((s) => s.name);
    const cmp = {
      walk: (x, y) => x.walk - y.walk,
      booth: byBooth,
      name: (x, y) => x.name.localeCompare(y.name),
      city: (x, y) => (!x.city) - (!y.city) || groupOf(x).localeCompare(groupOf(y)) || x.walk - y.walk,
      region: (x, y) => (!x.region) - (!y.region) || (x.region || "").localeCompare(y.region || "") || (x.city || "").localeCompare(y.city || "") || x.walk - y.walk,
      type: (x, y) => types.indexOf(x.type) - types.indexOf(y.type) || x.walk - y.walk,
      sector: (x, y) => sectors.indexOf(x.sector) - sectors.indexOf(y.sector) || byBooth(x, y),
    }[state.sort];
    return a.sort(cmp);
  }

  // ---------- booth rows ----------
  function boothRow(b) {
    const row = el("div", "row" + (inActive(b.booth) ? " in-list" : ""));
    const code = el("span", "code", b.booth); code.style.background = state.sectorColor[b.sector];
    const main = el("button", "row-main"); main.type = "button";
    const name = el("span", "row-name", b.name);
    if (b.kabinett) name.append(el("span", "tag", "Kabinett"));
    if (b.sector !== state.fair.sectors[0].name) name.append(el("span", "tag", b.sector));
    const nc = window.afgNotes ? window.afgNotes.count(b.booth) : 0;
    main.append(name, el("span", "row-meta", metaLine(b) + (b.area ? " · " + b.area : "") + (nc ? ` · ${nc} ${nc === 1 ? "note" : "notes"}` : "")));
    if (b.artists) main.append(el("span", "row-art", b.artists));
    main.addEventListener("click", () => openSheet(b.booth));
    const add = el("button", "add", inActive(b.booth) ? "✓" : "+"); add.type = "button";
    add.setAttribute("aria-pressed", String(inActive(b.booth)));
    add.setAttribute("aria-label", (inActive(b.booth) ? "Remove " : "Add ") + b.name + (inActive(b.booth) ? " from " : " to ") + active().name);
    add.addEventListener("click", () => toggle(b.booth));
    row.append(code, main, add);
    return row;
  }

  function renderBooths() {
    const box = $("booth-list"); box.replaceChildren();
    const shown = sorted(state.fair.booths.filter(matches));
    $("result-line").textContent = shown.length === state.fair.booths.length
      ? `${shown.length} booths` : `${shown.length} of ${state.fair.booths.length} booths`;
    if (!shown.length) { box.append(el("p", "empty", "No booths match. Clear the search or turn a sector back on.")); return; }
    let current = null, counts = {};
    shown.forEach((b) => { const g = groupOf(b); if (g) counts[g] = (counts[g] || 0) + 1; });
    const frag = document.createDocumentFragment();
    shown.forEach((b) => {
      const g = groupOf(b);
      if (g && g !== current) { current = g; const h = el("h2", "group-title", g); h.append(el("small", null, counts[g] + (counts[g] === 1 ? " booth" : " booths"))); frag.append(h); }
      frag.append(boothRow(b));
    });
    box.append(frag);
  }

  // ---------- route for a list: nearest next booth, starting from the first one on a floor walk ----------
  const routeCache = new Map();
  function route(codes) {
    const key = state.fair.id + ":" + codes.slice().sort().join(",");
    if (!routeCache.has(key)) { if (routeCache.size > 50) routeCache.clear(); routeCache.set(key, computeRoute(codes)); }
    return routeCache.get(key).slice();
  }
  function computeRoute(codes) {
    // Shortest open walk through the booths: nearest-next from several starts, then uncross with 2-opt.
    const pts = codes.map((c) => state.byCode.get(c)).filter(Boolean);
    if (pts.length < 3) return pts.sort((a, b) => a.walk - b.walk);
    const c = pts.map(center), n = pts.length;
    const d = (i, j) => Math.hypot(c[i][0] - c[j][0], c[i][1] - c[j][1]);
    const len = (t) => { let s = 0; for (let k = 1; k < t.length; k++) s += d(t[k - 1], t[k]); return s; };
    const starts = n <= 60 ? [...Array(n).keys()] : [pts.indexOf(pts.slice().sort((a, b) => a.walk - b.walk)[0])];
    let best = null, bestLen = Infinity;
    starts.forEach((s0) => {
      const t = [s0], left = new Set([...Array(n).keys()].filter((i) => i !== s0));
      while (left.size) { const last = t[t.length - 1]; let bi = -1, bd = Infinity; left.forEach((i) => { const x = d(last, i); if (x < bd) { bd = x; bi = i; } }); t.push(bi); left.delete(bi); }
      for (let improved = true, guard = 0; improved && guard < 50; guard++) {
        improved = false;
        for (let i = 0; i < n - 1; i++) for (let j = i + 1; j < n; j++) {
          const before = (i > 0 ? d(t[i - 1], t[i]) : 0) + (j < n - 1 ? d(t[j], t[j + 1]) : 0);
          const after = (i > 0 ? d(t[i - 1], t[j]) : 0) + (j < n - 1 ? d(t[i], t[j + 1]) : 0);
          if (after + 1e-6 < before) { t.splice(i, j - i + 1, ...t.slice(i, j + 1).reverse()); improved = true; }
        }
      }
      const L = len(t); if (L < bestLen) { bestLen = L; best = t; }
    });
    const out = best.map((i) => pts[i]);
    return out[0].walk > out[out.length - 1].walk ? out.reverse() : out; // start from the end nearer the start of a floor walk
  }

  // ---------- map ----------
  const view = { x: 0, y: 0, w: 1, h: 1 };
  function setView() { $("map").setAttribute("viewBox", `${view.x} ${view.y} ${view.w} ${view.h}`); }
  function fitView() { const m = state.fair.map; view.x = 0; view.y = 0; view.w = m.width; view.h = m.height; setView(); }
  function zoom(f, cx, cy) {
    const m = state.fair.map;
    const nw = Math.min(m.width * 1.2, Math.max(m.width / 8, view.w / f));
    const k = nw / view.w;
    if (cx == null) { cx = view.x + view.w / 2; cy = view.y + view.h / 2; }
    view.x = cx - (cx - view.x) * k; view.y = cy - (cy - view.y) * k; view.w = nw; view.h = view.h * k; setView();
  }
  function centerOn(b) {
    const [cx, cy] = center(b); const m = state.fair.map;
    if (view.w > m.width / 2.5) { const k = (m.width / 3) / view.w; view.w *= k; view.h *= k; }
    view.x = cx - view.w / 2; view.y = cy - view.h / 2; setView();
  }

  function buildMap() {
    const m = state.fair.map, s = $("map"); s.replaceChildren();
    s.append(svg("rect", { x: -2000, y: -2000, width: m.width + 4000, height: m.height + 4000, fill: "transparent" }));
    const lm = svg("g", {});
    (m.landmarks || []).forEach((l) => { const t = svg("text", { x: l.x, y: l.y + 8, class: "landmark" }); t.textContent = l.label.toUpperCase(); lm.append(t); });
    s.append(lm);
    const g = svg("g", { id: "booths" });
    state.fair.booths.forEach((b) => {
      const bg = svg("g", { class: "booth", "data-code": b.booth, tabindex: "0", role: "button", "aria-label": `${b.booth} ${b.name}` });
      bg.append(svg("rect", { x: b.x, y: b.y, width: b.w, height: b.h, rx: 1.5, fill: state.sectorColor[b.sector] }));
      if (b.kabinett) bg.append(svg("path", { class: "kab", d: `M${b.x + b.w} ${b.y + b.h} l-7 0 l7 -7 z` }));
      const t = svg("text", { x: b.x + 2.5, y: b.y + 8.5 }); t.textContent = b.booth; bg.append(t);
      if (b.w >= 22 && b.h >= 16) {
        const max = Math.floor((b.w - 4) / 2.9);
        const nm = b.name.length > max ? b.name.slice(0, Math.max(1, max - 1)) + "…" : b.name;
        const n = svg("text", { x: b.x + 2.5, y: b.y + 15, class: "bname" }); n.textContent = nm; bg.append(n);
      }
      g.append(bg);
    });
    s.append(g);
    s.append(svg("polyline", { id: "route-line", class: "route", points: "" }));
    s.append(svg("g", { id: "badges" }));
    fitView();
  }

  function paintMap() {
    if (!state.fair) return;
    const mine = new Set(active().codes);
    document.querySelectorAll("#booths .booth").forEach((g) => {
      const b = state.byCode.get(g.dataset.code);
      g.classList.toggle("dim", !matches(b));
      g.classList.toggle("mine", mine.has(b.booth));
      g.classList.toggle("focus", state.focus === b.booth);
    });
    const r = route(active().codes);
    $("route-line").setAttribute("points", r.map((b) => center(b).join(",")).join(" "));
    const badges = $("badges"); badges.replaceChildren();
    r.forEach((b, i) => {
      const bg = svg("g", { class: "badge" });
      bg.append(svg("circle", { cx: b.x + b.w - 5, cy: b.y + 5, r: 5 }));
      const t = svg("text", { x: b.x + b.w - 5, y: b.y + 5.3 }); t.textContent = String(i + 1); bg.append(t);
      badges.append(bg);
    });
  }

  function wireMap() {
    const frame = $("map-frame"), s = $("map");
    const pts = new Map(); let moved = 0, last = null, pinch = null;
    const toSvg = (cx, cy) => { const r = s.getBoundingClientRect(); const sc = Math.max(view.w / r.width, view.h / r.height);
      const ox = view.x + (view.w - r.width * sc) / 2, oy = view.y + (view.h - r.height * sc) / 2; return [ox + (cx - r.left) * sc, oy + (cy - r.top) * sc, sc]; };
    frame.addEventListener("pointerdown", (e) => { frame.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; last = [e.clientX, e.clientY];
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
    frame.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pinch) { const [cx, cy] = toSvg((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); zoom(d / pinch, cx, cy); }
        pinch = d; moved += 10; return;
      }
      const [, , sc] = toSvg(0, 0);
      const dx = e.clientX - last[0], dy = e.clientY - last[1]; last = [e.clientX, e.clientY];
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved > 4) { frame.classList.add("dragging"); view.x -= dx * sc; view.y -= dy * sc; setView(); }
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
      frame.classList.remove("dragging");
      if (moved <= 4 && e.type === "pointerup") {
        const hit = document.elementsFromPoint(e.clientX, e.clientY).find((n) => n.closest && n.closest(".booth"));
        if (hit) openSheet(hit.closest(".booth").dataset.code);
      }
    };
    frame.addEventListener("pointerup", end); frame.addEventListener("pointercancel", end);
    frame.addEventListener("wheel", (e) => { e.preventDefault(); const [cx, cy] = toSvg(e.clientX, e.clientY); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, cx, cy); }, { passive: false });
    s.addEventListener("keydown", (e) => { const g = e.target.closest && e.target.closest(".booth"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); openSheet(g.dataset.code); } });
    $("zoom-in").addEventListener("click", () => zoom(1.4));
    $("zoom-out").addEventListener("click", () => zoom(1 / 1.4));
    $("zoom-reset").addEventListener("click", fitView);
  }

  // ---------- booth detail sheet ----------
  let lastFocus = null;
  function openSheet(code) {
    const b = state.byCode.get(code); if (!b) return;
    lastFocus = document.activeElement;
    state.focus = code; paintMap();
    $("sheet-kicker").textContent = `Booth ${b.booth} · ${b.sector}${b.area ? " · " + b.area : ""}`;
    $("sheet-title").textContent = b.name;
    const body = $("sheet-body"); body.replaceChildren();

    const facts = el("dl", "facts");
    const fact = (k, v) => { if (v) facts.append(el("dt", null, k), el("dd", null, v)); };
    (b.galleries.length > 1 ? b.galleries : [b]).forEach((g) => fact(b.galleries.length > 1 ? g.name : "From", g.city ? g.city + (g.country && g.country !== g.city ? ", " + g.country : "") : "City not listed"));
    fact("Type", b.type);
    fact(b.sector === state.fair.sectors[0].name ? "Kabinett" : "Showing", b.sector === state.fair.sectors[0].name ? (b.kabinett ? b.artists || "Yes" : "") : b.artists);
    if (b.sector === state.fair.sectors[0].name && !b.kabinett) fact("Artists", b.artists);
    body.append(facts);

    const links = b.galleries.filter((g) => safeUrl(g.url));
    if (links.length) {
      const p = el("p"); p.style.margin = "0";
      links.forEach((g, i) => { const a = el("a", null, (links.length > 1 ? g.name + " website" : "Gallery website") + " ↗"); a.href = safeUrl(g.url); a.target = "_blank"; a.rel = "noopener"; if (i) p.append(" · "); p.append(a); });
      body.append(p);
    }

    body.append(el("h3", null, "Lists"));
    const lt = el("div", "lists-toggle");
    state.store.lists.forEach((l) => {
      const on = l.codes.includes(code);
      const btn = el("button", "btn" + (on ? " on" : ""), (on ? "✓ " : "+ ") + l.name); btn.type = "button"; btn.setAttribute("aria-pressed", String(on));
      btn.addEventListener("click", () => { const i = l.codes.indexOf(code); if (i >= 0) l.codes.splice(i, 1); else l.codes.push(code); saveStore(); renderAll(); openSheet(code); });
      lt.append(btn);
    });
    body.append(lt);

    body.append(el("h3", null, "Notes"));
    const mineNotes = window.afgNotes ? window.afgNotes.forBooth(code) : [];
    if (mineNotes.length) {
      const nl = el("div", "near");
      mineNotes.slice(0, 3).forEach((n) => {
        const btn = el("button"); btn.type = "button"; btn.style.gridTemplateColumns = "1fr auto";
        const txt = n.text ? (n.text.length > 90 ? n.text.slice(0, 89) + "…" : n.text) : window.afgNotes.summary(n);
        btn.append(el("span", null, txt), el("small", null, window.afgNotes.summary(n)));
        btn.addEventListener("click", () => { closeSheet(); setTab("notes"); window.afgNotes.show(code); });
        nl.append(btn);
      });
      if (mineNotes.length > 3) nl.append(el("small", null, `and ${mineNotes.length - 3} more`));
      body.append(nl);
    }
    const addNote = el("button", "btn", "Add a note"); addNote.type = "button";
    addNote.addEventListener("click", () => { closeSheet(); setTab("notes"); window.afgNotes && window.afgNotes.compose(code); });
    body.append(addNote);

    const toMap = el("button", "btn", "Show on map"); toMap.type = "button";
    toMap.addEventListener("click", () => { closeSheet(); setTab("map"); centerOn(b); });
    body.append(toMap);

    body.append(el("h3", null, "Closest booths"));
    const near = el("div", "near");
    state.fair.booths.filter((o) => o.booth !== code).map((o) => [o, gap(b, o)]).sort((x, y) => x[1] - y[1]).slice(0, 8).forEach(([o, d]) => {
      const btn = el("button"); btn.type = "button";
      const c = el("span", "code", o.booth); c.style.background = state.sectorColor[o.sector];
      const mid = el("span"); mid.append(el("span", "row-name", o.name), el("small", null, metaLine(o)));
      btn.append(c, mid, el("small", null, nearLabel(d)));
      btn.addEventListener("click", () => openSheet(o.booth));
      near.append(btn);
    });
    body.append(near);

    $("sheet").hidden = false; $("sheet-backdrop").hidden = false;
    $("sheet-close").focus();
  }
  function closeSheet() {
    $("sheet").hidden = true; $("sheet-backdrop").hidden = true; state.focus = null; paintMap();
    if (lastFocus && lastFocus.focus && document.contains(lastFocus)) lastFocus.focus();
  }

  // ---------- lists view ----------
  function renderLists() {
    const pick = $("list-pick"); pick.replaceChildren();
    state.store.lists.forEach((l) => pick.append(new Option(`${l.name} (${l.codes.length})`, l.id)));
    pick.value = state.store.active;
    $("list-count").textContent = active().codes.length;
    $("list-delete").disabled = state.store.lists.length < 2;
    const signed = window.afgSync && window.afgSync.signedIn();
    $("list-share").textContent = signed ? (active().share ? "Copy live link" : "Share live link") : "Copy share link";
    $("list-unshare").hidden = !(signed && active().share);
    const box = $("list-items"); box.replaceChildren();
    const r = route(active().codes);
    if (!r.length) { box.append(el("p", "empty", "Nothing here yet. Tap + next to any booth to add it. The list sorts itself into a walking route.")); return; }
    const done = r.filter((b) => active().done[b.booth]).length;
    box.append(el("p", "result-line", `${r.length} stops in walking order · ${done} visited`));
    r.forEach((b, i) => {
      if (i) { const d = gap(r[i - 1], b); box.append(el("div", "walk-gap", d < 3 ? "next door" : d < 22 ? "across the aisle" : d < 120 ? "short walk" : "longer walk")); }
      const l = active();
      const stop = el("div", "stop" + (l.done[b.booth] ? " done" : ""));
      const top = el("div", "stop-top");
      const n = el("span", "stop-n", String(i + 1));
      const code = el("span", "code", b.booth); code.style.background = state.sectorColor[b.sector];
      const main = el("button", "row-main"); main.type = "button";
      main.append(el("span", "row-name", b.name), el("span", "row-meta", metaLine(b)));
      main.addEventListener("click", () => openSheet(b.booth));
      const chk = el("label", "check"); const cb = el("input"); cb.type = "checkbox"; cb.checked = !!l.done[b.booth];
      cb.addEventListener("change", () => { if (cb.checked) l.done[b.booth] = true; else delete l.done[b.booth]; saveStore(); renderLists(); });
      chk.append(cb, "Visited");
      top.append(n, code, main, chk);
      const note = el("textarea"); note.placeholder = "Notes: who you met, what you saw"; note.value = l.notes[b.booth] || "";
      note.setAttribute("aria-label", "Notes for " + b.name);
      note.addEventListener("change", () => { const v = note.value.trim(); if (v) l.notes[b.booth] = v; else delete l.notes[b.booth]; saveStore(); });
      const rm = el("button", "btn", "Remove"); rm.type = "button"; rm.style.justifySelf = "start";
      rm.addEventListener("click", () => toggle(b.booth));
      stop.append(top, note, rm);
      box.append(stop);
    });
  }

  function listStatus(t) { $("list-status").textContent = t; }
  function wireLists() {
    let naming = null;
    $("list-pick").addEventListener("change", (e) => { state.store.active = e.target.value; saveStore(); renderAll(); });
    const askName = (mode, value) => { naming = mode; $("delete-form").hidden = true; $("name-form").hidden = false; $("name-input").value = value; $("name-input").focus(); $("name-input").select(); };
    $("list-new").addEventListener("click", () => askName("new", "Second pass"));
    $("list-rename").addEventListener("click", () => askName("rename", active().name));
    $("name-cancel").addEventListener("click", () => { $("name-form").hidden = true; });
    const saveName = () => {
      const v = $("name-input").value.trim().slice(0, 60); if (!v) return;
      if (naming === "new") { const l = newList(v); state.store.lists.push(l); state.store.active = l.id; listStatus(`Made "${v}". It's now the list + adds to.`); }
      else { active().name = v; listStatus("Renamed."); }
      $("name-form").hidden = true; saveStore(); renderAll();
    };
    $("name-save").addEventListener("click", saveName);
    $("name-input").addEventListener("keydown", (e) => { if (e.key === "Enter") saveName(); if (e.key === "Escape") $("name-form").hidden = true; });
    $("list-delete").addEventListener("click", () => { $("name-form").hidden = true; $("delete-form").hidden = false; });
    $("delete-no").addEventListener("click", () => { $("delete-form").hidden = true; });
    $("delete-yes").addEventListener("click", () => {
      const name = active().name;
      state.store.lists = state.store.lists.filter((l) => l.id !== state.store.active);
      state.store.active = state.store.lists[0].id; $("delete-form").hidden = true; saveStore(); renderAll(); listStatus(`Deleted "${name}".`);
    });
    $("list-share").addEventListener("click", async () => {
      const l = active(); if (!l.codes.length) { listStatus("Add some booths first."); return; }
      if (window.afgSync && window.afgSync.signedIn()) {
        listStatus("Making a live link…");
        const live = await window.afgSync.shareList(l);
        if (!live) { listStatus("Couldn't make the link. Check your connection and try again."); return; }
        renderLists();
        try { await navigator.clipboard.writeText(live); listStatus("Live link copied. Anyone with it can see this list and its notes, photos and recordings, read-only. It updates as you go."); }
        catch (e) { listStatus(live); }
        return;
      }
      const url = location.origin + location.pathname + "?fair=" + encodeURIComponent(state.fair.id) + "#list=" + encodeURIComponent(l.name) + "&b=" + l.codes.join(",");
      try { await navigator.clipboard.writeText(url); listStatus("Link copied. It shares the booths, not your notes."); }
      catch (e) { listStatus(url); }
    });
    $("list-unshare").addEventListener("click", async () => {
      await window.afgSync.stopSharing(active()); renderLists(); listStatus("Sharing is off. The old link no longer works.");
    });
    $("list-export").addEventListener("click", () => {
      const l = active();
      const data = { fair: state.fair.id, list: l.name, booths: route(l.codes).map((b) => ({ booth: b.booth, name: b.name, city: b.city, type: b.type, visited: !!l.done[b.booth], note: l.notes[b.booth] || "" })) };
      const a = el("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }));
      a.download = (state.fair.id + "-" + l.name).replace(/[^\w-]+/g, "-").toLowerCase() + ".json"; document.body.append(a); a.click(); a.remove();
      listStatus("Downloaded. Import it on another device to carry your list and notes over.");
    });
    $("list-import").addEventListener("change", async (e) => {
      const f = e.target.files[0]; e.target.value = ""; if (!f) return;
      try {
        const d = JSON.parse(await f.text());
        const rows = Array.isArray(d) ? d.map((x) => typeof x === "string" ? { booth: x } : x) : d.booths || [];
        const l = newList(String(d.list || f.name.replace(/\.json$/, "")).slice(0, 60));
        rows.forEach((r) => { if (state.byCode.has(r.booth) && !l.codes.includes(r.booth)) { l.codes.push(r.booth); if (r.note) l.notes[r.booth] = String(r.note); if (r.visited) l.done[r.booth] = true; } });
        if (!l.codes.length) { listStatus("That file has no booths from this fair."); return; }
        state.store.lists.push(l); state.store.active = l.id; saveStore(); renderAll(); listStatus(`Imported "${l.name}" with ${l.codes.length} booths.`);
      } catch (err) { listStatus("Couldn't read that file. It should be a list downloaded from this page."); }
    });
  }

  function takeSharedList() {
    const m = /#list=([^&]*)&b=([A-Za-z0-9,]*)/.exec(location.hash); if (!m) return false;
    const name = decodeURIComponent(m[1]).slice(0, 60) || "Shared list";
    const codes = [...new Set(m[2].split(",").filter((c) => state.byCode.has(c)))];
    history.replaceState(null, "", location.pathname + location.search);
    if (!codes.length) return false;
    const same = state.store.lists.find((l) => l.name === name && l.codes.join() === codes.join());
    if (same) state.store.active = same.id;
    else { const l = newList(name); l.codes = codes; state.store.lists.push(l); state.store.active = l.id; }
    saveStore(); listStatus(`Opened shared list "${name}" (${codes.length} booths).`);
    return true;
  }

  // ---------- tabs and controls ----------
  function setTab(t) {
    state.tab = t;
    ["booths", "map", "lists", "notes"].forEach((k) => { $("tab-" + k).setAttribute("aria-selected", String(k === t)); $("view-" + k).hidden = k !== t; });
    $("controls").hidden = t === "lists" || t === "notes";
    if (t === "map") paintMap();
  }
  function renderAll() { renderBooths(); paintMap(); renderLists(); }

  function wireControls() {
    ["booths", "map", "lists", "notes"].forEach((k) => $("tab-" + k).addEventListener("click", () => setTab(k)));
    $("q").addEventListener("input", (e) => { state.q = e.target.value; renderBooths(); paintMap(); });
    $("sort").addEventListener("change", (e) => { state.sort = e.target.value; renderBooths(); });
    $("f-type").addEventListener("change", (e) => { state.type = e.target.value; renderBooths(); paintMap(); });
    $("f-region").addEventListener("change", (e) => { state.region = e.target.value; renderBooths(); paintMap(); });
    $("f-mine").addEventListener("change", (e) => { state.mine = e.target.checked; renderBooths(); paintMap(); });
    $("sheet-close").addEventListener("click", closeSheet);
    $("sheet-backdrop").addEventListener("click", closeSheet);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("sheet").hidden) closeSheet(); });
  }

  function setupFilters() {
    const f = state.fair;
    state.sectors = new Set(f.sectors.map((s) => s.name));
    const chips = $("sector-chips"); chips.replaceChildren();
    const legend = $("legend"); legend.replaceChildren();
    f.sectors.forEach((s) => {
      state.sectorColor[s.name] = s.color;
      const n = f.booths.filter((b) => b.sector === s.name).length;
      const b = el("button"); b.type = "button"; b.setAttribute("aria-pressed", "true"); if (s.about) b.title = s.about;
      const sw = el("span", "swatch"); sw.style.background = s.color; b.append(sw, `${s.name} ${n}`);
      b.addEventListener("click", () => {
        const on = state.sectors.has(s.name);
        if (on && state.sectors.size === 1) { state.sectors = new Set(f.sectors.map((x) => x.name)); chips.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", "true")); }
        else { if (on) state.sectors.delete(s.name); else state.sectors.add(s.name); b.setAttribute("aria-pressed", String(!on)); }
        renderBooths(); paintMap();
      });
      chips.append(b);
      const lg = el("span"); const sw2 = el("span", "swatch"); sw2.style.background = s.color; lg.append(sw2, s.name); legend.append(lg);
    });
    if (f.booths.some((b) => b.kabinett)) { const lg = el("span"); const sw = el("span", "swatch"); sw.style.background = "#f2b44c"; lg.append(sw, "Kabinett corner"); legend.append(lg); }
    const fill = (sel, values, label) => { sel.replaceChildren(new Option(label, "")); values.forEach((v) => sel.append(new Option(`${v} (${f.booths.filter((b) => b.type === v || b.region === v).length})`, v))); };
    const types = (f.types && f.types.length ? f.types : [...new Set(f.booths.map((b) => b.type))]).filter((t) => f.booths.some((b) => b.type === t));
    fill($("f-type"), types, "All gallery types");
    fill($("f-region"), [...new Set(f.booths.map((b) => b.region).filter(Boolean))].sort(), "All regions");
  }

  // ---------- load ----------
  async function loadFair(id, index) {
    const res = await fetch("fairs/" + encodeURIComponent(id) + ".json");
    if (!res.ok) throw new Error("fair " + id + " not found");
    const f = await res.json();
    state.index = index; state.fair = f; state.byCode = new Map(f.booths.map((b) => [b.booth, b]));
    document.title = f.name + " · Art Fair Guide";
    $("fair-name").textContent = f.name;
    $("fair-meta").textContent = [f.dates, f.venue].filter(Boolean).join(" · ");
    const note = $("fair-note"); note.replaceChildren(f.note || "");
    [["floorplan", "Official floor plan"], ["exhibitors", "Official exhibitor list"]].forEach(([k, label]) => {
      const u = safeUrl((f.links || {})[k]); if (!u) return; const a = el("a", null, label); a.href = u; a.target = "_blank"; a.rel = "noopener"; note.append(" ", a, ".");
    });
    const repo = safeUrl(index && index.repo); const rl = $("repo-link"); if (repo) rl.href = repo; else rl.hidden = true;
    setupFilters(); loadStore(); buildMap();
    if (window.afgNotes) await window.afgNotes.load(f);
    const shared = takeSharedList();
    renderAll(); setTab(shared ? "lists" : state.tab);
    if (window.afgSync) window.afgSync.fairLoaded(f);
  }

  window.afg = {
    state, openSheet, setTab, route, metaLine, active,
    refresh() { renderBooths(); $("note-count").textContent = window.afgNotes ? window.afgNotes.total() : 0; },
    saveLists() { saveStore(); renderAll(); },
    applyLists(lists) { // from cloud sync: replace lists without echoing the change back
      if (!lists.length) lists = [newList("My list")];
      state.store.lists = lists;
      if (!lists.some((l) => l.id === state.store.active)) state.store.active = lists[0].id;
      saveStore(true); renderAll();
    },
  };

  async function start() {
    wireControls(); wireMap(); wireLists();
    try {
      const idx = await (await fetch("fairs/index.json")).json();
      const fairs = idx.fairs || [];
      if (!fairs.length) throw new Error("no fairs");
      const want = new URLSearchParams(location.search).get("fair");
      const pick = $("fair-pick");
      fairs.forEach((x) => pick.append(new Option(x.name, x.id)));
      pick.hidden = fairs.length < 2;
      const id = fairs.some((x) => x.id === want) ? want : fairs[fairs.length - 1].id;
      pick.value = id;
      pick.addEventListener("change", () => { const u = new URL(location.href); u.searchParams.set("fair", pick.value); u.hash = ""; history.replaceState(null, "", u); loadFair(pick.value, idx); });
      await loadFair(id, idx);
      const view = new URLSearchParams(location.search).get("view");
      if (view) {
        if (window.afgSync) window.afgSync.renderShared(view, window.afg);
        else $("booth-list").replaceChildren(el("p", "empty", "Shared links need cloud sync, which isn't set up on this copy of the guide."));
      }
    } catch (e) {
      $("booth-list").replaceChildren(el("p", "empty", "Couldn't load the fair data. If you opened index.html straight from your computer, run a local server instead (see the README)."));
    }
  }
  start();
})();
