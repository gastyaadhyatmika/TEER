/* TEER Analyzer - tambahan UI: menu di header, History (riwayat), impor/ekspor, modal, toast.
   Dimuat setelah script utama di teer_app.html, jadi bisa memakai API, switchTab, sesiId, dll. */
(function () {
'use strict';

const $ = id => document.getElementById(id);
const hasApp = !!window.teerApp;
let appInfo = null;

// ───────────────────────── helper ─────────────────────────
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 1) => (v == null || v === '' || !Number.isFinite(Number(v)))
  ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const kb = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fmtDate(iso) {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
function fmtStamp(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d)) return '—';
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}
const slug = s => String(s || 'session').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'session';

async function api(path, opt) {
  const init = opt && {
    method: opt.method || 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: opt.body !== undefined ? JSON.stringify(opt.body) : undefined
  };
  const r = await fetch(API + path, init);
  let j = null;
  try { j = await r.json(); } catch (e) { /* bukan JSON */ }
  if (!r.ok) throw new Error((j && j.error) || ('Server error (' + r.status + ')'));
  return j;
}

// ───────────────────────── toast & modal ─────────────────────────
function toast(msg, opt = {}) {
  const el = document.createElement('div');
  el.className = 'toast ' + (opt.type === 'err' ? 'toast-err' : 'toast-ok');
  const span = document.createElement('span');
  span.textContent = msg;
  el.appendChild(span);
  if (opt.action) {
    const b = document.createElement('button');
    b.textContent = opt.action.label;
    b.onclick = () => { opt.action.run(); el.remove(); };
    el.appendChild(b);
  }
  const x = document.createElement('button');
  x.className = 'toast-x';
  x.textContent = '×';
  x.onclick = () => el.remove();
  el.appendChild(x);
  $('toastRoot').appendChild(el);
  setTimeout(() => el.remove(), opt.ms || (opt.type === 'err' ? 8000 : 4500));
}

// buttons: [{label, value, cls}]. Resolve dengan value tombol, atau null kalau ditutup lewat Esc.
function modal({ title, body, buttons, onMount }) {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'modal-ov';
    const m = document.createElement('div');
    m.className = 'modal';
    m.setAttribute('role', 'dialog');
    m.setAttribute('aria-modal', 'true');
    m.innerHTML = '<div class="modal-title"></div><div class="modal-body"></div><div class="modal-foot"></div>';
    m.querySelector('.modal-title').textContent = title;
    const bodyEl = m.querySelector('.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);

    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    const done = v => { document.removeEventListener('keydown', onKey, true); ov.remove(); resolve(v); };
    document.addEventListener('keydown', onKey, true);

    const foot = m.querySelector('.modal-foot');
    const btn = {};
    for (const b of buttons) {
      const el = document.createElement('button');
      el.textContent = b.label;
      if (b.cls) el.className = b.cls;
      el.onclick = () => done(b.value);
      foot.appendChild(el);
      btn[b.value] = el;
    }
    ov.appendChild(m);
    $('modalRoot').appendChild(ov);
    if (onMount) onMount(m, btn);
    (foot.querySelector('.primary, .danger-fill') || foot.lastElementChild).focus();
  });
}

async function confirmBox({ title, message, okText = 'OK', danger = false }) {
  const r = await modal({
    title,
    body: `<p class="modal-text">${message}</p>`,   // message sudah di-escape oleh pemanggil
    buttons: [{ label: 'Cancel', value: false }, { label: okText, value: true, cls: danger ? 'danger-fill' : 'primary' }]
  });
  return r === true;
}

// ───────────────────────── menu di header ─────────────────────────
function menuDefs() {
  const dev = !!(appInfo && appInfo.isDev);
  return {
    File: [
      { label: 'Home', run: () => switchTab(-1) },
      { label: 'New session', run: () => startNew() },
      { label: 'Load session…', run: () => pickAndLoad() },
      { label: 'View data', run: () => switchTab(4) },
      'sep',
      { label: 'Import data…', run: openImport },
      { label: 'Export all data (JSON backup)', run: exportBackup },
      { label: 'Export summary (Excel)', run: exportAllExcel },
      ...(hasApp ? ['sep', { label: 'Open data folder', run: () => teerApp.openDataFolder() },
                    'sep', { label: 'Exit', key: 'Alt+F4', run: () => teerApp.quit() }] : [])
    ],
    View: hasApp ? [
      { label: 'Zoom in',     key: 'Ctrl +', run: () => teerApp.zoom('in') },
      { label: 'Zoom out',    key: 'Ctrl −', run: () => teerApp.zoom('out') },
      { label: 'Actual size', key: 'Ctrl 0', run: () => teerApp.zoom('reset') },
      'sep',
      { label: 'Full screen', key: 'F11', run: () => teerApp.toggleFullscreen() },
      ...(dev ? ['sep',
        { label: 'Reload page', key: 'Ctrl R', run: () => teerApp.reload() },
        { label: 'Auto-reload when files change', check: appInfo.autoReload,
          run: async () => { appInfo.autoReload = await teerApp.setAutoReload(!appInfo.autoReload); } }] : [])
    ] : [],
    Help: [
      { label: 'About TEER Analyzer', run: openAbout },
      ...(hasApp ? [{ label: 'Developer tools', key: 'F12', run: () => teerApp.toggleDevTools() }] : [])
    ]
  };
}

function closeMenus() {
  document.querySelectorAll('.menu-wrap.open').forEach(w => w.classList.remove('open'));
  document.querySelectorAll('.menu-btn.open').forEach(b => b.classList.remove('open'));
}

function buildMenus() {
  const bar = $('menubar');
  bar.innerHTML = '';
  for (const [name, items] of Object.entries(menuDefs())) {
    if (!items.length) continue;
    const wrap = document.createElement('div');
    wrap.className = 'menu-wrap';
    const btn = document.createElement('button');
    btn.className = 'menu-btn';
    btn.textContent = name;
    btn.setAttribute('aria-haspopup', 'menu');
    const panel = document.createElement('div');
    panel.className = 'menu-panel';
    panel.setAttribute('role', 'menu');

    for (const it of items) {
      if (it === 'sep') { const s = document.createElement('div'); s.className = 'menu-sep'; panel.appendChild(s); continue; }
      const b = document.createElement('button');
      b.className = 'menu-item';
      b.setAttribute('role', 'menuitem');
      const check = ('check' in it) ? `<span class="mi-check">${it.check ? '✓' : ''}</span>` : '';
      b.innerHTML = `<span>${check}${esc(it.label)}</span><span class="mi-key">${esc(it.key || '')}</span>`;
      b.onclick = async () => {
        closeMenus();
        try { await it.run(); } catch (e) { toast(e.message, { type: 'err' }); }
        if ('check' in it) buildMenus();
      };
      panel.appendChild(b);
    }

    const open = () => { closeMenus(); wrap.classList.add('open'); btn.classList.add('open'); };
    btn.onclick = () => { wrap.classList.contains('open') ? closeMenus() : open(); };
    btn.onmouseenter = () => { if (document.querySelector('.menu-wrap.open') && !wrap.classList.contains('open')) open(); };
    wrap.append(btn, panel);
    bar.appendChild(wrap);
  }
}

