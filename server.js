const express = require('express');
const cors    = require('cors');
const path    = require('path');
const fs      = require('fs');

const app  = express();
const PORT = 3000;
const DB_PATH = path.join(__dirname, 'teer_data.json');

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ── Simpan/load DB ke file JSON ──
let db = { sesi: [], blanko: [], teer: [], rawdata: [] };
let idCounters = { sesi: 0, blanko: 0, teer: 0, rawdata: 0 };

function loadDB() {
  if (fs.existsSync(DB_PATH)) {
    try {
      const saved = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
      db = saved.db || db;
      idCounters = saved.idCounters || idCounters;
      console.log(`Database dimuat: ${db.sesi.length} sesi, ${db.teer.length} hasil TEER`);
    } catch (e) { console.log('Database baru dibuat.'); }
  }
}

function saveDB() {
  fs.writeFileSync(DB_PATH, JSON.stringify({ db, idCounters }, null, 2));
}

function nextId(table) { return ++idCounters[table]; }
function now() { return new Date().toLocaleString('id-ID'); }

loadDB();

// ══════════ SESI ══════════

app.post('/api/sesi', (req, res) => {
  const { nama_sampel, catatan, area_cm2 } = req.body;
  const id = nextId('sesi');
  const sesi = { id, nama_sampel: nama_sampel || 'Tanpa nama', catatan: catatan || '', area_cm2: area_cm2 || 1.12, dibuat: now() };
  db.sesi.push(sesi);
  saveDB();
  res.json({ id });
});

app.get('/api/sesi', (req, res) => {
  res.json([...db.sesi].reverse());
});

app.get('/api/sesi/:id', (req, res) => {
  const id = parseInt(req.params.id);
  const sesi = db.sesi.find(s => s.id === id);
  if (!sesi) return res.status(404).json({ error: 'Sesi tidak ditemukan' });
  const blanko = db.blanko.filter(b => b.sesi_id === id).slice(-1)[0] || null;
  const teer   = db.teer.filter(t => t.sesi_id === id);
  res.json({ sesi, blanko, teer });
});

app.delete('/api/sesi/:id', (req, res) => {
  const id = parseInt(req.params.id);
  db.sesi    = db.sesi.filter(s => s.id !== id);
  db.blanko  = db.blanko.filter(b => b.sesi_id !== id);
  db.teer    = db.teer.filter(t => t.sesi_id !== id);
  db.rawdata = db.rawdata.filter(r => r.sesi_id !== id);
  saveDB();
  res.json({ ok: true });
});

// ══════════ BLANKO ══════════

app.post('/api/blanko', (req, res) => {
  const { sesi_id, r_avg, r_sd, idx_dari, idx_sampai, n } = req.body;
  const id = nextId('blanko');
  db.blanko.push({ id, sesi_id, r_avg, r_sd: r_sd||0, idx_dari: idx_dari||0, idx_sampai: idx_sampai||0, n: n||0, waktu: now() });
  saveDB();
  res.json({ id });
});

app.get('/api/blanko/:sesi_id', (req, res) => {
  const id = parseInt(req.params.sesi_id);
  res.json(db.blanko.filter(b => b.sesi_id === id));
});

// ══════════ HASIL TEER ══════════

app.post('/api/teer', (req, res) => {
  const { sesi_id, r_sel, r_sel_sd, r_blanko, area_cm2, teer, teer_sd, idx_dari, idx_sampai, n } = req.body;
  const id = nextId('teer');
  db.teer.push({ id, sesi_id, r_sel, r_sel_sd: r_sel_sd||0, r_blanko, area_cm2, teer, teer_sd: teer_sd||0, idx_dari: idx_dari||0, idx_sampai: idx_sampai||0, n: n||0, waktu: now() });
  saveDB();
  res.json({ id });
});

app.get('/api/teer/:sesi_id', (req, res) => {
  const id = parseInt(req.params.sesi_id);
  res.json(db.teer.filter(t => t.sesi_id === id));
});

// ══════════ RAW DATA ══════════

app.post('/api/rawdata', (req, res) => {
  const { sesi_id, mode, data } = req.body;
  if (!Array.isArray(data)) return res.status(400).json({ error: 'data harus array' });
  data.forEach(row => {
    db.rawdata.push({ id: nextId('rawdata'), sesi_id, mode, idx: row.idx, r_raw: row.r_raw, r_ma: row.r_ma, vplateau: row.vplateau, waktu: now() });
  });
  saveDB();
  res.json({ ok: true, count: data.length });
});

app.get('/api/rawdata/:sesi_id', (req, res) => {
  const id   = parseInt(req.params.sesi_id);
  const mode = req.query.mode;
  let rows   = db.rawdata.filter(r => r.sesi_id === id);
  if (mode) rows = rows.filter(r => r.mode === mode);
  res.json(rows.sort((a, b) => a.idx - b.idx));
});

// ══════════ START ══════════
app.listen(PORT, () => {
  console.log(`TEER server berjalan di http://localhost:${PORT}`);
  console.log(`Data tersimpan di: teer_data.json`);
});