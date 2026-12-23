// A quiet original backing track, synthesised here so there is nothing to license. Returns a 16-bit stereo WAV.
const RATE = 44_100, BEAT = 60 / 96;
const CHORDS = [[45, 57, 60, 64, 67], [41, 53, 57, 60, 64], [48, 55, 60, 64, 71], [43, 55, 59, 62, 69]]; // Am7 Fmaj7 Cmaj7 G9
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

export function makeTrack(seconds: number, clicks: number[]) {
  const n = Math.ceil(seconds * RATE), L = new Float32Array(n), R = new Float32Array(n);
  const add = (i: number, v: number, pan = 0) => { if (i >= 0 && i < n) { L[i] += v * (1 - Math.max(0, pan)); R[i] += v * (1 + Math.min(0, pan)); } };
  const bar = BEAT * 4;
  for (let b = 0; b * bar < seconds; b++) {
    const chord = CHORDS[b % 4], t0 = b * bar, full = t0 > bar * 4 && t0 < seconds - bar * 3;
    // Pad: soft detuned partials that swell in and out over the bar.
    for (const [k, note] of chord.entries()) for (const det of [-0.06, 0.06]) {
      const f = hz(note + det), s = Math.floor(t0 * RATE), len = Math.floor((bar + 0.9) * RATE);
      for (let i = 0; i < len; i++) {
        const t = i / RATE, env = Math.min(1, t / 0.8) * Math.min(1, (bar + 0.9 - t) / 0.9), p = 2 * Math.PI * f * t;
        add(s + i, (Math.sin(p) + 0.22 * Math.sin(2 * p) + 0.08 * Math.sin(3 * p)) * env * (k ? 0.017 : 0.034), det > 0 ? 0.5 : -0.5);
      }
    }
    // Plucks, with two echoes.
    if (b >= 2) for (let e = 0; e < 8; e++) {
      if (!full && e % 2) continue;
      const f = hz(chord[1 + ((e * 3 + b) % 4)] + 12), at = t0 + e * BEAT / 2;
      for (const [d, g] of [[0, 1], [BEAT * 0.75, 0.38], [BEAT * 1.5, 0.15]]) for (let i = 0, s = Math.floor((at + d) * RATE); i < RATE * 0.5; i++) {
        const t = i / RATE; add(s + i, Math.sin(2 * Math.PI * f * t + 1.2 * Math.exp(-t * 18) * Math.sin(4 * Math.PI * f * t)) * Math.exp(-t * 9) * Math.min(1, t * 400) * 0.05 * g, d ? 0.6 : e % 2 ? 0.25 : -0.25);
      }
    }
    // Soft kick and a brushed hat.
    if (full) for (let e = 0; e < 4; e++) {
      const s = Math.floor((t0 + e * BEAT) * RATE);
      if (e % 2 === 0) for (let i = 0; i < RATE * 0.22; i++) { const t = i / RATE; add(s + i, Math.sin(2 * Math.PI * (46 * t + 3.2 * (1 - Math.exp(-t * 26)))) * Math.exp(-t * 15) * 0.17); }
      const h = Math.floor(s + BEAT * RATE / 2); let prev = 0;
      for (let i = 0; i < RATE * 0.05; i++) { const w = Math.random() * 2 - 1; add(h + i, (w - prev) * Math.exp(-i / RATE * 85) * 0.009, 0.2); prev = w; }
    }
  }
  for (const c of clicks) for (let i = 0, s = Math.floor(c * RATE); i < RATE * 0.03; i++) { const t = i / RATE; add(s + i, (Math.sin(2 * Math.PI * 1900 * t) * 0.5 + (Math.random() - 0.5) * 0.6) * Math.exp(-t * 240) * 0.11); }
  const buf = Buffer.alloc(44 + n * 4);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write("WAVEfmt ", 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write("data", 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) { const g = Math.min(1, i / RATE / 1.5, (n - i) / RATE / 3.5) * 1.5; buf.writeInt16LE(Math.round(Math.tanh(L[i] * g) * 32_000), 44 + i * 4); buf.writeInt16LE(Math.round(Math.tanh(R[i] * g) * 32_000), 46 + i * 4); }
  return buf;
}