document.addEventListener('mousedown', e => { if (!(e.target.closest && e.target.closest('.menu-wrap'))) closeMenus(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenus(); });
window.addEventListener('blur', closeMenus);

async function openAbout() {
  let info = null;
  try { info = await api('/info'); } catch (e) { /* tampilkan yang ada */ }
  const rows = [
    ['Version',     appInfo ? appInfo.version + (appInfo.isDev ? ' (development mode)' : '') : 'running in a browser'],
    ['Electron',    appInfo ? appInfo.electron : '—'],
    ['Data folder', info ? info.dataDir : '—'],
    ['Database',    info ? `${info.counts.sesi} sessions · ${info.counts.teer} TEER results · ${kb(info.sizeBytes)}` : '—'],
    ['Auto backups', info ? info.backupDir : '—']
  ];
  const body = '<dl class="about-grid">' + rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('') + '</dl>';
  const buttons = [{ label: 'Close', value: 'close', cls: 'primary' }];
  if (hasApp) buttons.unshift({ label: 'Open data folder', value: 'open' });
  const r = await modal({ title: 'TEER Analyzer', body, buttons });
  if (r === 'open') teerApp.openDataFolder();
}

// Notifikasi setelah file selesai disimpan (ekspor Excel / cadangan JSON)
if (hasApp) {
  teerApp.info().then(i => { appInfo = i; buildMenus(); }).catch(() => buildMenus());
  teerApp.onDownload(d => {
    if (d.state === 'completed') {
      toast('Saved ' + d.name, { action: { label: 'Show in folder', run: () => teerApp.showInFolder(d.path) } });
    } else if (d.state === 'interrupted') {
      toast('Could not save ' + d.name, { type: 'err' });
    }
  });
}
buildMenus();

// ───────────────────────── ekspor ─────────────────────────
function download(url) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
function exportBackup() {
  if (!window.teerLocalDB) { download(API + '/backup'); return; }
  window.teerLocalDB.exportJSON().then(txt => {
    if (window.teerSaveFile) { window.teerSaveFile(window.teerLocalDB.backupName(), { text: txt }); return; }
    const url = URL.createObjectURL(new Blob([txt], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = window.teerLocalDB.backupName();
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  });
}

function sheetName(wb, base) {
  const clean = String(base).replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet';
  let cand = clean, i = 2;
  while (wb.SheetNames.includes(cand)) { const suf = ' ' + i++; cand = clean.slice(0, 31 - suf.length) + suf; }
  return cand;
}
function addSheet(wb, rows, name, widths) {
  const ws = XLSX.utils.json_to_sheet(rows);
  if (widths) ws['!cols'] = widths.map(w => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, sheetName(wb, name));
}
const byDateDesc = (a, b) => String(b.tanggal).localeCompare(String(a.tanggal)) || b.id - a.id;

async function exportAllExcel() {
  const { sesi, teer } = await api('/hasil');
  if (!sesi.length) { toast('No sessions to export yet.', { type: 'err' }); return; }
  const sorted = sesi.slice().sort(byDateDesc);
  const byId = new Map(sesi.map(s => [s.id, s]));
  const wb = XLSX.utils.book_new();
  addSheet(wb, sorted.map(s => ({
    'Session ID': s.id, Date: s.tanggal, Name: s.nama_sampel, 'Cell type': s.jenis_sel, 'Culture day (DIV)': s.hari_kultur,
    Operator: s.operator, 'Area (cm²)': s.area_cm2, 'Wells with results': s.n_well,
    'Mean TEER (Ω·cm²)': s.teer_mean, 'SD between wells': s.teer_sd, 'Blank R (Ω)': s.blanko_avg,
    Notes: s.catatan, Created: s.created_at
  })), 'Sessions', [10, 12, 30, 12, 16, 14, 10, 16, 18, 16, 12, 40, 26]);

  const rows = teer.slice().sort((a, b) => {
    const sa = byId.get(a.sesi_id), sb = byId.get(b.sesi_id);
    return (sa && sb ? byDateDesc(sa, sb) : 0) || a.id - b.id;
  }).map(t => {
    const s = byId.get(t.sesi_id) || {};
    return {
      'Session ID': t.sesi_id, Date: s.tanggal || '', Session: s.nama_sampel || '', Well: t.well_id ?? '',
      'R cell (Ω)': t.r_sel, 'R cell SD (Ω)': t.r_sel_sd, 'R blank (Ω)': t.r_blanko, 'Area (cm²)': t.area_cm2,
      'TEER (Ω·cm²)': t.teer, 'TEER SD': t.teer_sd, n: t.n, 'Index from': t.idx_dari, 'Index to': t.idx_sampai, Saved: t.created_at
    };
  });
  addSheet(wb, rows, 'TEER results', [10, 12, 30, 6, 12, 12, 12, 10, 14, 10, 6, 10, 10, 26]);
  XLSX.writeFile(wb, `TEER_all_sessions_${todayISO()}.xlsx`);
}

function rawSheet(wb, d, rawId, name) {
  const raw = rawId != null ? d.rawdata.find(r => r.id === rawId) : null;
  if (!raw || !Array.isArray(raw.data) || !raw.data.length) return;
  addSheet(wb, raw.data.map(r => ({ idx: r.idx, 'R raw (Ω)': r.r_raw, 'R EMA (Ω)': r.r_ema, Vplateau: r.vplateau })), name, [8, 12, 12, 10]);
}

function exportSessionExcel() {
  const d = H.d;
  if (!d) return;
  const s = d.sesi;
  const wb = XLSX.utils.book_new();
  addSheet(wb, [
    ['Session ID', s.id], ['Name', s.nama_sampel], ['Date', s.tanggal], ['Cell type', s.jenis_sel],
    ['Culture day (DIV)', s.hari_kultur], ['Operator', s.operator], ['Membrane area (cm²)', s.area_cm2],
    ['Notes', s.catatan], ['Created', s.created_at], ['Blank R (Ω)', s.blanko_avg],
    ['Wells with results', s.n_well], ['Mean TEER (Ω·cm²)', s.teer_mean], ['SD between wells', s.teer_sd]
  ].map(([Field, Value]) => ({ Field, Value })), 'Info', [24, 44]);

  if (d.teer.length) addSheet(wb, d.teer.map(t => ({
    Well: t.well_id ?? '', 'R cell (Ω)': t.r_sel, 'R cell SD (Ω)': t.r_sel_sd, 'R blank (Ω)': t.r_blanko,
    'Area (cm²)': t.area_cm2, 'TEER (Ω·cm²)': t.teer, 'TEER SD': t.teer_sd, n: t.n,
    'Index from': t.idx_dari, 'Index to': t.idx_sampai, Saved: t.created_at
  })), 'TEER results', [6, 12, 12, 12, 10, 14, 10, 6, 10, 10, 26]);

  if (d.blanko.length) addSheet(wb, d.blanko.map(b => ({
    'R blank (Ω)': b.r_avg, 'SD (Ω)': b.r_sd, n: b.n, 'Index from': b.idx_dari, 'Index to': b.idx_sampai, Saved: b.created_at
  })), 'Blank', [12, 10, 6, 10, 10, 26]);

  d.blanko.forEach((b, i) => rawSheet(wb, d, b.raw_id, 'Raw blank' + (d.blanko.length > 1 ? ' ' + (i + 1) : '')));
  d.teer.forEach((t, i) => rawSheet(wb, d, t.raw_id, 'Raw well ' + (t.well_id ?? '#' + (i + 1))));
  XLSX.writeFile(wb, `TEER_${s.tanggal || 'session'}_${slug(s.nama_sampel)}.xlsx`);
}

// ───────────────────────── impor ─────────────────────────
function openImport() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.json,application/json';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    let parsed;
    try { parsed = JSON.parse(await f.text()); }
    catch (e) { toast('That file is not valid JSON.', { type: 'err' }); return; }

    let pv;
    try { pv = await api('/impor', { method: 'POST', body: { db: parsed, mode: 'gabung', dryRun: true } }); }
    catch (e) { toast(e.message, { type: 'err' }); return; }

    const src = (parsed && parsed.db && !Array.isArray(parsed.sesi)) ? parsed.db : parsed;
    const nS = src.sesi.length, nT = src.teer.length;
    const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

    let mode = 'gabung';
    const body = `
      <div class="imp-file">📄 ${esc(f.name)} · ${plural(nS, 'session')} · ${plural(nT, 'TEER result')}</div>
      <label class="imp-opt on" data-mode="gabung">
        <input type="radio" name="impMode" value="gabung" checked>
        <div><div class="t">Merge with current data</div>
        <div class="d">${pv.sesi_baru ? `${plural(pv.sesi_baru, 'new session')} will be added.` : 'Nothing new in this file.'}
        ${pv.sesi_dilewati ? `${plural(pv.sesi_dilewati, 'session')} already here will be skipped.` : ''} Nothing is overwritten.</div></div>
      </label>
      <label class="imp-opt warn" data-mode="ganti">
        <input type="radio" name="impMode" value="ganti">
        <div><div class="t">Replace all current data</div>
        <div class="d">Your ${plural(H.list.length, 'current session')} will be removed and replaced by the file. A safety copy is saved first.</div></div>
      </label>`;

    const choice = await modal({
      title: 'Import data',
      body,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Import', value: true, cls: 'primary' }],
      onMount: (root, btn) => {
        const sync = () => {
          root.querySelectorAll('.imp-opt').forEach(l => l.classList.toggle('on', l.dataset.mode === mode));
          btn[true].textContent = mode === 'ganti' ? 'Replace data' : 'Import';
          btn[true].className = mode === 'ganti' ? 'danger-fill' : 'primary';
          btn[true].disabled = mode === 'gabung' && pv.sesi_baru === 0;
        };
        root.querySelectorAll('input[name="impMode"]').forEach(r => r.onchange = () => { mode = r.value; sync(); });
        sync();
      }
    });
    if (choice !== true) return;

    try {
      const res = await api('/impor', { method: 'POST', body: { db: parsed, mode } });
      toast(mode === 'gabung'
        ? `Imported ${plural(res.sesi_baru, 'session')}${res.sesi_dilewati ? `, ${res.sesi_dilewati} skipped` : ''}.`
        : `Data replaced with ${plural(res.sesi_baru, 'session')}.`);
      if (mode === 'ganti') { H.selId = null; H.d = null; }
      await refreshAfterChange();
    } catch (e) { toast(e.message, { type: 'err' }); }
  };
  inp.click();
}

// ───────────────────────── History ─────────────────────────
const H = { selMode: false, sel: new Set(), list: [], loaded: false, q: '', from: '', to: '', sort: 'new', selId: null, d: null, selRow: null, chart: null };

function visible() {
  const q = H.q.trim().toLowerCase();
  let v = H.list.filter(s => {
    if (H.from && s.tanggal < H.from) return false;
    if (H.to && s.tanggal > H.to) return false;
    if (!q) return true;
    const hay = [s.nama_sampel, s.catatan, s.jenis_sel, s.operator, s.tanggal, fmtDate(s.tanggal),
                 s.hari_kultur !== '' ? 'div' + s.hari_kultur : ''].join(' ').toLowerCase();
    return hay.includes(q);
  });
  const cmp = {
    new:  (a, b) => byDateDesc(a, b),
    old:  (a, b) => -byDateDesc(a, b),
    name: (a, b) => a.nama_sampel.localeCompare(b.nama_sampel, undefined, { numeric: true, sensitivity: 'base' }),
    teer: (a, b) => (b.teer_mean ?? -Infinity) - (a.teer_mean ?? -Infinity)
  }[H.sort];
  return v.sort(cmp);
}

const inProgressId = () => (typeof sesiId !== 'undefined' ? sesiId : null);

async function histLoad() {
  try {
    H.list = await api('/sesi');
    H.loaded = true;
  } catch (e) {
    toast('Could not load saved sessions: ' + e.message, { type: 'err' });
    return;
  }
  // sesi yang sedang diukur bisa saja terhapus (hapus/ganti data): jangan simpan hasil ke sesi yang sudah tidak ada
  if (typeof sesiId !== 'undefined' && sesiId != null && !H.list.some(s => s.id === sesiId)) sesiId = null;
  $('histCount').textContent = H.list.length;
  fillDatalists();
  applySetupDefaults();
  renderList();
  renderRecent();
}

function fillDatalists() {
  const uniq = k => [...new Set(H.list.map(s => s[k]).filter(Boolean))];
  const cells = [...new Set([...uniq('jenis_sel'), 'Caco-2', 'HT-29', 'Calu-3', 'MDCK', 'HEK293', 'hCMEC/D3'])];
  $('dlCell').innerHTML = cells.map(c => `<option value="${esc(c)}">`).join('');
  $('dlOperator').innerHTML = uniq('operator').map(c => `<option value="${esc(c)}">`).join('');
}

// Isi operator/jenis sel dari sesi terakhir, sekali saja dan hanya kalau kolomnya masih kosong.
let defaultsApplied = false;
function applySetupDefaults() {
  if (defaultsApplied || !H.list.length) return;
  defaultsApplied = true;
  const last = H.list.slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];
  if (!$('inputOperator').value && last.operator) $('inputOperator').value = last.operator;
  if (!$('inputCell').value && last.jenis_sel) $('inputCell').value = last.jenis_sel;
}

