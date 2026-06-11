const express = require('express');
const cors    = require('cors');
const fs      = require('fs');
const path    = require('path');

const app  = express();
const PORT = 3000;
const DB   = path.join(__dirname, 'data', 'db.json');

// ── middleware ──
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ── db helpers ──
function readDB() {
  if (!fs.existsSync(DB)) return { sesi: [], blanko: [], teer: [], rawdata: [] };
  return JSON.parse(fs.readFileSync(DB, 'utf8'));
}

function writeDB(data) {
  fs.mkdirSync(path.dirname(DB), { recursive: true });
  fs.writeFileSync(DB, JSON.stringify(data, null, 2));
}

// ── POST /api/sesi ──
app.post('/api/sesi', (req, res) => {
  const db   = readDB();
  const sesi = {
    id:          db.sesi.length + 1,
    nama_sampel: req.body.nama_sampel || 'Tanpa nama',
    catatan:     req.body.catatan     || '',
    area_cm2:    req.body.area_cm2    || 1.12,
    created_at:  new Date().toISOString()
  };
  db.sesi.push(sesi);
  writeDB(db);
  res.json(sesi);
});

// ── POST /api/blanko ──
app.post('/api/blanko', (req, res) => {
  const db     = readDB();
  const blanko = {
    id:         db.blanko.length + 1,
    sesi_id:    req.body.sesi_id,
    r_avg:      req.body.r_avg,
    r_sd:       req.body.r_sd       || 0,
    idx_dari:   req.body.idx_dari   || 0,
    idx_sampai: req.body.idx_sampai || 0,
    n:          req.body.n          || 0,
    created_at: new Date().toISOString()
  };
  db.blanko.push(blanko);
  writeDB(db);
  res.json(blanko);
});

// ── POST /api/teer ──
app.post('/api/teer', (req, res) => {
  const db   = readDB();
  const teer = {
    id:         db.teer.length + 1,
    sesi_id:    req.body.sesi_id,
    r_sel:      req.body.r_sel,
    r_sel_sd:   req.body.r_sel_sd   || 0,
    r_blanko:   req.body.r_blanko,
    area_cm2:   req.body.area_cm2,
    teer:       req.body.teer,
    teer_sd:    req.body.teer_sd    || 0,
    idx_dari:   req.body.idx_dari   || 0,
    idx_sampai: req.body.idx_sampai || 0,
    n:          req.body.n          || 0,
    created_at: new Date().toISOString()
  };
  db.teer.push(teer);
  writeDB(db);
  res.json(teer);
});

// ── POST /api/rawdata ──
app.post('/api/rawdata', (req, res) => {
  const db  = readDB();
  const raw = {
    id:         db.rawdata.length + 1,
    sesi_id:    req.body.sesi_id,
    mode:       req.body.mode,
    data:       req.body.data || [],
    created_at: new Date().toISOString()
  };
  db.rawdata.push(raw);
  writeDB(db);
  res.json({ ok: true, id: raw.id });
});

// ── GET / ──
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'teer_app.html'));
});

// ── GET /api/sesi ──
app.get('/api/sesi', (req, res) => {
  const db = readDB();
  res.json(db.sesi);
});

app.listen(PORT, () => {
  console.log(`TEER backend running at http://localhost:${PORT}`);
});
