/* Optional cloud sync with Supabase: email sign-in, lists and notes (with photos and recordings) on every device,
   and read-only live share links. Turned on only when config.js has a project for this site's address.
   Without it, the app works exactly as before: everything stays on the device. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const cfg = window.AFG_CONFIG || {};
  const host = location.hostname;
  const enabled = !!(cfg.supabaseUrl && cfg.supabaseKey && window.supabase && (!cfg.hosts || cfg.hosts.includes(host)));
  if (!enabled) { window.afgSync = null; return; }

  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const BUCKET = "note-media";
  let user = null, fair = null, timer = null, lastSynced = null;

  // ---------- small storage helpers ----------
  const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };
  const qKey = () => `afg:sync:queue:${user.id}:${fair.id}`;
  const snapKey = () => `afg:sync:snap:${user.id}:${fair.id}`;
  const queue = () => lsGet(qKey(), { lists: {}, notes: {}, gone: {} });
  const listJson = (l) => JSON.stringify([l.name, l.codes, l.notes, l.done, l.share || null]);

  // ---------- account bar ----------
  function status(text) { const s = $("sync-status"); if (s) s.textContent = text; }
  function renderBar() {
    const bar = $("sync-bar"); if (!bar) return;
    bar.hidden = false;
    $("sync-in").hidden = !!user; $("sync-out").hidden = !user;
    if (user) $("sync-who").textContent = user.email || "Signed in";
    if (user && lastSynced) status("Synced " + new Date(lastSynced).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
    document.querySelectorAll(".needs-sync").forEach((e) => { e.hidden = !user; });
    document.querySelectorAll(".no-sync").forEach((e) => { e.hidden = !!user; });
  }
  function wireBar() {
    const msg = (t) => { $("sync-msg").textContent = t; };
    const creds = () => ({ email: $("sync-email").value.trim(), password: $("sync-pass").value });
    const okEmail = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
    const redirect = () => location.origin + location.pathname + (fair ? "?fair=" + encodeURIComponent(fair.id) : "");
    const busy = (on) => { ["sync-signin", "sync-signup", "sync-send", "sync-forgot"].forEach((id) => { $(id).disabled = on; }); };
    const friendly = (e) => /invalid login/i.test(e.message) ? "That email and password don't match. Try again, or use Forgot password."
      : /not confirmed/i.test(e.message) ? "Confirm your email first: open the link we sent when you created the account."
      : /rate|too many/i.test(e.message) ? "Too many emails just now. Wait a few minutes and try again."
      : /already registered/i.test(e.message) ? "There's already an account for this email. Sign in instead."
      : e.message;

    $("sync-open").addEventListener("click", () => { $("sync-form").hidden = false; $("sync-open").hidden = true; $("sync-email").focus(); });
    $("sync-cancel").addEventListener("click", () => { $("sync-form").hidden = true; $("sync-open").hidden = false; msg(""); });

    $("sync-form").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const { email, password } = creds();
      if (!okEmail(email)) { msg("Enter your email address."); return; }
      if (!password) { msg("Enter your password, or use the email link."); return; }
      busy(true); msg("Signing in…");
      const { error } = await sb.auth.signInWithPassword({ email, password });
      busy(false); msg(error ? friendly(error) : "");
    });
    $("sync-signup").addEventListener("click", async () => {
      const { email, password } = creds();
      if (!okEmail(email)) { msg("Enter your email address."); return; }
      if (password.length < 8) { msg("Pick a password of at least 8 characters."); return; }
      busy(true); msg("Creating your account…");
      const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: redirect() } });
      busy(false);
      if (error) { msg(friendly(error)); return; }
      msg(data.session ? "" : "Account made. Open the confirmation email once; after that, sign in with your password on any device.");
    });
    $("sync-send").addEventListener("click", async () => {
      const { email } = creds();
      if (!okEmail(email)) { msg("Enter your email address."); return; }
      busy(true); msg("Sending…");
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect() } });
      busy(false); msg(error ? friendly(error) : "Check your email and open the link on this device.");
    });
    $("sync-forgot").addEventListener("click", async () => {
      const { email } = creds();
      if (!okEmail(email)) { msg("Enter your email address first."); return; }
      busy(true); msg("Sending…");
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: redirect() });
      busy(false); msg(error ? friendly(error) : "Check your email for a link to choose a new password.");
    });
    $("sync-reset").addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const pw = $("sync-newpass").value;
      if (pw.length < 8) { $("sync-reset-msg").textContent = "At least 8 characters."; return; }
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) { $("sync-reset-msg").textContent = friendly(error); return; }
      $("sync-reset").hidden = true; $("sync-newpass").value = ""; status("Password saved.");
    });
    $("sync-signout").addEventListener("click", async () => { await sb.auth.signOut(); });
  }

  // ---------- change tracking (called by app.js and notes.js) ----------
  function listsChanged(store) {
    if (!user || !fair) return;
    const snap = lsGet(snapKey(), {}), q = queue();
    const ids = new Set(store.lists.map((l) => l.id));
    store.lists.forEach((l) => { const j = listJson(l); if (!snap[l.id] || snap[l.id].json !== j) q.lists[l.id] = Date.now(); });
    Object.keys(snap).forEach((id) => { if (!ids.has(id) && !snap[id].deleted) q.lists[id] = Date.now(); });
    lsSet(qKey(), q); soon();
  }
  function notePut(id) { if (!user || !fair) return; const q = queue(); q.notes[id] = Date.now(); delete q.gone[id]; lsSet(qKey(), q); soon(); }
  function noteDeleted(id) { if (!user || !fair) return; const q = queue(); q.gone[id] = Date.now(); delete q.notes[id]; lsSet(qKey(), q); soon(); }
  function soon() { clearTimeout(timer); status("Saving…"); timer = setTimeout(() => run(), 1200); }

  // ---------- push local changes ----------
  async function pushLists() {
    const q = queue(), snap = lsGet(snapKey(), {}), store = window.afg.state.store;
    for (const id of Object.keys(q.lists)) {
      const l = store.lists.find((x) => x.id === id);
      const row = l
        ? { id, fair: fair.id, name: l.name, codes: l.codes, notes: l.notes, done: l.done, share_token: l.share || null, deleted: false, updated_at: new Date().toISOString() }
        : { id, fair: fair.id, name: (snap[id] && snap[id].name) || "Deleted list", codes: [], deleted: true, share_token: null, updated_at: new Date().toISOString() };
      const { error } = await sb.from("lists").upsert(row, { onConflict: "user_id,id" });
      if (error) throw error;
      snap[id] = l ? { json: listJson(l), updated: Date.now(), name: l.name } : { deleted: true, updated: Date.now() };
      delete q.lists[id]; lsSet(qKey(), q); lsSet(snapKey(), snap);
    }
  }
  function ext(type) { return (/(jpeg|jpg)/.test(type) ? "jpg" : /png/.test(type) ? "png" : /webp/.test(type) ? "webp" : /heic/.test(type) ? "heic" : /mp4|aac|m4a/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : /webm/.test(type) ? "webm" : "bin"); }
  async function pushNotes() {
    const q = queue();
    for (const id of Object.keys(q.notes)) {
      const n = window.afgNotes.get(id);
      if (!n) { delete q.notes[id]; lsSet(qKey(), q); continue; }
      let changed = false;
      for (let i = 0; i < n.attachments.length; i++) {
        const a = n.attachments[i];
        if (a.path || !a.blob) continue;
        const path = `${user.id}/${n.id}/${i}-${Math.random().toString(36).slice(2, 8)}.${ext(a.type || a.blob.type)}`;
        const { error } = await sb.storage.from(BUCKET).upload(path, a.blob, { contentType: a.type || a.blob.type || "application/octet-stream", upsert: false });
        if (error) throw error;
        a.path = path; changed = true;
      }
      if (changed) await window.afgNotes.putLocal(n);
      const { error } = await sb.from("notes").upsert({
        id: n.id, fair: fair.id, booth: n.booth, body: n.text || "", created: n.created, deleted: false,
        attachments: n.attachments.map((a) => ({ kind: a.kind, type: a.type, path: a.path })), updated_at: new Date().toISOString(),
      }, { onConflict: "user_id,id" });
      if (error) throw error;
      delete q.notes[id]; lsSet(qKey(), q);
    }
    for (const id of Object.keys(q.gone)) {
      const { error } = await sb.from("notes").update({ deleted: true, attachments: [], updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
      const { data: files } = await sb.storage.from(BUCKET).list(`${user.id}/${id}`);
      if (files && files.length) await sb.storage.from(BUCKET).remove(files.map((f) => `${user.id}/${id}/${f.name}`));
      delete q.gone[id]; lsSet(qKey(), q);
    }
  }

  // ---------- pull from the cloud and merge ----------
  async function pull() {
    const store = window.afg.state.store, snap = lsGet(snapKey(), {}), q = queue();
    const { data: rows, error } = await sb.from("lists").select("id,name,codes,notes,done,share_token,deleted,updated_at").eq("fair", fair.id);
    if (error) throw error;
    let lists = store.lists.slice(), changed = false;
    const live = rows.filter((r) => !r.deleted);
    // A brand-new device starts with an empty "My list"; drop it if the account already has lists.
    if (live.length && lists.length === 1 && !lists[0].codes.length && !snap[lists[0].id] && !live.some((r) => r.id === lists[0].id)) {
      delete q.lists[lists[0].id]; lists = []; changed = true;
    }
    for (const r of rows) {
      const local = lists.find((l) => l.id === r.id);
      const remoteT = Date.parse(r.updated_at), localT = snap[r.id] ? snap[r.id].updated : 0;
      if (q.lists[r.id]) continue; // a local change is waiting to go up; it wins
      if (r.deleted) { if (local && remoteT >= localT) { lists = lists.filter((l) => l !== local); changed = true; } snap[r.id] = { deleted: true, updated: remoteT }; continue; }
      const fresh = { id: r.id, name: r.name, codes: (r.codes || []).filter((c) => window.afg.state.byCode.has(c)), notes: r.notes || {}, done: r.done || {}, share: r.share_token || null };
      if (!local) { lists.push(fresh); changed = true; }
      else if (remoteT > localT && listJson(local) !== listJson(fresh)) { Object.assign(local, fresh); changed = true; }
      snap[r.id] = { json: listJson(fresh), updated: Math.max(remoteT, localT), name: r.name };
    }
    lists.forEach((l) => { if (!rows.some((r) => r.id === l.id)) q.lists[l.id] = Date.now(); });
    lsSet(qKey(), q); lsSet(snapKey(), snap);
    if (changed) window.afg.applyLists(lists);

    const { data: nrows, error: e2 } = await sb.from("notes").select("id,booth,body,created,attachments,deleted").eq("fair", fair.id);
    if (e2) throw e2;
    const have = new Set(window.afgNotes.all().map((n) => n.id));
    for (const r of nrows) {
      if (r.deleted) { if (have.has(r.id) && !q.notes[r.id]) await window.afgNotes.removeLocal(r.id); continue; }
      if (have.has(r.id) || q.gone[r.id]) continue;
      const atts = [];
      for (const a of r.attachments || []) {
        const { data: blob } = await sb.storage.from(BUCKET).download(a.path);
        if (blob) atts.push({ kind: a.kind, type: a.type || blob.type, blob, path: a.path });
      }
      await window.afgNotes.addRemote({ id: r.id, fair: fair.id, booth: r.booth, text: r.body, created: Number(r.created), attachments: atts });
    }
    window.afgNotes.all().forEach((n) => { if (!nrows.some((r) => r.id === n.id) && !q.gone[n.id]) q.notes[n.id] = q.notes[n.id] || Date.now(); });
    lsSet(qKey(), q);
  }

  // One sync at a time; calls made while one is running share a single follow-up run.
  let running = null, followUp = null;
  function run() {
    if (!user || !fair) return Promise.resolve();
    if (!running) { running = syncOnce().finally(() => { running = null; }); return running; }
    if (!followUp) followUp = running.then(() => { followUp = null; return run(); });
    return followUp;
  }
  async function syncOnce() {
    status("Syncing…");
    try {
      await pull(); await pushLists(); await pushNotes();
      lastSynced = Date.now(); renderBar();
    } catch (e) {
      status(navigator.onLine ? "Couldn't sync. Will try again." : "Offline. Changes are saved here and will sync later.");
      console.warn("[afg sync]", e && e.message);
    }
  }

  // ---------- read-only live share links ----------
  function token() { const a = new Uint8Array(18); crypto.getRandomValues(a); return Array.from(a, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, 28); }
  async function shareList(list) {
    if (!user) return null;
    if (!list.share) { list.share = token(); window.afg.saveLists(); }
    const q = queue(); q.lists[list.id] = Date.now(); lsSet(qKey(), q);
    await run();
    if (queue().lists[list.id]) return null; // didn't reach the server
    return location.origin + location.pathname + "?fair=" + encodeURIComponent(fair.id) + "&view=" + list.share;
  }
  async function stopSharing(list) { list.share = null; window.afg.saveLists(); await run(); }

  async function renderShared(tok, A) {
    document.body.replaceChildren(Object.assign(document.createElement("p"), { className: "empty", textContent: "Loading the shared list…", style: "padding:24px" }));
    const { data, error } = await sb.rpc("get_shared_list", { token: tok });
    if (error || !data) { document.body.firstChild.textContent = "This link has been turned off, or it isn't right. Ask the person who sent it for a new one."; return; }
    const paths = [].concat(...data.items.map((n) => (n.attachments || []).map((a) => a.path)));
    const urls = {};
    if (paths.length) {
      const { data: signed } = await sb.storage.from(BUCKET).createSignedUrls(paths, 60 * 60 * 6);
      (signed || []).forEach((s) => { if (s.signedUrl) urls[s.path] = s.signedUrl; });
    }
    const notes = data.items.map((n) => ({ booth: n.booth, text: n.body, created: Number(n.created), attachments: (n.attachments || []).filter((a) => urls[a.path]).map((a) => ({ kind: a.kind, type: a.type, url: urls[a.path] })) }));
    const html = await window.afgReport.render({
      fair: A.state.fair, lists: [{ name: data.name, codes: data.codes, notes: data.notes || {}, done: data.done || {} }], notes,
      includeOthers: false, title: data.name, route: A.route, metaLine: A.metaLine, repo: (A.state.index || {}).repo,
      live: { updated: data.updated_at, app: location.origin + location.pathname + "?fair=" + encodeURIComponent(A.state.fair.id) },
    });
    document.open(); document.write(html); document.close();
  }

  // ---------- startup ----------
  window.afgSync = {
    listsChanged, notePut, noteDeleted, shareList, stopSharing, renderShared,
    signedIn: () => !!user,
    fairLoaded(f) { fair = f; renderBar(); if (user) run(); },
  };
  document.addEventListener("DOMContentLoaded", () => {
    wireBar(); renderBar();
    sb.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") { $("sync-reset").hidden = false; $("sync-newpass").focus(); }
      const was = user && user.id;
      user = session ? session.user : null;
      if (user && was !== user.id) { $("sync-form").hidden = true; $("sync-pass").value = ""; renderBar(); if (fair) run(); }
      if (!user) { lastSynced = null; $("sync-open").hidden = false; renderBar(); status(""); }
    });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && user) run(); });
    window.addEventListener("online", () => { if (user) run(); });
    setInterval(() => { if (document.visibilityState === "visible" && user) run(); }, 120000);
  });
})();