function metaLine(s) {
  return [s.jenis_sel, s.hari_kultur !== '' ? 'DIV' + s.hari_kultur : '', s.n_well ? s.n_well + (s.n_well === 1 ? ' well' : ' wells') : '']
    .filter(Boolean).join(' · ');
}
function teerLine(s) {
  if (!s.n_well) return s.n_blanko ? 'Blank only' : 'No results';
  return `${fmt(s.teer_mean, 1)}${s.teer_sd != null ? ' ± ' + fmt(s.teer_sd, 1) : ''} Ω·cm²`;
}

function renderList() {
  const box = $('histList');
  const v = visible(), all = H.list.length;
  $('histSummary').textContent = all ? (v.length === all ? `${all} session${all === 1 ? '' : 's'}` : `${v.length} of ${all} match`) : '';
  if (!all) {
    box.innerHTML = '<div class="hist-empty-note">No sessions saved yet.<br>Start one in the Setup tab, or import an older db.json from the File menu.</div>';
    return;
  }
  if (!v.length) {
    box.innerHTML = '<div class="hist-empty-note">No session matches these filters.<br><button class="sm" data-act="clear">Clear filters</button></div>';
    return;
  }
  const cur = inProgressId();
  box.innerHTML = v.map(s => `
    <button class="hist-item${s.id === H.selId && !H.selMode ? ' sel' : ''}${H.sel.has(s.id) ? ' chk' : ''}" data-id="${s.id}">
      <div class="hi-top"><span class="hi-date">${H.selMode ? `<input type="checkbox" tabindex="-1" ${H.sel.has(s.id) ? 'checked' : ''}> ` : ''}${esc(fmtDate(s.tanggal))}</span>
        ${s.id === cur ? '<span class="hi-badge">In progress</span>' : `<span class="hi-dot${s.n_well ? ' ok' : ''}"></span>`}</div>
      <div class="hi-name">${esc(s.nama_sampel)}</div>
      ${metaLine(s) ? `<div class="hi-meta">${esc(metaLine(s))}</div>` : ''}
      <div class="hi-teer${s.n_well ? '' : ' none'}">${esc(teerLine(s))}</div>
    </button>`).join('');
}

