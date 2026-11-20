// TEER Mobile: koneksi ke Arduino lewat Bluetooth Low Energy (modul HM-10 / BT05 / MLT-BT05)
// atau perangkat demo. Keduanya meniru objek port Web Serial, jadi kode pengukuran
// di halaman utama (toggleConnect, readLoop, parseLine) dipakai apa adanya.
(function () {
'use strict';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const enc = new TextEncoder();

// UART BLE yang umum dipakai modul HM-10 dan klonnya
const UART_SERVICE = 0xffe0;
const UART_CHAR = 0xffe1;
const NAME_PREFIXES = ['HM', 'BT0', 'BT-0', 'MLT', 'HC-0', 'JDY', 'CC41', 'AT-09', 'DSD', 'TEER'];

let current = null;     // port yang sedang dipakai
let portLabel = '';

function streamPair() {
  let ctrl;
  const readable = new ReadableStream({ start(c) { ctrl = c; }, cancel() { ctrl = null; } });
  return { readable, push: chunk => { if (ctrl) try { ctrl.enqueue(chunk); } catch (e) { /* sudah ditutup */ } },
           end: () => { if (ctrl) try { ctrl.close(); } catch (e) { /* abaikan */ } ctrl = null; } };
}

// ── Port BLE ──
class BlePort {
  constructor(device) { this.device = device; this.kind = 'ble'; }
  get label() { return this.device.name || 'Bluetooth device'; }
  async open() {
    const s = streamPair();
    this.readable = s.readable;
    this._s = s;
    this.server = await this.device.gatt.connect();
    let svc;
    try { svc = await this.server.getPrimaryService(UART_SERVICE); }
    catch (e) { throw new Error(`"${this.label}" has no HM-10 style serial service (FFE0). Is it the Bluetooth module on the Arduino?`); }
    this.ch = await svc.getCharacteristic(UART_CHAR);
    this._onValue = e => { const v = e.target.value; s.push(new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength))); };
    this.ch.addEventListener('characteristicvaluechanged', this._onValue);
    await this.ch.startNotifications();
    this._onGone = () => { s.end(); if (current === this) lost(); };
    this.device.addEventListener('gattserverdisconnected', this._onGone);
  }
  async close() {
    if (this.device) this.device.removeEventListener('gattserverdisconnected', this._onGone);
    try { if (this.ch) { this.ch.removeEventListener('characteristicvaluechanged', this._onValue); await this.ch.stopNotifications(); } } catch (e) { /* abaikan */ }
    try { if (this.device.gatt.connected) this.device.gatt.disconnect(); } catch (e) { /* abaikan */ }
    if (this._s) this._s.end();
  }
  getInfo() { return {}; }
}

// ── Perangkat demo: meniru keluaran firmware TEER ──
class DemoPort {
  constructor() { this.kind = 'demo'; this.label = 'Demo'; }
  async open() {
    const s = streamPair();
    this.readable = s.readable;
    this._s = s;
    this.state = { mode: null, well: null, t0: 0, base: 0 };
    this.timer = setInterval(() => s.push(enc.encode(this.line() + '\r\n')), 350);
  }
  line() {
    const st = this.state;
    const mode = (typeof activeMode !== 'undefined' && activeMode === 'blanko') ? 'blank' : 'cell';
    const well = typeof activeWell !== 'undefined' ? activeWell : 1;
    if (mode !== st.mode || well !== st.well) {
      // ganti tahap/well: mulai lagi dari transien
      st.mode = mode; st.well = well; st.t0 = Date.now();
      st.base = mode === 'blank' ? 2950 : 2950 + 180 + ((well * 37) % 9) * 22;
    }
    const t = (Date.now() - st.t0) / 1000;
    const transient = 650 * Math.exp(-t / 2.2);           // awal pengukuran belum stabil
    const drift = 4 * Math.sin(t / 9);
    const noise = (Math.random() - 0.5) * 18;
    const r = st.base + transient + drift + noise;
    const cal = r * 0.985 - 6;
    const vpl = 1023 * r / (r + 4700);
    return `R_raw=${r.toFixed(2)} Ohm | R_cal=${cal.toFixed(2)} Ohm | MovAvg_cal=${cal.toFixed(2)} Ohm | Vplateau=${vpl.toFixed(1)}`;
  }
  async close() { clearInterval(this.timer); if (this._s) this._s.end(); }
  getInfo() { return {}; }
}

