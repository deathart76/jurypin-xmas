// 효과음과 배경음 합성. 배경음 선율은 저작권이 만료된 캐럴(Jingle Bells 1857, Deck the Halls 16세기)을 직접 편곡했다.
import { writeFileSync } from 'node:fs';

const TAU = Math.PI * 2;
const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);
let state = 20261225;
const noise = () => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 2147483648 - 1;
};

class Track {
  constructor(seconds, rate, loop = false) {
    this.rate = rate;
    this.loop = loop;
    this.data = new Float32Array(Math.ceil(seconds * rate));
  }
  // 반복 재생하는 음악은 끝을 넘는 잔향을 앞으로 돌려 이음매를 없앤다.
  add(start, dur, fn) {
    const first = Math.round(start * this.rate);
    const n = Math.round(dur * this.rate);
    for (let i = 0; i < n; i++) {
      let at = first + i;
      if (at >= this.data.length) {
        if (!this.loop) break;
        at %= this.data.length;
      }
      this.data[at] += fn(i / this.rate, i / n);
    }
  }
  bell(start, midi, dur, vol) {
    const f = freq(midi);
    this.add(start, dur, (t, p) => {
      const env = Math.min(1, t / 0.004) * Math.exp(-4.6 * p) * (1 - p);
      return vol * env * (Math.sin(TAU * f * t) + 0.36 * Math.exp(-7 * p) * Math.sin(TAU * f * 2.76 * t) + 0.22 * Math.sin(TAU * f * 2 * t));
    });
  }
  pluck(start, midi, dur, vol) {
    const f = freq(midi);
    this.add(start, dur, (t, p) => vol * Math.min(1, t / 0.008) * Math.exp(-4 * p) * (1 - p) * (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 2 * t) + 0.12 * Math.sin(TAU * f * 3 * t)));
  }
  // 썰매 방울: 높은 음 여러 개를 짧게 겹친다.
  sleigh(start, vol) {
    for (const f of [3710, 4430, 5230, 6170]) this.add(start, 0.12, (t, p) => vol * 0.25 * Math.exp(-6 * p) * Math.sin(TAU * f * t) * (0.7 + 0.3 * noise()));
  }
  sweep(start, dur, f0, f1, vol, curve = 1) {
    let ph = 0;
    this.add(start, dur, (t, p) => {
      ph += (TAU * (f0 + (f1 - f0) * p ** curve)) / this.rate;
      return vol * Math.min(1, t / 0.005) * (1 - p) ** 1.5 * Math.sin(ph);
    });
  }
  // 간단한 저역 통과 잡음(바람·물·눈)
  hiss(start, dur, vol, smooth, shape = (p) => (1 - p) ** 2) {
    let v = 0;
    this.add(start, dur, (t, p) => {
      v += (noise() - v) * smooth;
      return vol * shape(p) * v;
    });
  }
  wav() {
    let peak = 0;
    for (const v of this.data) peak = Math.max(peak, Math.abs(v));
    const gain = peak > 0.92 ? 0.92 / peak : 1;
    const n = this.data.length;
    const out = Buffer.alloc(44 + n * 2);
    out.write('RIFF');
    out.writeUInt32LE(36 + n * 2, 4);
    out.write('WAVEfmt ', 8);
    out.writeUInt32LE(16, 16);
    out.writeUInt16LE(1, 20);
    out.writeUInt16LE(1, 22);
    out.writeUInt32LE(this.rate, 24);
    out.writeUInt32LE(this.rate * 2, 28);
    out.writeUInt16LE(2, 32);
    out.writeUInt16LE(16, 34);
    out.write('data', 36);
    out.writeUInt32LE(n * 2, 40);
    for (let i = 0; i < n; i++) out.writeInt16LE(Math.round(this.data[i] * gain * 32000), 44 + i * 2);
    return out;
  }
}