function syncBulk() {
  $('histBulk').style.display = H.selMode ? '' : 'none';
  $('histSelToggle').textContent = H.selMode ? '✕ Done' : '☑ Select';
  $('histBulkN').textContent = H.sel.size + ' selected';
  $('histBulkDel').disabled = !H.sel.size;
}

async function bulkDelete() {
  const ids = [...H.sel].filter(id => H.list.some(s => s.id === id));
  if (!ids.length) return;
  const ok = await confirmBox({
    title: `Delete ${ids.length} session${ids.length === 1 ? '' : 's'}?`,
    message: `${ids.length} session${ids.length === 1 ? '' : 's'} with all blank, TEER and raw data will be removed. A safety copy of your data is kept in the auto-backup folder.` +
             (ids.includes(inProgressId()) ? '<br><br>This includes the session you are measuring right now.' : ''),
    okText: 'Delete', danger: true
  });
  if (!ok) return;
  try {
    await api('/sesi/hapus', { method: 'POST', body: { ids } });
    toast(`${ids.length} session${ids.length === 1 ? '' : 's'} deleted.`);
    if (ids.includes(H.selId)) { H.selId = null; H.d = null; H.selRow = null; }
    H.sel.clear();
    await refreshAfterChange();
    syncBulk();
  } catch (e) { toast(e.message, { type: 'err' }); }
}

function renderRecent() {
  const card = $('recentCard');
  const v = H.list.slice().sort(byDateDesc).slice(0, 5);
  card.style.display = v.length ? '' : 'none';
  $('recentList').innerHTML = v.map(s => `
    <button class="recent-item" data-id="${s.id}">
      <span class="ri-date">${esc(fmtDate(s.tanggal))}</span>
      <span><div class="ri-name">${esc(s.nama_sampel)}</div>${metaLine(s) ? `<div class="ri-meta">${esc(metaLine(s))}</div>` : ''}</span>
      <span class="ri-teer${s.n_well ? '' : ' none'}">${esc(teerLine(s))}</span>
      <span class="ri-go">Open →</span>
    </button>`).join('');
}

// Satu baris per well (yang terakhir disimpan). Data lama tanpa nomor well dihitung satu per satu.
function currentIds(rows) {
  const latest = new Map();
  const ids = new Set();
  for (const t of rows.slice().sort((a, b) => a.id - b.id)) {
    if (t.well_id == null) ids.add(t.id); else latest.set(t.well_id, t.id);
  }
  latest.forEach(id => ids.add(id));
  return ids;
}

function defaultRow(d) {
  const cur = currentIds(d.teer);
  const t = d.teer.find(x => cur.has(x.id) && x.raw_id != null) || d.teer.find(x => x.raw_id != null);
  if (t) return { kind: 't', id: t.id };
  const b = d.blanko.find(x => x.raw_id != null) || d.blanko[0];
  return b ? { kind: 'b', id: b.id } : null;
}

async function openSession(id) {
  try {
    const d = await api('/sesi/' + id);
    H.selId = id; H.d = d; H.selRow = defaultRow(d);
    renderList();
    renderDetail();
  } catch (e) {
    toast(e.message, { type: 'err' });
    H.selId = null; H.d = null;
    await histLoad();
    renderDetail();
  }
}

async function selectSession(id) {
  if (id === H.selId) return;
  if (H.d && isDirty()) {
    const ok = await confirmBox({ title: 'Discard unsaved changes?', message: 'You edited this session\'s details but did not save them.', okText: 'Discard', danger: true });
    if (!ok) return;
  }
  await openSession(id);
}

const FIELDS = { hdName: 'nama_sampel', hdDate: 'tanggal', hdCell: 'jenis_sel', hdDay: 'hari_kultur', hdOperator: 'operator', hdNote: 'catatan' };
const readFields = () => Object.fromEntries(Object.entries(FIELDS).map(([id, k]) => [k, $(id).value.trim()]));
function isDirty() {
  if (!H.d) return false;
  const s = H.d.sesi, cur = readFields();
  return Object.values(FIELDS).some(k => String(s[k] ?? '').trim() !== cur[k]);
}
function syncDirty() {
  const dirty = isDirty();
  const f = readFields();
  $('hdSave').disabled = !dirty || !f.nama_sampel || !/^\d{4}-\d{2}-\d{2}$/.test(f.tanggal);
  $('hdDiscard').style.display = dirty ? '' : 'none';
  $('hdDirty').textContent = dirty ? 'Unsaved changes' : '';
}

