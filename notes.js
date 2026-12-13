/* Notes: text, voice recordings and photos, saved in this browser (IndexedDB). Nothing is uploaded. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const DB_NAME = "afg-notes", STORE = "notes", MAX_REC_SECONDS = 300, MAX_IMAGE_EDGE = 1600;

  let fair = null, notes = [], filterBooth = "", pending = [], recorder = null, recTimer = null, urls = [];
  let dbPromise = null, available = true;

  // ---------- database ----------
  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        if (!("indexedDB" in window)) { reject(new Error("no indexedDB")); return; }
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => { const s = req.result.createObjectStore(STORE, { keyPath: "id" }); s.createIndex("fair", "fair"); };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }
  async function run(mode, fn) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode); const req = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error); t.onabort = () => reject(t.error);
    });
  }
  const getAll = (fairId) => run("readonly", (s) => s.index("fair").getAll(fairId));
  const put = (note) => run("readwrite", (s) => s.put(note));
  const remove = (id) => run("readwrite", (s) => s.delete(id));

  // ---------- helpers ----------
  const api = () => window.afg;
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function status(t) { $("note-status").textContent = t; }
  function when(ts) {
    const d = new Date(ts);
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) + ", " + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  function objectUrl(blob) { const u = URL.createObjectURL(blob); urls.push(u); return u; }
  function freeUrls() { urls.forEach((u) => URL.revokeObjectURL(u)); urls = []; }
  function summary(n) {
    const a = n.attachments.filter((x) => x.kind === "audio").length, p = n.attachments.filter((x) => x.kind === "image").length;
    return [a ? (a === 1 ? "1 recording" : a + " recordings") : "", p ? (p === 1 ? "1 photo" : p + " photos") : ""].filter(Boolean).join(", ");
  }
  function boothName(code) { const b = code && api().state.byCode.get(code); return b ? `${b.booth} ${b.name}` : ""; }

  async function shrinkImage(file) {
    try {
      const bmp = await createImageBitmap(file);
      const k = Math.min(1, MAX_IMAGE_EDGE / Math.max(bmp.width, bmp.height));
      if (k === 1 && file.size < 1.5e6) { bmp.close && bmp.close(); return file; }
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close && bmp.close();
      return await new Promise((res) => c.toBlob((b) => res(b || file), "image/jpeg", 0.85));
    } catch (e) { return file; } // a format the browser can't decode (e.g. HEIC on some browsers): keep the original
  }

  // ---------- composer ----------
  function fillBoothPicker() {
    const pick = $("note-booth"), filt = $("note-filter"), keep = pick.value;
    pick.replaceChildren(new Option("Not about a booth", ""));
    filt.replaceChildren(new Option("All notes", ""));
    const booths = fair.booths.slice().sort((a, b) => a.booth.localeCompare(b.booth, undefined, { numeric: true }));
    booths.forEach((b) => pick.append(new Option(`${b.booth} ${b.name}`, b.booth)));
    pick.value = keep && fair.booths.some((b) => b.booth === keep) ? keep : "";
    const withNotes = [...new Set(notes.map((n) => n.booth).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    withNotes.forEach((c) => filt.append(new Option(boothName(c), c)));
    filt.value = withNotes.includes(filterBooth) ? filterBooth : "";
    filterBooth = filt.value;
  }

  function renderPending() {
    const box = $("note-pending"); box.replaceChildren();
    pending.forEach((att, i) => {
      const item = el("div", "att");
      if (att.kind === "image") { const img = el("img"); img.src = objectUrl(att.blob); img.alt = "Photo to attach"; item.append(img); }
      else { const au = el("audio"); au.controls = true; au.src = objectUrl(att.blob); item.append(au); }
      const x = el("button", "att-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Remove this " + (att.kind === "image" ? "photo" : "recording"));
      x.addEventListener("click", () => { pending.splice(i, 1); renderPending(); });
      item.append(x); box.append(item);
    });
    box.hidden = !pending.length;
  }

  async function toggleRecording() {
    const btn = $("note-rec");
    if (recorder) { recorder.stop(); return; }
    if (!navigator.mediaDevices || !window.MediaRecorder) { status("This browser can't record audio."); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { status("Microphone not allowed. Allow it in your browser's site settings to record."); return; }
    const type = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg"].find((t) => MediaRecorder.isTypeSupported(t)) || "";
    const chunks = [];
    recorder = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop()); clearInterval(recTimer);
      const blob = new Blob(chunks, { type: recorder.mimeType || type || "audio/webm" });
      recorder = null; btn.textContent = "Record audio"; btn.classList.remove("recording");
      if (blob.size) { pending.push({ kind: "audio", type: blob.type, blob }); renderPending(); status("Recording added. Save the note to keep it."); }
    };
    recorder.start();
    const started = Date.now(); btn.classList.add("recording");
    const tick = () => { const s = Math.floor((Date.now() - started) / 1000); btn.textContent = `Stop ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; if (s >= MAX_REC_SECONDS && recorder) recorder.stop(); };
    tick(); recTimer = setInterval(tick, 500);
    status("Recording. Tap Stop when you're done.");
  }

  async function addPhotos(files) {
    for (const f of files) {
      if (!f.type.startsWith("image/")) continue;
      const blob = await shrinkImage(f);
      pending.push({ kind: "image", type: blob.type || f.type, blob });
    }
    renderPending();
  }

  async function save() {
    const text = $("note-text").value.trim();
    if (recorder) { status("Stop the recording first."); return; }
    if (!text && !pending.length) { status("Write something, record audio or add a photo first."); return; }
    const note = { id: "n" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), fair: fair.id, booth: $("note-booth").value || null, text, created: Date.now(), attachments: pending.slice() };
    try {
      await put(note);
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    } catch (e) { status("Couldn't save. The browser may be out of space, or in a private window."); return; }
    notes.unshift(note); pending = []; $("note-text").value = ""; renderPending();
    if (window.afgSync) window.afgSync.notePut(note.id);
    status("Saved on this device.");
    afterChange();
  }

  // ---------- list ----------
  function renderList() {
    freeUrls(); renderPending();
    const box = $("note-list"); box.replaceChildren();
    const shown = notes.filter((n) => !filterBooth || n.booth === filterBooth);
    $("note-count-line").textContent = notes.length ? `${shown.length} ${shown.length === 1 ? "note" : "notes"}${filterBooth ? " for this booth" : ""}` : "";
    if (!shown.length) { box.append(el("p", "empty", notes.length ? "No notes for this booth yet." : "No notes yet. Write one above, record a voice note, or add a photo.")); return; }
    shown.forEach((n) => {
      const card = el("article", "note");
      const top = el("div", "note-top");
      if (n.booth && api().state.byCode.get(n.booth)) {
        const b = api().state.byCode.get(n.booth);
        const chip = el("button", "note-booth"); chip.type = "button";
        const code = el("span", "code", b.booth); code.style.background = api().state.sectorColor[b.sector];
        chip.append(code, el("span", null, b.name));
        chip.addEventListener("click", () => api().openSheet(b.booth));
        top.append(chip);
      } else top.append(el("span", "note-loose", "General note"));
      top.append(el("time", "note-time", when(n.created)));
      card.append(top);
      if (n.text) card.append(el("p", "note-text", n.text));
      const audio = n.attachments.filter((a) => a.kind === "audio"), imgs = n.attachments.filter((a) => a.kind === "image");
      audio.forEach((a) => { const au = el("audio"); au.controls = true; au.preload = "metadata"; au.src = objectUrl(a.blob); card.append(au); });
      if (imgs.length) {
        const g = el("div", "note-photos");
        imgs.forEach((a, i) => {
          const b = el("button", "photo"); b.type = "button"; b.setAttribute("aria-label", "Open photo " + (i + 1));
          const img = el("img"); img.src = objectUrl(a.blob); img.alt = ""; img.loading = "lazy"; b.append(img);
          b.addEventListener("click", () => openPhoto(img.src)); g.append(b);
        });
        card.append(g);
      }
      const actions = el("div", "note-actions");
      const del = el("button", "btn danger small", "Delete"); del.type = "button";
      del.addEventListener("click", () => {
        actions.replaceChildren(el("span", "status", "Delete this note? This can't be undone."));
        const yes = el("button", "btn danger small", "Delete"); yes.type = "button";
        const no = el("button", "btn small", "Keep"); no.type = "button";
        yes.addEventListener("click", async () => { try { await remove(n.id); notes = notes.filter((x) => x.id !== n.id); if (window.afgSync) window.afgSync.noteDeleted(n.id); afterChange(); } catch (e) { status("Couldn't delete it."); } });
        no.addEventListener("click", renderList);
        actions.append(yes, no);
      });
      actions.append(del); card.append(actions);
      box.append(card);
    });
  }

  function openPhoto(src) {
    const v = $("photo-view"); $("photo-img").src = src; v.hidden = false; $("photo-close").focus();
  }

  function afterChange() { fillBoothPicker(); renderList(); if (api().refresh) api().refresh(); }

  // ---------- backup ----------
  const toDataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
  async function backup() {
    if (!notes.length) { status("No notes to back up yet."); return; }
    status("Preparing backup…");
    const out = { app: "art-fair-guide-notes", version: 1, fair: fair.id, exported: new Date().toISOString(), notes: [] };
    for (const n of notes) {
      const atts = []; for (const a of n.attachments) atts.push({ kind: a.kind, type: a.type, data: await toDataUrl(a.blob) });
      out.notes.push({ id: n.id, booth: n.booth, boothName: boothName(n.booth), text: n.text, created: n.created, attachments: atts });
    }
    const a = el("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: "application/json" }));
    a.download = fair.id + "-notes.json"; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    status("Backup downloaded, with recordings and photos. Restore it here or on another device.");
  }
  async function restore(file) {
    try {
      const d = JSON.parse(await file.text());
      if (d.app !== "art-fair-guide-notes" || !Array.isArray(d.notes)) throw new Error("not a notes backup");
      if (d.fair !== fair.id) { status("That backup is for a different fair. Switch to it first."); return; }
      const have = new Set(notes.map((n) => n.id)); let added = 0;
      for (const n of d.notes) {
        if (!n.id || have.has(n.id)) continue;
        const atts = [];
        for (const a of n.attachments || []) {
          if (!/^data:(image|audio)\//.test(a.data || "")) continue;
          atts.push({ kind: a.kind === "audio" ? "audio" : "image", type: a.type, blob: await (await fetch(a.data)).blob() });
        }
        const note = { id: String(n.id), fair: fair.id, booth: api().state.byCode.has(n.booth) ? n.booth : null, text: String(n.text || ""), created: Number(n.created) || Date.now(), attachments: atts };
        await put(note); notes.push(note); added++;
        if (window.afgSync) window.afgSync.notePut(note.id);
      }
      notes.sort((a, b) => b.created - a.created);
      afterChange(); status(added ? `Restored ${added} ${added === 1 ? "note" : "notes"}.` : "Those notes are already here.");
    } catch (e) { status("Couldn't read that file. It should be a notes backup from this page."); }
  }

  // ---------- hooks used by app.js ----------
  window.afgNotes = {
    async load(f) {
      fair = f; filterBooth = ""; pending = []; $("note-booth").replaceChildren();
      try { notes = (await getAll(f.id)).sort((a, b) => b.created - a.created); available = true; }
      catch (e) { notes = []; available = false; }
      $("note-unavailable").hidden = available; $("note-composer").hidden = !available;
      fillBoothPicker(); renderList(); if (api().refresh) api().refresh();
    },
    total() { return notes.length; },
    all() { return notes.slice(); },
    get(id) { return notes.find((n) => n.id === id) || null; },
    async putLocal(note) { await put(note); },
    async removeLocal(id) { await remove(id); notes = notes.filter((n) => n.id !== id); afterChange(); },
    async addRemote(note) { if (notes.some((n) => n.id === note.id)) return; await put(note); notes.push(note); notes.sort((a, b) => b.created - a.created); afterChange(); },
    count(code) { return notes.filter((n) => n.booth === code).length; },
    forBooth(code) { return notes.filter((n) => n.booth === code); },
    summary,
    compose(code) {
      $("note-booth").value = code || ""; filterBooth = code && notes.some((n) => n.booth === code) ? code : "";
      $("note-filter").value = filterBooth; renderList(); status("");
      setTimeout(() => $("note-text").focus(), 50);
    },
    show(code) { filterBooth = code || ""; fillBoothPicker(); renderList(); },
  };

  // ---------- wiring ----------
  document.addEventListener("DOMContentLoaded", () => {
    $("note-save").addEventListener("click", save);
    $("note-rec").addEventListener("click", toggleRecording);
    $("note-photo").addEventListener("change", (e) => { const files = [...e.target.files]; e.target.value = ""; addPhotos(files); });
    $("note-filter").addEventListener("change", (e) => { filterBooth = e.target.value; renderList(); });
    $("note-backup").addEventListener("click", backup);
    $("note-restore").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) restore(f); });
    const closePhoto = () => { $("photo-view").hidden = true; $("photo-img").removeAttribute("src"); };
    $("photo-close").addEventListener("click", closePhoto);
    $("photo-view").addEventListener("click", (e) => { if (e.target.id === "photo-view") closePhoto(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("photo-view").hidden) closePhoto(); });
  });
})();
