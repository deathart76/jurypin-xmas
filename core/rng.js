// 시드 난수와 결정론 수학. 화면·물리 엔진에 의존하지 않는다.
// 결과에 영향을 주는 난수는 전부 여기의 stream() 에서만 뽑는다(Math.random 금지).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.XP = root.XP || {}).rng = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // mulberry32 (jurypin·pachinko 와 같은 알고리즘)
  function createRng(seed32) {
    let s = seed32 >>> 0;
    return function next() {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // 시드와 용도별 염장값을 섞는다. 장치마다 스트림을 나눠, 한 장치가 난수를 더 써도 다른 장치가 바뀌지 않게 한다.
  function mixSeed(seed, salt) {
    let h = ((seed >>> 0) ^ Math.imul(((salt >>> 0) + 0x9e3779b9) >>> 0, 0x85ebca6b)) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 0x165667b1) >>> 0;
    return (h ^ (h >>> 16)) >>> 0;
  }

  const SALT = {
    ginger: 0x3c6ef372, // 미친 진저맨
    slot: 0x7feb352d, // 출발 자리 순열
    mixer: 0x1b873593, // 교반 장치
    course: 0xc2b2ae35, // 핀 탄성·배치 흔들림
    balloon: 0xfd7046c5,
    gift: 0xb55a4f09,
    runner: 0x9e3779b1, // 가로지르는 작은 산타
    final: 0x2545f491, // 바이킹·바퀴
    plinko: 0x6a09e667, // 상품 전환 순서
    rescue: 0x85ebca6b, // 정체 구제
  };

  function stream(seed, salt) {
    const next = createRng(mixSeed(seed, salt));
    return {
      next,
      range: (a, b) => a + next() * (b - a),
      int: (n) => Math.floor(next() * n),
      sign: () => (next() < 0.5 ? -1 : 1),
      shuffle(list) {
        for (let i = list.length - 1; i > 0; i--) {
          const j = Math.floor(next() * (i + 1));
          const v = list[i];
          list[i] = list[j];
          list[j] = v;
        }
        return list;
      },
    };
  }

  // Math.sin/cos 는 브라우저 엔진마다 마지막 비트가 다를 수 있다.
  // 같은 링크를 다른 브라우저에서 열어도 같은 결과가 나오도록 사칙연산만으로 계산한다.
  const PI = 3.141592653589793;
  const TAU = PI * 2;
  function sin(a) {
    let x = a - TAU * Math.floor(a / TAU + 0.5); // -π ~ π
    if (x > PI / 2) x = PI - x;
    else if (x < -PI / 2) x = -PI - x;
    const q = x * x;
    return x * (1 + q * (-1 / 6 + q * (1 / 120 + q * (-1 / 5040 + q * (1 / 362880 + q * (-1 / 39916800 + q / 6227020800))))));
  }
  const cos = (a) => sin(a + PI / 2);
  const len = (x, y) => Math.sqrt(x * x + y * y); // Math.hypot 은 엔진마다 다르다
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // 시뮬레이션 바깥에서 판마다 한 번만 쓰는 즉석 시드
  function freshSeed() {
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) return crypto.getRandomValues(new Uint32Array(1))[0];
    return (Math.random() * 4294967296) >>> 0;
  }

  return { createRng, mixSeed, SALT, stream, sin, cos, len, clamp, PI, TAU, freshSeed };
});