function renderDetail() {
  const d = H.d;
  $('histPlaceholder').style.display = d ? 'none' : '';
  $('histDetail').style.display = d ? '' : 'none';
  if (!d) {
    $('histPlaceholder').innerHTML = H.list.length
      ? 'Select a session on the left to see its blank, results, and raw data.'
      : 'Nothing saved yet.<br>Sessions you create in the Setup tab will show up here.';
    return;
  }
  const s = d.sesi;
  $('hdTitle').textContent = s.nama_sampel;
  $('hdSub').textContent = `Session #${s.id} · created ${fmtStamp(s.created_at)}${s.diperbarui ? ' · edited ' + fmtStamp(s.diperbarui) : ''}`;
  for (const [id, k] of Object.entries(FIELDS)) $(id).value = s[k] ?? '';
  $('hdArea').value = s.area_cm2;
  $('hdMetrics').innerHTML = `
    <div class="metric"><div class="metric-label">Blank R</div>
      <div class="metric-value">${fmt(s.blanko_avg, 1)}<span class="metric-unit"> Ω</span></div>
      <div class="metric-sub">${s.n_blanko} saved</div></div>
    <div class="metric"><div class="metric-label">Wells with results</div>
      <div class="metric-value">${s.n_well}</div>
      <div class="metric-sub">${s.jumlah_well ? 'of ' + s.jumlah_well + ' wells' : s.n_teer + ' saves'}</div></div>
    <div class="metric"><div class="metric-label">Mean TEER</div>
      <div class="metric-value" style="color:var(--blue)">${fmt(s.teer_mean, 1)}<span class="metric-unit"> Ω·cm²</span></div>
      <div class="metric-sub">${s.teer_sd != null ? '± ' + fmt(s.teer_sd, 1) + ' between wells' : s.n_well ? 'single well' : '—'}</div></div>
    <div class="metric"><div class="metric-label">Date</div>
      <div class="metric-value" style="font-size:16px;padding-top:4px">${esc(fmtDate(s.tanggal))}</div>
      <div class="metric-sub">${esc(metaLine(s) || '—')}</div></div>`;
  renderTables();
  syncDirty();
  showChart();
}

function renderTables() {
  const d = H.d, sel = H.selRow;
  const cls = (kind, id) => (sel && sel.kind === kind && sel.id === id) ? 'row-sel' : '';

  $('hdBlankTbl').innerHTML = d.blanko.length
    ? `<thead><tr><th>#</th><th class="num">R blank (Ω)</th><th class="num">SD (Ω)</th><th class="num">n</th><th>Region</th><th>Saved</th><th></th></tr></thead><tbody>` +
      d.blanko.map((b, i) => `<tr data-kind="b" data-id="${b.id}" class="${cls('b', b.id)}"><td>${i + 1}</td>
        <td class="num">${fmt(b.r_avg, 2)}</td><td class="num">${fmt(b.r_sd, 2)}</td><td class="num">${b.n}</td>
        <td>${b.idx_dari}–${b.idx_sampai}</td><td>${esc(fmtStamp(b.created_at))}</td><td><button class="row-del" title="Delete this blank">🗑</button></td></tr>`).join('') + '</tbody>'
    : '<tbody><tr><td style="color:var(--text3)">No blank saved in this session.</td></tr></tbody>';

  const cur = currentIds(d.teer);
  const rows = d.teer.slice().sort((a, b) => (a.well_id ?? 1e9) - (b.well_id ?? 1e9) || a.id - b.id);
  $('hdTeerTbl').innerHTML = rows.length
    ? `<thead><tr><th>Well</th><th class="num">R cell (Ω)</th><th class="num">R blank (Ω)</th><th class="num">TEER (Ω·cm²)</th><th class="num">n</th><th>Region</th><th>Saved</th><th></th></tr></thead><tbody>` +
      rows.map(t => `<tr data-kind="t" data-id="${t.id}" class="${cls('t', t.id)}${cur.has(t.id) ? '' : ' row-old'}"
          title="${cur.has(t.id) ? '' : 'Superseded by a later save of the same well'}">
        <td>${t.well_id ?? '—'}</td><td class="num">${fmt(t.r_sel, 1)}</td><td class="num">${fmt(t.r_blanko, 1)}</td>
        <td class="num teer-cell">${fmt(t.teer, 2)} ± ${fmt(t.teer_sd, 2)}</td><td class="num">${t.n}</td>
        <td>${t.idx_dari}–${t.idx_sampai}</td><td>${esc(fmtStamp(t.created_at))}</td><td><button class="row-del" title="Delete this result">🗑</button></td></tr>`).join('') + '</tbody>'
    : '<tbody><tr><td style="color:var(--text3)">No TEER results saved in this session.</td></tr></tbody>';

  const noWell = d.teer.some(t => t.well_id == null);
  $('hdTeerNote').textContent = noWell
    ? 'Sessions saved by older versions did not record the well number. Click a row to see its raw data.'
    : (rows.length ? 'Click a row to see its raw data. Mean TEER counts the latest save per well.' : '');
}

function ensureChart() {
  if (H.chart) return H.chart;
  H.chart = new Chart($('hdChart'), {
    type: 'line',
    data: {
      labels: [],
      datasets: [
        { label: 'R raw', data: [], borderColor: '#c0392b', borderWidth: 1.5, pointRadius: 0, tension: 0.2, fill: false, borderDash: [4, 2], spanGaps: true },
        { label: 'EMA', data: [], borderColor: '#2156c9', backgroundColor: 'rgba(33,86,201,0.06)', borderWidth: 2, pointRadius: 0, tension: 0.35, fill: true, spanGaps: true },
        { label: 'Selected region', data: [], borderColor: '#1a7a4a', borderWidth: 3.5, pointRadius: 0, tension: 0.35, fill: false, spanGaps: false }
      ]
    },
    options: chartOpts('History')
  });
  return H.chart;
}

function showChart() {
  const d = H.d, sel = H.selRow;
  const wrap = $('hdChartWrap');
  const row = sel && (sel.kind === 'b' ? d.blanko : d.teer).find(x => x.id === sel.id);
  if (!row) { wrap.style.display = 'none'; return; }
  wrap.style.display = '';
  $('hdChartTitle').textContent = (sel.kind === 'b' ? 'Blank' : 'Well ' + (row.well_id ?? '—')) + ' · raw data';

  const raw = row.raw_id != null ? d.rawdata.find(r => r.id === row.raw_id) : null;
  const ok = raw && Array.isArray(raw.data) && raw.data.length;
  $('hdChartBox').style.display = ok ? '' : 'none';
  $('hdNoRaw').style.display = ok ? 'none' : '';
  if (!ok) return;

  const ch = ensureChart();
  const data = raw.data;
  ch.data.labels = data.map(r => r.idx);
  ch.data.datasets[0].data = data.map(r => r.r_raw > 0 ? r.r_raw : null);
  ch.data.datasets[1].data = data.map(r => r.r_ema > 0 ? r.r_ema : null);
  ch.data.datasets[2].data = data.map((r, i) => (i >= row.idx_dari && i <= row.idx_sampai && r.r_ema > 0) ? r.r_ema : null);
  ch.update('none');
  ch.resize();
}

