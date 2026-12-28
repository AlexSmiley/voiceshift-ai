/** Spectrum history drawn as rows of fine bars receding into the distance, newest in front. */
export const BINS = 112;
const ROWS = 44;
const SIZE = 2048;
const LOW = 60;
const HIGH = 6000;

const cos = Float32Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE));
const sin = Float32Array.from({ length: SIZE / 2 }, (_, i) => Math.sin((2 * Math.PI * i) / SIZE));
const hann = Float32Array.from(
  { length: SIZE },
  (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE),
);

function magnitudes(samples) {
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  for (let i = 0, j = 0; i < SIZE; i++) {
    re[j] = (samples[i] || 0) * hann[i];
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
  }
  for (let len = 2; len <= SIZE; len <<= 1) {
    const half = len >> 1;
    const step = SIZE / len;
    for (let start = 0; start < SIZE; start += len) {
      for (let k = 0; k < half; k++) {
        const a = start + k;
        const b = a + half;
        const c = cos[k * step];
        const s = -sin[k * step];
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
  return re.map((v, i) => (i < SIZE / 2 ? (Math.hypot(v, im[i]) * 4) / SIZE : 0));
}

const frequency = (bin) => LOW * Math.pow(HIGH / LOW, bin / BINS);

/** One row: loudness from 0 to 1 per pitch band, on a 60 dB scale, and the loudest frequency. */
export function spectrum(samples, rate) {
  const mags = magnitudes(samples);
  const row = new Float32Array(BINS);
  for (let bin = 0; bin < BINS; bin++) {
    const from = (frequency(bin) * SIZE) / rate;
    const to = Math.max(from + 1, (frequency(bin + 1) * SIZE) / rate);
    let top = 0;
    for (let i = Math.floor(from); i < to; i++) top = Math.max(top, mags[i]);
    row[bin] = Math.max(0, Math.min(1, 1 + Math.log10(top + 1e-9) / 3));
  }
  let peak = 1;
  for (let i = 2; i < SIZE / 2; i++) if (mags[i] > mags[peak]) peak = i;
  return { row, loudest: mags[peak] > 0.004 ? (peak * rate) / SIZE : 0 };
}

export class Terrain {
  constructor(canvas) {
    this.canvas = canvas;
    this.rows = [];
    this.before = null;
    new ResizeObserver(() => this.draw()).observe(canvas);
  }
  clear() {
    this.rows = [];
    this.before = null;
  }
  push(row) {
    this.rows.unshift(row);
    this.rows.length = Math.min(this.rows.length, ROWS);
  }
  draw() {
    const { canvas } = this;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    if (
      canvas.width !== Math.round(width * ratio) ||
      canvas.height !== Math.round(height * ratio)
    ) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const g = canvas.getContext('2d');
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, width, height);
    const front = height - 46;
    const tall = height * 0.56;
    const at = (depth) => {
      const scale = 1 / (1 + depth * 1.5);
      return { scale, y: front - (1 - scale) * height * 0.95, half: (width / 2 - 22) * scale };
    };
    const x = (bin, place) => width / 2 + (bin / BINS - 0.5) * 2 * place.half;

    // floor: one line per octave
    g.fillStyle = '#92a9bc';
    g.font = '12px "IBM Plex Sans", sans-serif';
    g.textAlign = 'center';
    g.strokeStyle = 'rgba(160, 208, 245, .13)';
    for (const hz of [100, 200, 400, 800, 1600, 3200]) {
      const bin = (BINS * Math.log(hz / LOW)) / Math.log(HIGH / LOW);
      const near = at(0);
      const far = at(1);
      g.beginPath();
      g.moveTo(x(bin, near), near.y + 8);
      g.lineTo(x(bin, far), far.y);
      g.stroke();
      if (width > 480 || hz !== 200) g.fillText(`${hz} Hz`, x(bin, near), front + 28);
    }
    for (let r = this.rows.length - 1; r >= 0; r--) {
      const place = at(r / ROWS);
      const row = this.rows[r];
      const fade = Math.pow(1 - r / ROWS, 1.3);
      for (let bin = 0; bin < BINS; bin++) {
        const v = row[bin];
        const h = Math.max(1, v * v * tall * place.scale);
        const heat = Math.min(1, v * v * 2.1);
        const red = 40 + 200 * heat * heat;
        const green = 110 + 135 * heat;
        g.fillStyle = `rgba(${red | 0}, ${green | 0}, ${(170 + 85 * heat) | 0}, ${(0.12 + 0.88 * v) * (r ? 0.22 + 0.74 * fade : 1)})`;
        g.fillRect(x(bin + 0.5, place), place.y - h, r ? Math.max(0.8, 1.6 * place.scale) : 2, h);
      }
    }
    if (this.before) {
      const place = at(0);
      g.strokeStyle = 'rgba(255, 255, 255, .75)';
      g.lineWidth = 1;
      g.beginPath();
      this.before.forEach((v, bin) => g.lineTo(x(bin + 0.5, place), place.y - v * v * tall));
      g.stroke();
    }
  }
}