// ── Port BLE versi app Android (plugin Capacitor, karena WebView tidak punya Web Bluetooth) ──
const NATIVE = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
const uuid16 = n => `0000${n.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb`;
const SVC = uuid16(UART_SERVICE), CHR = uuid16(UART_CHAR);
const BL = () => NATIVE && Capacitor.Plugins && Capacitor.Plugins.BluetoothLe;
function hexToBytes(hex) {
  const clean = String(hex || '').replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(clean.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.substr(i * 2, 2), 16);
  return out;
}
let bleReady = null;
const bleInit = () => (bleReady = bleReady || BL().initialize({}).catch(e => { bleReady = null; throw e; }));

class NativeBlePort {
  constructor(dev) { this.id = dev.deviceId; this.kind = 'ble'; this.label = dev.name || 'Bluetooth device'; }
  async open() {
    const P = BL(), id = this.id, s = streamPair();
    this.readable = s.readable; this._s = s;
    this.lGone = await P.addListener('disconnected|' + id, () => { s.end(); if (current === this) lost(); });
    await P.connect({ deviceId: id, timeout: 12000 });
    this.lData = await P.addListener(`notification|${id}|${SVC}|${CHR}`, ev => s.push(hexToBytes(ev && ev.value)));
    try { await P.startNotifications({ deviceId: id, service: SVC, characteristic: CHR }); }
    catch (e) {
      await this.close();
      throw new Error(`"${this.label}" has no HM-10 style serial service (FFE0). Is it the Bluetooth module on the Arduino?`);
    }
  }
  async close() {
    const P = BL(), id = this.id;
    for (const l of [this.lGone, this.lData]) try { if (l) await l.remove(); } catch (e) { /* abaikan */ }
    this.lGone = this.lData = null;
    try { await P.stopNotifications({ deviceId: id, service: SVC, characteristic: CHR }); } catch (e) { /* abaikan */ }
    try { await P.disconnect({ deviceId: id }); } catch (e) { /* abaikan */ }
    if (this._s) this._s.end();
  }
  getInfo() { return {}; }
}

function lost() {
  const label = portLabel;
  if (window.toast) toast('Connection lost (' + (label || 'Bluetooth') + '). Check that the module is powered and in range.', { type: 'err' });
  if (typeof port !== 'undefined' && port) toggleConnect();
}

const bleOK = NATIVE ? !!BL() : !!(navigator.bluetooth && navigator.bluetooth.requestDevice);

async function pickBle(all) {
  if (NATIVE) {
    try { await bleInit(); }
    catch (e) { throw new Error('Bluetooth permission was not given. Allow "Nearby devices" (and Location on older Android) for this app in Settings.'); }
    try { if (!(await BL().isEnabled()).value) await BL().requestEnable(); } catch (e) { /* lanjut, requestDevice akan gagal sendiri */ }
    const opts = all ? { optionalServices: [SVC] } : { services: [SVC], optionalServices: [SVC] };
    try { return new NativeBlePort(await BL().requestDevice(opts)); }
    catch (e) {
      if (/cancel|no device/i.test(e.message || '')) throw Object.assign(new Error('No device selected.'), { name: 'NotFoundError' });
      throw e;
    }
  }
  const opts = all
    ? { acceptAllDevices: true, optionalServices: [UART_SERVICE] }
    : { filters: [{ services: [UART_SERVICE] }, ...NAME_PREFIXES.map(namePrefix => ({ namePrefix }))], optionalServices: [UART_SERVICE] };
  const dev = await navigator.bluetooth.requestDevice(opts);
  return new BlePort(dev);
}

// Pilihan sumber data, tampil saat tombol Connect ditekan
function chooseSource() {
  return new Promise(resolve => {
    const body = document.createElement('div');
    body.innerHTML = `
      <p class="modal-text">Where should the data come from?</p>
      <div class="src-list">
        <button class="src-item" data-v="ble" ${bleOK ? '' : 'disabled'}>
          <span class="src-ic">📶</span>
          <span><span class="src-t">Bluetooth module</span>
          <span class="src-d">${bleOK ? 'HM-10 / BT05 module on the Arduino' : 'Not available here. Open this app in Chrome on Android with Bluetooth on.'}</span></span>
        </button>
        <button class="src-item" data-v="demo">
          <span class="src-ic">🧪</span>
          <span><span class="src-t">Demo device</span><span class="src-d">Simulated readings to try the app without hardware</span></span>
        </button>
      </div>
      ${bleOK ? '<button class="linkish" data-v="ble-all">Module not listed? Show all Bluetooth devices</button>' : ''}`;
    let pick = null;
    teerModal({
      title: 'Connect', body, buttons: [{ label: 'Cancel', value: 'x' }],
      onMount: (root, btn) => root.addEventListener('click', e => {
        const b = e.target.closest('[data-v]');
        if (!b || b.disabled) return;
        pick = b.dataset.v; btn.x.click();
      })
    }).then(() => resolve(pick));
  });
}