async function saveDetail() {
  const f = readFields();
  try {
    const upd = await api('/sesi/' + H.selId, { method: 'PATCH', body: f });
    Object.assign(H.d.sesi, upd);
    const i = H.list.findIndex(s => s.id === H.selId);
    if (i >= 0) H.list[i] = { ...H.list[i], ...upd };
    renderList(); renderRecent(); fillDatalists(); renderDetail();
    toast('Changes saved.');
  } catch (e) { toast(e.message, { type: 'err' }); }
}

async function deleteRow(kind, id) {
  const isB = kind === 'b';
  const row = (isB ? H.d.blanko : H.d.teer).find(x => x.id === id);
  if (!row) return;
  const what = isB ? 'this blank' : `the TEER result of well ${row.well_id ?? '(unknown)'}`;
  const ok = await confirmBox({
    title: 'Delete this entry?',
    message: `${isB ? 'Blank' : 'TEER result'} saved ${esc(fmtStamp(row.created_at))} (${what}) and its raw data will be removed. The session itself stays.`,
    okText: 'Delete', danger: true
  });
  if (!ok) return;
  try {
    await api(`/${isB ? 'blanko' : 'teer'}/${id}`, { method: 'DELETE' });
    toast('Entry deleted.');
    await histLoad();
    await openSession(H.selId);
  } catch (e) { toast(e.message, { type: 'err' }); }
}

async function deleteDetail() {
  const s = H.d.sesi;
  const live = s.id === inProgressId();
  const ok = await confirmBox({
    title: 'Delete this session?',
    message: `“${esc(s.nama_sampel)}” (${esc(fmtDate(s.tanggal))}) and all of its blank, TEER and raw data will be removed. ` +
             `A safety copy of your data is kept in the auto-backup folder.` +
             (live ? '<br><br>This is the session you are measuring right now. Results will not be saved until you start a new session in Setup.' : ''),
    okText: 'Delete session', danger: true
  });
  if (!ok) return;
  try {
    await api('/sesi/' + s.id, { method: 'DELETE' });
    toast('Session deleted.');
    H.selId = null; H.d = null; H.selRow = null;
    await refreshAfterChange();
  } catch (e) { toast(e.message, { type: 'err' }); }
}

async function reuseSettings() {
  const s = H.d.sesi;
  if (!(await startNew())) return;
  const set = (id, v) => { $(id).value = v ?? ''; };
  set('inputSampleName', '');
  set('inputDate', todayISO());
  set('inputCell', s.jenis_sel);
  set('inputDay', s.hari_kultur);
  set('inputOperator', s.operator);
  set('inputArea', s.area_cm2);
  set('inputNote', s.catatan);
  const n = Number(s.jumlah_well || s.well_maks || 0);
  if (n) $('inputNumWells').value = [6, 12, 24, 48].find(o => o >= n) || 48;
  toast('Settings copied from “' + s.nama_sampel + '”. Set a name and date if needed.');
}

async function refreshAfterChange() {
  await histLoad();
  if (H.selId != null && H.list.some(s => s.id === H.selId)) { await openSession(H.selId); return; }
  H.selId = null; H.d = null;
  if ($('panel4').classList.contains('active')) {
    const v = visible();
    if (v.length) { await openSession(v[0].id); return; }
  }
  renderList();
  renderDetail();
}

async function historyShow() {
  await histLoad();
  if (H.selId != null && H.list.some(s => s.id === H.selId)) await openSession(H.selId);
  else {
    const v = visible();
    if (v.length) await openSession(v[0].id); else { H.selId = null; H.d = null; renderDetail(); }
  }
}


// ───────────────────────── mode: Home / Measure / View data ─────────────────────────
let lastTab = 0;
const _switchTab = window.switchTab;
// switchTab(-1) = Home. 0..3 = alur pengukuran. 4 = View data.
window.switchTab = function (i) {
  if (i === -1) { document.body.dataset.mode = 'home'; updateHome(); return; }
  document.body.dataset.mode = i === 4 ? 'data' : 'measure';
  if (i >= 0 && i <= 3) lastTab = i;
  _switchTab(i);
  const sc = $('scroller'); if (sc) sc.scrollTop = 0;
};

function updateHome() {
  histLoad();
  const r = $('hmResume');
  const live = inProgressId() != null;
  r.style.display = live ? '' : 'none';
  if (live) r.textContent = '▶ Resume “' + (sampleLabel || 'current session') + '”';
}

function hasUnsaved() {
  const blankPending = bCount > 0 && !blankoR;
  const wellPending = Object.values(wellsData).some(w => w.count > 0 && !w.teerResult);
  return blankPending || wellPending;
}

function resetMeasure() {
  bLabels.length = 0; bRaw.length = 0; bMa.length = 0; bCal.length = 0; bCount = 0; bEMAPrev = null;
  chartB.update('none');
  blankoR = null; wellsData = {}; activeWell = 1; resultsWell = 1; sesiId = null; sampleLabel = '';
  for (let i = 0; i < 4; i++) { $('tnum' + i).textContent = i + 1; $('tab' + i).classList.remove('done'); }
  $('blankoSavedBanner').style.display = 'none';
  $('blankoResultCard').style.display = 'none';
  $('teerPreview').style.display = 'none';
  $('bValCount').textContent = '0';
  selectWell(1);
}

async function guardUnsaved() {
  if (!hasUnsaved()) return true;
  return confirmBox({ title: 'Leave this measurement?', message: 'You have recorded data that has not been saved as a blank or TEER result. It will be cleared from the screen.', okText: 'Continue', danger: true });
}

async function startNew() {
  if (!(await guardUnsaved())) return false;
  resetMeasure();
  $('inputDate').value = todayISO();
  $('inputSampleName').value = '';
  switchTab(0);
  return true;
}

function rawOf(d, rawId) {
  const r = rawId != null ? d.rawdata.find(x => x.id === rawId) : null;
  return r && Array.isArray(r.data) ? r.data : [];
}