// [음, 박자] 나열. 0 은 쉼표.
const JINGLE = [
  [76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
  [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5], [76, 1], [74, 1], [74, 1], [76, 1], [74, 2], [79, 2],
  [76, 1], [76, 1], [76, 2], [76, 1], [76, 1], [76, 2], [76, 1], [79, 1], [72, 1.5], [74, 0.5], [76, 4],
  [77, 1], [77, 1], [77, 1.5], [77, 0.5], [77, 1], [76, 1], [76, 1], [76, 0.5], [76, 0.5], [79, 1], [79, 1], [77, 1], [74, 1], [72, 4],
];
const JINGLE_CHORDS = 'C C C C F C D G C C C C F C G C';
const DECK_A = [[79, 1.5], [77, 0.5], [76, 1], [74, 1], [72, 1], [74, 1], [76, 1], [72, 1], [74, 0.5], [76, 0.5], [77, 0.5], [74, 0.5], [76, 1.5], [74, 0.5], [72, 1], [71, 1], [72, 2]];
const DECK = [
  ...DECK_A, ...DECK_A,
  [74, 1.5], [76, 0.5], [77, 1], [74, 1], [76, 1.5], [77, 0.5], [79, 1], [74, 1], [76, 0.5], [78, 0.5], [79, 1], [81, 0.5], [83, 0.5], [84, 1], [83, 1], [81, 1], [79, 2],
  [79, 1.5], [77, 0.5], [76, 1], [74, 1], [72, 1], [74, 1], [76, 1], [72, 1], [81, 0.5], [81, 0.5], [81, 0.5], [81, 0.5], [79, 1.5], [77, 0.5], [76, 1], [74, 1], [72, 2],
];
const DECK_CHORDS = 'C C G C C C G C G C D G C C F C';
const CHORD = { C: [48, 60, 64, 67], F: [41, 60, 65, 69], G: [43, 59, 62, 67], D: [50, 60, 62, 66] };

function music() {
  const beat = 0.285;
  const beats = 128;
  const t = new Track(beat * beats, 16000, true);
  const play = (offset, notes, chords) => {
    let b = offset;
    for (const [midi, len] of notes) {
      t.bell(b * beat, midi, Math.max(0.7, len * beat * 2), 0.3);
      t.bell(b * beat, midi + 12, 0.5, 0.06);
      b += len;
    }
    if (b - offset !== 64) throw new Error(`선율 박자 합계가 64가 아닙니다: ${b - offset}`);
    chords.split(' ').forEach((name, bar) => {
      const [bass, ...up] = CHORD[name];
      const at = (offset + bar * 4) * beat;
      t.pluck(at, bass, 0.7, 0.24);
      t.pluck(at + 2 * beat, bass + 7, 0.6, 0.17);
      for (const k of [1, 3]) for (const m of up) t.pluck(at + k * beat, m, 0.35, 0.06);
      for (let k = 0; k < 8; k++) t.sleigh(at + k * beat * 0.5, k % 2 ? 0.05 : 0.1);
    });
  };
  play(0, JINGLE, JINGLE_CHORDS);
  play(64, DECK, DECK_CHORDS);
  return t;
}

const RATE = 22050;
const make = (seconds, fn) => {
  const t = new Track(seconds, RATE);
  fn(t);
  return t;
};
const FX = {
  // 핀: 유리 장식 부딪히는 소리
  pin: () => make(0.16, (t) => t.bell(0, 91, 0.16, 0.5)),
  bump: () => make(0.22, (t) => { t.sweep(0, 0.18, 320, 760, 0.5); t.bell(0, 84, 0.2, 0.2); }),
  pop: () => make(0.22, (t) => { t.hiss(0, 0.06, 1.6, 0.8); t.sweep(0, 0.16, 900, 180, 0.5); }),
  gate: () => make(0.7, (t) => { t.sweep(0, 0.35, 130, 60, 0.8); t.hiss(0, 0.6, 0.7, 0.18); [72, 76, 79, 84].forEach((m, i) => t.bell(0.08 + i * 0.07, m, 0.4, 0.2)); }),
  lock: () => make(0.6, (t) => { t.sweep(0, 0.22, 220, 70, 0.9); t.bell(0.05, 67, 0.5, 0.35); t.bell(0.05, 73, 0.5, 0.2); }),
  throw: () => make(0.3, (t) => t.hiss(0, 0.3, 1.1, 0.35, (p) => Math.sin(Math.PI * p) ** 2)),
  splash: () => make(0.55, (t) => { t.hiss(0, 0.5, 1.5, 0.3); t.sweep(0.02, 0.2, 500, 120, 0.4); t.sweep(0.14, 0.16, 260, 640, 0.18); }),
  enter: () => make(0.5, (t) => [79, 84, 88].forEach((m, i) => t.bell(i * 0.06, m, 0.36, 0.3))),
  out: () => make(0.55, (t) => [67, 63, 58].forEach((m, i) => t.pluck(i * 0.12, m, 0.3, 0.4))),
  tick: () => make(0.1, (t) => t.pluck(0, 88, 0.09, 0.5)),
  warn: () => make(0.8, (t) => [0, 0.2, 0.4].forEach((s) => { t.bell(s, 81, 0.3, 0.3); t.bell(s, 87, 0.3, 0.2); })),
  hoho: () => make(0.75, (t) => [0, 0.24, 0.48].forEach((s) => { t.sweep(s, 0.2, 175, 130, 0.5); t.sweep(s, 0.2, 350, 262, 0.22); t.hiss(s, 0.08, 0.35, 0.3); })),
  prize: () => make(0.8, (t) => [76, 79, 84, 88, 91].forEach((m, i) => t.bell(i * 0.075, m, 0.5, 0.26))),
  win: () => make(2.8, (t) => {
    [[0, 72], [0.14, 76], [0.28, 79], [0.42, 84], [0.7, 79], [0.84, 84], [0.98, 88]].forEach(([s, m]) => { t.bell(s, m, 1.1, 0.3); t.pluck(s, m - 12, 0.5, 0.2); });
    [60, 64, 67, 72, 76, 84].forEach((m) => t.bell(1.25, m, 1.5, 0.17));
    for (let i = 0; i < 12; i++) t.sleigh(1.25 + i * 0.1, 0.16);
  }),
  // 폭탄볼: 낮은 울림 위에 유리 깨지는 소리
  boom: () => make(0.8, (t) => { t.sweep(0, 0.45, 150, 38, 1); t.hiss(0, 0.5, 1.1, 0.4); [96, 101, 93].forEach((m, i) => t.bell(0.03 + i * 0.05, m, 0.35, 0.16)); }),
};

export function generateAudio(dir) {
  writeFileSync(new URL('music.wav', dir), music().wav());
  const fx = {};
  for (const [name, fn] of Object.entries(FX)) {
    const data = fn().wav();
    writeFileSync(new URL(`${name}.wav`, dir), data);
    fx[name] = data;
  }
  return fx;
}