const notFound = msg => Object.assign(new Error(msg), { name: 'NotFoundError' });

window.teerSerial = {
  async requestPort() {
    const src = await chooseSource();
    if (!src) throw notFound('No source selected.');
    let p;
    if (src === 'demo') p = new DemoPort();
    else {
      try { p = await pickBle(src === 'ble-all'); }
      catch (e) {
        if (e.name === 'NotFoundError') throw notFound('No device selected.');
        throw new Error(e.message.includes('globally disabled') || e.name === 'NotAllowedError'
          ? 'Bluetooth is off or blocked. Turn on Bluetooth and Location, then allow Chrome to use them.' : e.message);
      }
    }
    current = p;
    portLabel = p.label;
    window.teerPortLabel = portLabel;
    const origClose = p.close.bind(p);
    p.close = async () => { if (current === p) current = null; await origClose(); };
    return p;
  }
};

// ── Seret di grafik dengan jari: ubah sentuhan jadi event mouse yang sudah dipakai halaman ──
function bridgeTouch(canvas) {
  if (canvas.dataset.touchBridge) return;
  canvas.dataset.touchBridge = '1';
  const fire = (target, type, t) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: t.clientX, clientY: t.clientY, button: 0 }));
  let active = false, sx = 0, sy = 0, decided = false;
  canvas.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) return;
    const t = e.touches[0];
    active = true; decided = false; sx = t.clientX; sy = t.clientY;
  }, { passive: true });
  canvas.addEventListener('touchmove', e => {
    if (!active) return;
    const t = e.touches[0];
    if (!decided) {
      const dx = Math.abs(t.clientX - sx), dy = Math.abs(t.clientY - sy);
      if (dx < 6 && dy < 6) return;
      decided = true;
      if (dy > dx) { active = false; return; }          // gerak vertikal = scroll halaman
      fire(canvas, 'mousedown', { clientX: sx, clientY: sy });
    }
    e.preventDefault();
    fire(document, 'mousemove', t);
  }, { passive: false });
  const end = e => {
    if (active && decided) { e.preventDefault(); fire(document, 'mouseup', e.changedTouches[0]); }
    active = false;
  };
  canvas.addEventListener('touchend', end, { passive: false });
  canvas.addEventListener('touchcancel', end, { passive: false });
}
document.querySelectorAll('.chart-canvas-wrap canvas').forEach(bridgeTouch);

// ── Layar tetap menyala selama terhubung ──
let wakeLock = null;
async function keepAwake(on) {
  if (NATIVE && Capacitor.Plugins.KeepAwake) {
    try { await (on ? Capacitor.Plugins.KeepAwake.keepAwake() : Capacitor.Plugins.KeepAwake.allowSleep()); } catch (e) { /* abaikan */ }
    return;
  }
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { /* tidak didukung / ditolak */ }
}
const _setStatus2 = window.setStatus;
window.setStatus = function (state) { _setStatus2(state); keepAwake(state === 'connected'); };
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && typeof port !== 'undefined' && port) keepAwake(true);
});

// Di HP detail sesi ada di bawah daftar: gulir ke sana setelah sesi dipilih
document.addEventListener('click', e => {
  if (!e.target.closest('.hist-item') || window.innerWidth > 760) return;
  if (document.querySelector('#histBulk') && document.querySelector('#histBulk').style.display !== 'none') return;
  setTimeout(() => { const d = $('histDetail'); if (d && d.style.display !== 'none') d.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 450);
});

// ── Simpan file (Excel, backup JSON) di app Android: tulis ke cache lalu buka menu Share ──
if (NATIVE) {
  const FS = Capacitor.Plugins.Filesystem, SH = Capacitor.Plugins.Share;
  window.teerSaveFile = async function (name, { base64, text }) {
    try {
      const data = base64 != null ? base64 : btoa(unescape(encodeURIComponent(text)));
      const r = await FS.writeFile({ path: name, data, directory: 'CACHE' });
      await SH.share({ title: name, dialogTitle: 'Save or send ' + name, files: [r.uri] });
    } catch (e) {
      if (!/cancel/i.test(e.message || '')) toast('Could not save ' + name + ': ' + e.message, { type: 'err' });
    }
  };
  if (window.XLSX) {
    XLSX.writeFile = (wb, name) => window.teerSaveFile(name, { base64: XLSX.write(wb, { bookType: 'xlsx', type: 'base64' }) });
  }
}
})();