async function loadIntoMeasure(id) {
  if (!(await guardUnsaved())) return;
  let d;
  try { d = await api('/sesi/' + id); } catch (e) { toast(e.message, { type: 'err' }); return; }
  const s = d.sesi;
  resetMeasure();
  sesiId = s.id; sampleLabel = s.nama_sampel; areaVal = Number(s.area_cm2) || 1.12;

  // form Setup
  const set = (k, v) => { $(k).value = v ?? ''; };
  set('inputSampleName', s.nama_sampel); set('inputDate', s.tanggal || todayISO()); set('inputCell', s.jenis_sel);
  set('inputDay', s.hari_kultur); set('inputOperator', s.operator); set('inputArea', areaVal); set('inputNote', s.catatan);

  // sumur: yang terakhir disimpan per well. Data lama tanpa nomor well diisi ke nomor kosong berurutan.
  const rows = d.teer.slice().sort((a, b) => a.id - b.id);
  const byWell = new Map(), legacy = [];
  for (const t of rows) { if (t.well_id == null) legacy.push(t); else byWell.set(t.well_id, t); }
  let nxt = 1;
  for (const t of legacy) { while (byWell.has(nxt)) nxt++; byWell.set(nxt, t); }
  const maxW = Math.max(0, ...byWell.keys());
  const want = Math.max(Number(s.jumlah_well) || 0, maxW);
  numWells = [6, 12, 24, 48].find(o => o >= want) || 48;
  $('inputNumWells').value = numWells;

  // blank
  const b = d.blanko.slice().sort((x, y) => y.id - x.id)[0];
  if (b) {
    blankoR = b.r_avg;
    const data = rawOf(d, b.raw_id);
    data.forEach(r => { bLabels.push(r.idx); bRaw.push(r.r_raw); bMa.push(r.r_ema > 0 ? r.r_ema : null); bCal.push(null); });
    if (data.length) { bCount = data[data.length - 1].idx; bEMAPrev = data[data.length - 1].r_ema || null; }
    chartB.update('none');
    $('bValCount').textContent = bCount;
    $('blankoSavedBanner').style.display = 'block';
    $('blankoSavedVal').textContent = Number(b.r_avg).toFixed(2) + ' ± ' + Number(b.r_sd || 0).toFixed(2);
    $('tnum1').textContent = '✓'; $('tab1').classList.add('done');
  }

  // well
  byWell.forEach((t, wid) => {
    const w = getWell(wid);
    const data = rawOf(d, t.raw_id);
    data.forEach(r => {
      w.labels.push(r.idx); w.raw.push(r.r_raw > 0 ? r.r_raw : null); w.ma.push(r.r_ema > 0 ? r.r_ema : null);
      w.cal.push(null); w.vpl.push(r.vplateau || 0);
      w.allData.push({ time: '', idx: r.idx, R_raw: r.r_raw, R_cal: 0, R_EMA: r.r_ema, Vplateau: r.vplateau || 0 });
    });
    if (data.length) { w.count = data[data.length - 1].idx; w.emaPrev = data[data.length - 1].r_ema || null; }
    w.selFrom = t.idx_dari; w.selTo = t.idx_sampai;
    w.teerResult = { avgR: t.r_sel, sdR: t.r_sel_sd || 0, teer: t.teer, teerSd: t.teer_sd || 0, f: t.idx_dari, t: t.idx_sampai, n: t.n };
  });

  $('tnum0').textContent = '✓'; $('tab0').classList.add('done');
  if (byWell.size) { $('tnum2').textContent = '✓'; $('tab2').classList.add('done'); }
  resultsWell = byWell.size ? Math.min(...byWell.keys()) : 1;
  activeWell = 1;
  for (let i = 1; i <= numWells; i++) if (!wellsData[i] || !wellsData[i].teerResult) { activeWell = i; break; }

  switchTab(blankoR ? 2 : 1);
  if (blankoR) selectWell(activeWell);
  toast('Loaded “' + s.nama_sampel + '”. New measurements are added to this session.');
}

async function pickAndLoad() {
  if (!H.loaded) await histLoad();
  if (!H.list.length) { toast('No saved sessions yet.', { type: 'err' }); return; }
  let picked = null, q = '';
  const body = document.createElement('div');
  body.innerHTML = '<p class="modal-text">Pick a session to continue. Its blank and results are restored and new wells are saved into it.</p>' +
    '<input type="search" id="pickQ" placeholder="Search…"><div class="pick-list" id="pickList"></div>';
  await modal({
    title: 'Load session', body, buttons: [{ label: 'Cancel', value: 'cancel' }],
    onMount: (root, btn) => {
      const draw = () => {
        const v = H.list.filter(s => !q || [s.nama_sampel, s.jenis_sel, s.operator, s.catatan, s.tanggal].join(' ').toLowerCase().includes(q))
          .sort(byDateDesc).slice(0, 100);
        root.querySelector('#pickList').innerHTML = v.length ? v.map(s => `<button class="pick-item" data-id="${s.id}">
          <span class="pi-d">${esc(fmtDate(s.tanggal))}</span><span>${esc(s.nama_sampel)}</span><span class="pi-t">${esc(teerLine(s))}</span></button>`).join('')
          : '<div class="hist-empty-note">No match.</div>';
      };
      root.querySelector('#pickQ').oninput = e => { q = e.target.value.trim().toLowerCase(); draw(); };
      root.querySelector('#pickList').onclick = e => {
        const it = e.target.closest('.pick-item'); if (!it) return;
        picked = Number(it.dataset.id); btn.cancel.click();
      };
      draw();
      root.querySelector('#pickQ').focus();
    }
  });
  if (picked != null) await loadIntoMeasure(picked);
}


// ───────────────────────── pemilihan port serial & status koneksi ─────────────────────────
let portLabel = '';
let lastDataAt = 0, dataLines = 0, connWatch = null;

function portTitle(p) { return p.portName || 'Serial port'; }

function openPortPicker(ports) {
  let list = ports, chosen = null, update = null;
  const pickDefault = () => {
    if (chosen && list.some(p => p.portId === chosen)) return;
    const ard = list.find(p => p.chip);
    chosen = ard ? ard.portId : (list[0] ? list[0].portId : null);
  };
  pickDefault();
  const body = document.createElement('div');
  body.innerHTML = `
    <p class="modal-text">Pick the port your Arduino is on. Ports marked <span class="port-chip">Arduino</span> are USB-serial chips used by Arduino boards.</p>
    <div class="port-list" id="portList"></div>
    <div class="port-hint">Not listed? Plug the cable in now. This list updates by itself.</div>`;
  const off = teerApp.onSerialPorts(p => { list = p; pickDefault(); if (update) update(); });
  modal({
    title: 'Choose Arduino port', body,
    buttons: [{ label: 'Cancel', value: false }, { label: 'Connect', value: true, cls: 'primary' }],
    onMount: (root, btn) => {
      const box = root.querySelector('#portList');
      update = () => {
        box.innerHTML = list.length ? list.map(p => `
          <button class="port-item${p.portId === chosen ? ' on' : ''}" data-id="${esc(p.portId)}">
            <span class="port-radio"></span>
            <span class="port-main"><span class="port-name">${esc(portTitle(p))}</span>
              ${p.displayName ? `<span class="port-desc">${esc(p.displayName)}</span>` : ''}</span>
            ${p.chip ? `<span class="port-chip">${esc(p.chip)}</span>` : '<span class="port-chip other">Other device</span>'}
          </button>`).join('')
          : `<div class="port-empty"><b>No serial port found.</b><br>Check the USB cable (some cables only charge), then plug it in again.
             A Nano clone needs the CH340 driver.</div>`;
        btn[true].disabled = !chosen;
      };
      box.addEventListener('click', e => {
        const it = e.target.closest('.port-item'); if (!it) return;
        chosen = it.dataset.id; update();
      });
      box.addEventListener('dblclick', e => { if (e.target.closest('.port-item')) btn[true].click(); });
      update();
    }
  }).then(ok => {
    off();
    const p = ok ? list.find(x => x.portId === chosen) : null;
    portLabel = p ? portTitle(p) + (p.chip ? ' · ' + p.chip.replace(/ \(.*\)/, '') : '') : '';
    teerApp.serialChoose(p ? p.portId : '');
  });
}

