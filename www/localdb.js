// TEER Mobile: pengganti backend Express. Semua panggilan fetch ke `${API}/...`
// dijawab di sini dan disimpan di IndexedDB HP, dengan format data yang sama
// seperti db.json versi desktop (jadi file backup bisa dipindah bolak-balik).
(function () {
'use strict';

const KEYS = ['sesi', 'blanko', 'teer', 'rawdata'];
const EMPTY_DB = () => ({ sesi: [], blanko: [], teer: [], rawdata: [] });
const MAX_SNAPSHOTS = 5;

// ── helper (sama dengan server.js) ──
const pad = n => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const clip = (v, n) => (v == null ? '' : String(v)).trim().slice(0, n);
const nextId = arr => arr.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1;
const numOrNull = v => { if (v === '' || v == null) return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

function normSesi(s) {
  let tanggal = validDate(s.tanggal || '') ? s.tanggal : '';
  if (!tanggal && s.created_at && !isNaN(Date.parse(s.created_at))) tanggal = localDate(new Date(s.created_at));
  return {
    id: s.id, nama_sampel: s.nama_sampel || 'Tanpa nama', catatan: s.catatan || '', area_cm2: s.area_cm2 || 1.12,
    created_at: s.created_at || null, diperbarui: s.diperbarui || null, tanggal,
    jenis_sel: s.jenis_sel || '', hari_kultur: s.hari_kultur ?? '', operator: s.operator || '', jumlah_well: s.jumlah_well ?? null
  };
}
function latestPerWell(rows) {
  const noWell = [], byWell = new Map();
  for (const t of rows.slice().sort((a, b) => a.id - b.id)) { if (t.well_id == null) noWell.push(t); else byWell.set(t.well_id, t); }
  return [...noWell, ...byWell.values()];
}
function meanSd(v) {
  if (!v.length) return { mean: null, sd: null };
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  if (v.length < 2) return { mean, sd: null };
  return { mean, sd: Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length - 1)) };
}
function summarize(db, id) {
  const bl = db.blanko.filter(b => Number(b.sesi_id) === id);
  const tr = db.teer.filter(t => Number(t.sesi_id) === id);
  const eff = latestPerWell(tr);
  const { mean, sd } = meanSd(eff.map(t => t.teer).filter(Number.isFinite));
  const maxWell = tr.reduce((m, t) => Math.max(m, Number(t.well_id) || 0), 0);
  return { n_blanko: bl.length, blanko_avg: bl.length ? bl[bl.length - 1].r_avg : null, n_teer: tr.length,
           n_well: eff.length, teer_mean: mean, teer_sd: sd, well_maks: maxWell || null };
}
function pairRaw(db, id) {
  const raws = db.rawdata.filter(r => Number(r.sesi_id) === id);
  const pool = { blank: raws.filter(r => r.mode === 'blank' || r.mode === 'blanko'), cell: raws.filter(r => r.mode === 'cell' || r.mode === 'sel') };
  const pair = (rows, cands) => {
    const used = new Set(), out = new Map();
    for (const row of rows.slice().sort((a, b) => a.id - b.id)) {
      const t = Date.parse(row.created_at);
      let best = null, bestD = Infinity;
      for (const r of cands) {
        if (used.has(r.id)) continue;
        if (row.well_id != null && r.well_id != null && row.well_id !== r.well_id) continue;
        const d = Math.abs(Date.parse(r.created_at) - t);
        if (d < bestD) { bestD = d; best = r; }
      }
      if (best && bestD <= 15000) { used.add(best.id); out.set(row.id, best.id); }
    }
    return out;
  };
  return { blank: pair(db.blanko.filter(b => Number(b.sesi_id) === id), pool.blank),
           cell:  pair(db.teer.filter(t => Number(t.sesi_id) === id), pool.cell) };
}
function normalizeIncoming(raw) {
  let d = raw;
  if (d && typeof d === 'object' && d.db && typeof d.db === 'object' && !Array.isArray(d.sesi)) d = d.db;
  if (!d || typeof d !== 'object') throw new Error('This file is not a TEER database.');
  for (const k of KEYS) if (!Array.isArray(d[k])) throw new Error(`List "${k}" not found. This is not a TEER db.json file.`);
  return d;
}
const sesiKey = s => `${s.created_at || s.dibuat || ''}|${(s.nama_sampel || '').trim()}`;
function mergeDB(cur, inc) {
  const out = JSON.parse(JSON.stringify(cur));
  const known = new Set(out.sesi.map(sesiKey));
  const map = new Map();
  const stat = { sesi_baru: 0, sesi_dilewati: 0, blanko: 0, teer: 0, rawdata: 0 };
  let nS = nextId(out.sesi);
  for (const s of inc.sesi.slice().sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0))) {
    const key = sesiKey(s);
    if (known.has(key)) { stat.sesi_dilewati++; continue; }
    known.add(key);
    const id = nS++;
    map.set(Number(s.id), id);
    out.sesi.push({ ...s, id });
    stat.sesi_baru++;
  }
  for (const k of ['blanko', 'teer', 'rawdata']) {
    let n = nextId(out[k]);
    for (const row of inc[k].slice().sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0))) {
      const to = map.get(Number(row.sesi_id));
      if (to == null) continue;
      out[k].push({ ...row, id: n++, sesi_id: to });
      stat[k]++;
    }
  }
  return { db: out, stat };
}