if (hasApp && teerApp.onSerialPick) teerApp.onSerialPick(openPortPicker);

function paintConn() {
  const badge = $('statusBadge'), txt = $('statusText');
  if (!badge.classList.contains('connected') && !badge.classList.contains('waiting')) return;
  const age = Date.now() - lastDataAt;
  const where = portLabel || window.teerPortLabel || 'Connected';
  badge.classList.remove('connected', 'waiting');
  if (!dataLines) { badge.classList.add('waiting'); txt.textContent = where + ' · waiting for data…'; }
  else if (age > 4000) { badge.classList.add('waiting'); txt.textContent = where + ' · no data for ' + Math.round(age / 1000) + ' s'; }
  else { badge.classList.add('connected'); txt.textContent = where + ' · receiving'; }
  badge.title = dataLines ? `${dataLines} lines received` : 'Port is open but nothing has arrived yet. Check the baud rate and that the Arduino sketch is running.';
}

const _setStatus = window.setStatus;
window.setStatus = function (state) {
  _setStatus(state);
  clearInterval(connWatch); connWatch = null;
  $('statusBadge').title = '';
  if (state === 'connected') {
    lastDataAt = Date.now(); dataLines = 0;
    paintConn();
    connWatch = setInterval(paintConn, 1000);
    if (portLabel || window.teerPortLabel) log('Port: ' + (portLabel || window.teerPortLabel), 'ok');
  } else if (state !== 'error') portLabel = '';
};

const _log = window.log;
window.log = function (msg, type) {
  if (type === 'data') { lastDataAt = Date.now(); if (!dataLines++) setTimeout(paintConn, 0); }
  _log(msg, type);
};

// Kabel dicabut saat terhubung
if (navigator.serial) navigator.serial.addEventListener('disconnect', e => {
  if (typeof port !== 'undefined' && port && e.target === port) {
    toast('Arduino disconnected (' + (portLabel || 'cable unplugged') + ').', { type: 'err' });
    toggleConnect();
  }
});

window.toast = toast;
window.teerModal = modal;

// ───────────────────────── Setup: field baru ─────────────────────────
window.readSetupFields = function () {
  const v = id => ($(id).value || '').trim();
  const cell = v('inputCell'), day = v('inputDay');
  let nama = v('inputSampleName');
  if (!nama) nama = [cell, day !== '' ? 'DIV' + day : ''].filter(Boolean).join(' ') || 'Untitled';
  return { nama_sampel: nama, catatan: v('inputNote'), tanggal: v('inputDate') || todayISO(), jenis_sel: cell, hari_kultur: day, operator: v('inputOperator') };
};

// ───────────────────────── pasang event ─────────────────────────
$('inputDate').value = todayISO();

$('histSearch').addEventListener('input', e => { H.q = e.target.value; renderList(); });
$('histFrom').addEventListener('change', e => { H.from = e.target.value; renderList(); });
$('histTo').addEventListener('change', e => { H.to = e.target.value; renderList(); });
$('histSort').addEventListener('change', e => { H.sort = e.target.value; renderList(); });
$('histList').addEventListener('click', e => {
  if (e.target.closest('[data-act="clear"]')) {
    H.q = ''; H.from = ''; H.to = '';
    $('histSearch').value = ''; $('histFrom').value = ''; $('histTo').value = '';
    renderList();
    return;
  }
  const item = e.target.closest('.hist-item');
  if (!item) return;
  const id = Number(item.dataset.id);
  if (H.selMode) { H.sel.has(id) ? H.sel.delete(id) : H.sel.add(id); renderList(); syncBulk(); return; }
  selectSession(id);
});
$('recentList').addEventListener('click', e => {
  const item = e.target.closest('.recent-item');
  if (!item) return;
  H.selId = Number(item.dataset.id);
  switchTab(4);
});
for (const tbl of ['hdBlankTbl', 'hdTeerTbl']) {
  $(tbl).addEventListener('click', e => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    if (e.target.closest('.row-del')) { deleteRow(tr.dataset.kind, Number(tr.dataset.id)); return; }
    H.selRow = { kind: tr.dataset.kind, id: Number(tr.dataset.id) };
    renderTables();
    showChart();
  });
}
for (const id of Object.keys(FIELDS)) $(id).addEventListener('input', syncDirty);
$('histSelToggle').addEventListener('click', () => { H.selMode = !H.selMode; H.sel.clear(); renderList(); syncBulk(); });
$('histBulkAll').addEventListener('click', () => { visible().forEach(s => H.sel.add(s.id)); renderList(); syncBulk(); });
$('histBulkDel').addEventListener('click', bulkDelete);
$('hdSave').addEventListener('click', saveDetail);
$('hdDiscard').addEventListener('click', () => renderDetail());
$('hdDelete').addEventListener('click', deleteDetail);
$('hdReuse').addEventListener('click', reuseSettings);
$('hdExcel').addEventListener('click', exportSessionExcel);
$('hmNew').addEventListener('click', startNew);
$('hmLoad').addEventListener('click', pickAndLoad);
$('hmData').addEventListener('click', () => switchTab(4));
$('hmResume').addEventListener('click', () => switchTab(lastTab));
$('tabHome').addEventListener('click', () => switchTab(-1));
$('hdHome').addEventListener('click', async () => {
  if (H.d && isDirty() && !(await confirmBox({ title: 'Discard unsaved changes?', message: 'You edited this session\'s details but did not save them.', okText: 'Discard', danger: true }))) return;
  switchTab(-1);
});
$('logoHome').addEventListener('click', () => switchTab(-1));
$('hdContinue').addEventListener('click', () => loadIntoMeasure(H.selId));
$('btnImport').addEventListener('click', openImport);
$('btnBackup').addEventListener('click', exportBackup);
$('btnExportAll').addEventListener('click', () => exportAllExcel().catch(e => toast(e.message, { type: 'err' })));

window.historyShow = historyShow;
window.histLoad = histLoad;

switchTab(-1);
})();