// ── penyimpanan IndexedDB ──
const IDB_NAME = 'teer-mobile', STORE = 'kv';
let idbP = null;
function idb() {
  if (!idbP) idbP = new Promise((res, rej) => {
    const r = indexedDB.open(IDB_NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return idbP;
}
async function idbGet(key) {
  const d = await idb();
  return new Promise((res, rej) => { const q = d.transaction(STORE).objectStore(STORE).get(key); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
}
async function idbSet(key, val) {
  const d = await idb();
  return new Promise((res, rej) => {
    const tx = d.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(val, key);
    tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
  });
}
async function idbDel(key) {
  const d = await idb();
  return new Promise((res, rej) => { const tx = d.transaction(STORE, 'readwrite'); tx.objectStore(STORE).delete(key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}

let cache = null;
let queue = Promise.resolve();   // perubahan dijalankan berurutan
async function readDB() {
  if (!cache) cache = Object.assign(EMPTY_DB(), (await idbGet('db')) || {});
  return cache;
}
async function writeDB(db) { cache = db; await idbSet('db', db); }
async function snapshot(reason) {
  const db = await readDB();
  const list = (await idbGet('snapshots')) || [];
  const key = 'snap-' + new Date().toISOString() + '-' + reason;
  await idbSet(key, JSON.parse(JSON.stringify(db)));
  list.push(key);
  while (list.length > MAX_SNAPSHOTS) await idbDel(list.shift());
  await idbSet('snapshots', list);
  return key;
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ── rute (meniru server.js) ──
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

route('POST', '/sesi', async (b) => {
  const db = await readDB();
  const s = {
    id: nextId(db.sesi), nama_sampel: clip(b.nama_sampel, 200) || 'Tanpa nama', catatan: clip(b.catatan, 2000),
    area_cm2: numOrNull(b.area_cm2) || 1.12, tanggal: validDate(b.tanggal || '') ? b.tanggal : localDate(),
    jenis_sel: clip(b.jenis_sel, 100), hari_kultur: clip(b.hari_kultur, 20), operator: clip(b.operator, 100),
    jumlah_well: numOrNull(b.jumlah_well), created_at: new Date().toISOString()
  };
  db.sesi.push(s); await writeDB(db); return s;
});
route('POST', '/blanko', async (b) => {
  const db = await readDB();
  const row = { id: nextId(db.blanko), sesi_id: b.sesi_id, r_avg: b.r_avg, r_sd: b.r_sd || 0, idx_dari: b.idx_dari || 0,
                idx_sampai: b.idx_sampai || 0, n: b.n || 0, created_at: new Date().toISOString() };
  db.blanko.push(row); await writeDB(db); return row;
});
route('POST', '/teer', async (b) => {
  const db = await readDB();
  const row = { id: nextId(db.teer), sesi_id: b.sesi_id, well_id: b.well_id ?? null, r_sel: b.r_sel, r_sel_sd: b.r_sel_sd || 0,
                r_blanko: b.r_blanko, area_cm2: b.area_cm2, teer: b.teer, teer_sd: b.teer_sd || 0, idx_dari: b.idx_dari || 0,
                idx_sampai: b.idx_sampai || 0, n: b.n || 0, created_at: new Date().toISOString() };
  db.teer.push(row); await writeDB(db); return row;
});
route('POST', '/rawdata', async (b) => {
  const db = await readDB();
  const row = { id: nextId(db.rawdata), sesi_id: b.sesi_id, well_id: b.well_id ?? null, mode: b.mode, data: b.data || [],
                created_at: new Date().toISOString() };
  db.rawdata.push(row); await writeDB(db); return { ok: true, id: row.id };
});
route('GET', '/sesi', async () => {
  const db = await readDB();
  return db.sesi.map(s => ({ ...normSesi(s), ...summarize(db, Number(s.id)) }));
});
route('POST', '/sesi/hapus', async (b) => {
  const db = await readDB();
  const ids = new Set((Array.isArray(b && b.ids) ? b.ids : []).map(Number).filter(Number.isFinite));
  if (!ids.size) throw new HttpError(400, 'No session selected.');
  const n = db.sesi.filter(x => ids.has(Number(x.id))).length;
  if (!n) throw new HttpError(404, 'Session not found.');
  const cadangan = await snapshot('before-delete');
  db.sesi = db.sesi.filter(x => !ids.has(Number(x.id)));
  for (const k of ['blanko', 'teer', 'rawdata']) db[k] = db[k].filter(x => !ids.has(Number(x.sesi_id)));
  await writeDB(db); return { ok: true, cadangan, dihapus: n };
});
route('GET', '/sesi/:id', async (b, p) => {
  const db = await readDB();
  const id = Number(p.id);
  const s = db.sesi.find(x => Number(x.id) === id);
  if (!s) throw new HttpError(404, 'Session not found.');
  const pairs = pairRaw(db, id);
  return {
    sesi: { ...normSesi(s), ...summarize(db, id) },
    blanko: db.blanko.filter(x => Number(x.sesi_id) === id).map(x => ({ ...x, raw_id: pairs.blank.get(x.id) ?? null })),
    teer: db.teer.filter(x => Number(x.sesi_id) === id).map(x => ({ ...x, raw_id: pairs.cell.get(x.id) ?? null })),
    rawdata: db.rawdata.filter(r => Number(r.sesi_id) === id)
  };
});
route('PATCH', '/sesi/:id', async (b, p) => {
  const db = await readDB();
  const id = Number(p.id);
  const s = db.sesi.find(x => Number(x.id) === id);
  if (!s) throw new HttpError(404, 'Session not found.');
  b = b || {};
  if ('tanggal' in b && !validDate(b.tanggal || '')) throw new HttpError(400, 'Date must be YYYY-MM-DD.');
  if ('nama_sampel' in b) s.nama_sampel = clip(b.nama_sampel, 200) || 'Tanpa nama';
  if ('catatan' in b) s.catatan = clip(b.catatan, 2000);
  if ('jenis_sel' in b) s.jenis_sel = clip(b.jenis_sel, 100);
  if ('hari_kultur' in b) s.hari_kultur = clip(b.hari_kultur, 20);
  if ('operator' in b) s.operator = clip(b.operator, 100);
  if ('tanggal' in b) s.tanggal = b.tanggal;
  s.diperbarui = new Date().toISOString();
  await writeDB(db); return { ...normSesi(s), ...summarize(db, id) };
});
route('DELETE', '/sesi/:id', async (b, p) => {
  const db = await readDB();
  const id = Number(p.id);
  if (!db.sesi.some(x => Number(x.id) === id)) throw new HttpError(404, 'Session not found.');
  const cadangan = await snapshot('before-delete');
  db.sesi = db.sesi.filter(x => Number(x.id) !== id);
  for (const k of ['blanko', 'teer', 'rawdata']) db[k] = db[k].filter(x => Number(x.sesi_id) !== id);
  await writeDB(db); return { ok: true, cadangan };
});
for (const [tabel, kunci] of [['teer', 'cell'], ['blanko', 'blank']]) {
  route('DELETE', `/${tabel}/:id`, async (b, p) => {
    const db = await readDB();
    const id = Number(p.id);
    const row = db[tabel].find(x => Number(x.id) === id);
    if (!row) throw new HttpError(404, 'Entry not found.');
    const cadangan = await snapshot('before-delete');
    const rawId = pairRaw(db, Number(row.sesi_id))[kunci].get(id);
    db[tabel] = db[tabel].filter(x => Number(x.id) !== id);
    if (rawId != null) db.rawdata = db.rawdata.filter(r => Number(r.id) !== Number(rawId));
    await writeDB(db); return { ok: true, cadangan };
  });
}
route('GET', '/hasil', async () => {
  const db = await readDB();
  return { sesi: db.sesi.map(s => ({ ...normSesi(s), ...summarize(db, Number(s.id)) })), teer: db.teer };
});
route('POST', '/impor', async (b) => {
  let inc;
  try { inc = normalizeIncoming(b && b.db); } catch (e) { throw new HttpError(400, e.message); }
  const mode = b.mode === 'ganti' ? 'ganti' : 'gabung';
  const cur = await readDB();
  if (mode === 'gabung') {
    const { db, stat } = mergeDB(cur, inc);
    if (!b.dryRun) { await snapshot('before-import'); await writeDB(db); }
    return { mode, dryRun: !!b.dryRun, ...stat };
  }
  const stat = { sesi_baru: inc.sesi.length, sesi_dilewati: 0, blanko: inc.blanko.length, teer: inc.teer.length, rawdata: inc.rawdata.length };
  let cadangan = null;
  if (!b.dryRun) {
    cadangan = await snapshot('before-replace');
    await writeDB({ ...EMPTY_DB(), sesi: inc.sesi, blanko: inc.blanko, teer: inc.teer, rawdata: inc.rawdata });
  }
  return { mode, dryRun: !!b.dryRun, cadangan, ...stat };
});
route('GET', '/info', async () => {
  const db = await readDB();
  const size = new Blob([JSON.stringify(db)]).size;
  return { dbPath: 'This phone (browser storage)', dataDir: 'This phone (browser storage)', backupDir: `Last ${MAX_SNAPSHOTS} safety copies kept in the app`,
           sizeBytes: size, counts: Object.fromEntries(KEYS.map(k => [k, db[k].length])) };
});

// ── backup: dipanggil langsung oleh UI (bukan lewat link unduhan) ──
window.teerLocalDB = {
  async exportJSON() { return JSON.stringify(await readDB(), null, 2); },
  backupName: () => `teer_db_${localDate()}.json`
};

// ── fetch shim ──
const API_BASE = location.origin + '/api';
const realFetch = window.fetch.bind(window);
window.fetch = async function (input, init = {}) {
  const url = typeof input === 'string' ? input : input.url;
  if (!url.startsWith(API_BASE)) return realFetch(input, init);
  const path = url.slice(API_BASE.length).split('?')[0] || '/';
  const method = (init.method || 'GET').toUpperCase();
  let body = null;
  if (init.body) { try { body = JSON.parse(init.body); } catch (e) { body = null; } }
  const json = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } });
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = path.match(r.re);
    if (!m) continue;
    const run = queue.then(() => r.fn(body || {}, m.groups || {}));
    queue = run.catch(() => {});
    try { return json(200, await run); }
    catch (e) { return json(e.status || 500, { error: e.message }); }
  }
  return json(404, { error: 'Not found: ' + method + ' ' + path });
};
})();
