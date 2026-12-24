// 맵 배치. 좌표 숫자만 만들고 물리 엔진·화면에 의존하지 않는다. y 는 위가 +, 공은 아래(-)로 떨어진다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../core/rng.js'));
  else (root.XP = root.XP || {}).course = factory(root.XP.rng);
})(typeof self !== 'undefined' ? self : this, function (rng) {
  'use strict';
  const HW = 12; // 맵 절반 폭
  const BASE = {
    hopper: 16, // 스폰 천장
    floor: -9, // 스폰실 바닥(열리는 창살)
    pins: -13,
    kitchen: -41,
    stars: -66,
    open: -80,
    santa: -100,
    funnel: -131,
    gate: -139, // 굴뚝 문 = 커트라인·결승선
    pocket: -143, // 대기 공간 바닥
    pivot: -151, // 결선 장치 중심
    water: -163.5,
    plinko: -177,
  };
  // 1등·지정 등수는 결선이 없는 대신 산타 구간 뒤에 '지붕 활강장' 을 더 달린다.
  const EXTRA = 44;
  function levels(mode) {
    const y = Object.assign({}, BASE);
    y.slope = y.funnel + 1;
    if (mode !== 'last') for (const k of ['funnel', 'gate', 'pocket', 'pivot', 'water', 'plinko']) y[k] -= EXTRA;
    return y;
  }
  const ROOM = 10;
  const PINS = {
    jelly: { rest: 2.3, r: 0.55 }, // 젤리: 되튐이 가장 세다
    ornament: { rest: 1.7, r: 0.45 },
    cookie: { rest: 1.8, r: 0.6 }, // 진저쿠키: 큼직하고 통통 튄다
  };
  const KINDS = ['jelly', 'ornament', 'ornament', 'cookie'];

  // 공이 많을수록 작게 해 통로가 막히지 않게 한다.
  function ballRadius(n) {
    if (n <= 50) return 0.36;
    if (n <= 400) return 0.36 - ((n - 50) / 350) * 0.14;
    return Math.max(0.17, 0.22 - ((n - 400) / 600) * 0.05);
  }

  // 눈 덮인 지붕: 한쪽 벽에서 반대쪽으로 흘려보내는 경사로 [벽쪽 x, y, 끝 x, 끝 y]
  function roofsOf(rand, Y, mode) {
    const s = rand.sign();
    const long = (side, y) => [side * HW, y, -side * 5.2, y - 4.3];
    const short = (side, y) => [side * HW, y, -side * 3.4, y - 5.7];
    const list = [long(s, -20), long(-s, -36), long(s, -58.5)];
    list.push(short(-s, Y.santa - 22.5), short(s, Y.santa - 10));
    if (mode !== 'last') {
      // 줄이 밀리지 않게 더 가파르고 짧다.
      const steep = (side, y) => [side * HW, y, -side * 2.4, y - 7];
      list.push(steep(s, Y.slope - 3), steep(-s, Y.slope - 13), steep(s, Y.slope - 34));
    }
    return list;
  }
  function near(p, q) {
    const dx = q[2] - q[0], dy = q[3] - q[1];
    const k = rng.clamp(((p.x - q[0]) * dx + (p.y - q[1]) * dy) / (dx * dx + dy * dy), 0, 1);
    return rng.len(p.x - q[0] - dx * k, p.y - q[1] - dy * k) < p.r + 1.5;
  }

  function pins(rand, roofs, ledges, Y, mode) {
    const out = [];
    const put = (x, y, kind) => {
      const k = kind || KINDS[rand.int(KINDS.length)];
      const r = PINS[k].r * rand.range(0.9, 1.1);
      if (Math.abs(x) > HW - 1.5 - r) return;
      out.push({ x, y, r, kind: k, rest: PINS[k].rest });
    };
    // 엇갈린 줄: 일부를 비워 듬성듬성하게 만든다.
    const rows = (top, count) => {
      for (let k = 0; k < count; k++) {
        const odd = k % 2;
        for (let i = -4; i <= 4; i++) {
          if (rand.next() < 0.16) continue;
          put(i * 2.7 + (odd ? 1.35 : 0) + rand.range(-0.2, 0.2), top - k * 2.2 + rand.range(-0.15, 0.15));
        }
      }
    };
    // 눈꽃: 가운데 하나와 둘레 여섯
    const flake = (cx, cy) => {
      put(cx, cy, 'jelly');
      for (let i = 0; i < 6; i++) put(cx + 2.4 * rng.cos((i * rng.PI) / 3), cy + 2.4 * rng.sin((i * rng.PI) / 3), 'ornament');
    };
    // 트리: 아래로 갈수록 넓어지는 삼각형
    const tree = (cx, cy) => {
      put(cx, cy, 'ornament');
      for (const s of [-1, 1]) put(cx + s * 1.25, cy - 2.1, 'cookie');
      for (const s of [-1, 0, 1]) put(cx + s * 2.5, cy - 4.2, s ? 'jelly' : 'cookie');
    };
    const mirror = rand.sign();
    rows(Y.pins, 3);
    flake(-6.6, -30.4);
    flake(6.6, -30.4);
    flake(0, -31.4);
    // 진저맨의 부엌: 작은 핀 대신 큼직한 쿠키를 듬성듬성 엇갈려 둔다.
    for (const [y, xs] of [[-46.6, [-7, 0, 7]], [-50.6, [-3.6, 3.6]], [-54.6, [-7.2, 0, 7.2]]]) {
      for (const x of xs) out.push({ x: x + rand.range(-0.5, 0.5), y: y + rand.range(-0.3, 0.3), r: 1.15, kind: 'cookie', rest: PINS.cookie.rest });
    }
    if (mode !== 'last') {
      flake(-6.6, Y.slope - 26);
      flake(0, Y.slope - 27.2);
      flake(6.6, Y.slope - 26);
    }
    // 지붕·처마 위로 겹치는 핀은 뺀다(사이에 공이 낀다).
    for (let i = out.length - 1; i >= 0; i--) if (roofs.some((q) => near(out[i], q)) || ledges.some((q) => near(out[i], [q.x, q.y + q.h / 2, q.x - q.side * q.w, q.y - q.h / 2]))) out.splice(i, 1);
    // 서로 너무 가까운 핀도 뺀다.
    for (let i = out.length - 1; i >= 0; i--) if (out.some((q, j) => j < i && rng.len(q.x - out[i].x, q.y - out[i].y) < q.r + out[i].r + 1)) out.splice(i, 1);
    return out;
  }

  function build(n, mode, seed) {
    const rand = rng.stream(seed, rng.SALT.course);
    const Y = levels(mode);
    const r = ballRadius(n);
    const chimney = Math.max(1.8, r * 2 * 3.4) / 2 * (mode === 'last' ? 1 : 1.25);
    const mouth = Y.funnel - (HW - chimney) * 0.55;
    const roofs = roofsOf(rand, Y, mode);
    const walls = []; // 선분 [x1,y1,x2,y2]
    for (const s of [-1, 1]) {
      walls.push([s * ROOM, Y.hopper, s * ROOM, Y.floor]);
      walls.push([s * ROOM, Y.floor, s * HW, Y.floor - 2]);
      walls.push([s * HW, Y.floor - 2, s * HW, Y.funnel]);
      walls.push([s * HW, Y.funnel, s * chimney, mouth]);
      walls.push([s * chimney, mouth, s * chimney, Y.gate - 0.4]);
    }
    walls.push([-ROOM, Y.hopper, ROOM, Y.hopper]);
    // 벽을 타고 곧장 내려가지 못하게 하는 눈 덮인 처마
    const ledges = [];
    for (const y of [-29, -47, -52]) for (const s of [-1, 1]) ledges.push({ x: s * HW, y: y + rand.range(-0.5, 0.5), side: s, w: 1.5, h: 1.7 });

    // 산타 머리 위 처마: 산타와 벽 사이 틈에 공이 앉지 않게 흘려보낸다.
    for (const s of [-1, 1]) ledges.push({ x: s * HW, y: Y.santa - 0.4, side: s, w: 3, h: 2.6, porch: true });
    ledges.push({ x: -Math.sign(roofs[0][0]) * HW, y: Y.santa - 13.6, side: -Math.sign(roofs[0][0]), w: 3, h: 2.6, porch: true });

    const stars = [];
    for (let i = -2; i <= 2; i++) stars.push({ x: i * 4.5, y: Y.stars - 1.6, r: 1.7, spin: 0, phase: rand.range(0, 1) });
    for (const x of [-6.75, -2.25, 2.25, 6.75]) stars.push({ x, y: Y.stars - 6.4, r: 1.7, spin: 0, phase: rand.range(0, 1) });

    for (let i = -2; i <= 2; i++) stars.push({ x: i * 4.5, y: Y.stars - 11.4, r: 1.7, spin: 0, phase: rand.range(0, 1) });

    // 별마다 도는 방향과 속도가 다르다. 방향은 줄마다 섞되 한쪽으로 몰리지 않게 하고, 속도는 느림~빠름을 고루 나눠 갖는다.
    for (const [from, to] of [[0, 5], [5, 9], [9, 14]]) {
      const n = to - from;
      const flip = rand.sign();
      const dirs = rand.shuffle(Array.from({ length: n }, (_, i) => (i % 2 ? -flip : flip)));
      const speeds = rand.shuffle(Array.from({ length: n }, (_, i) => 0.9 + (2.5 * (i + rand.range(0, 0.6))) / n));
      for (let i = 0; i < n; i++) stars[from + i].spin = dirs[i] * speeds[i];
    }

    const slats = [];
    for (let i = 0; i < 8; i++) slats.push({ x: -ROOM + 1.25 + i * 2.5, y: Y.floor, half: 1.25, side: i < 4 ? -1 : 1 });

    // 플링코 "선물 공장": 산타 썰매 → 전구 핀 → 도는 별 → 젤리 범퍼 → 전구 핀 → 상품 칸
    const plinko = { hw: 8.4, top: Y.plinko, slotW: 2.4, slots: 7, lock: Y.plinko - 18.2, bottom: Y.plinko - 21.4, pins: [], stars: [], dividers: [], sleighY: Y.plinko - 2.9 };
    [5.9, 14.4, 16.6].forEach((d, k) => {
      for (let i = -4; i <= 4; i++) {
        const x = i * 2.4 + (k % 2 ? 1.2 : 0);
        if (Math.abs(x) < 6.9) plinko.pins.push({ x, y: Y.plinko - d, r: 0.32, kind: 'ornament', rest: 1.2 });
      }
    });
    for (const x of [-5.9, -2.6, 2.6, 5.9]) plinko.pins.push({ x, y: Y.plinko - 12, r: 0.8, kind: 'jelly', rest: 1.9 });
    plinko.pins.push({ x: 0, y: Y.plinko - 12, r: 0.32, kind: 'ornament', rest: 1.2 });
    [-5.2, 0, 5.2].forEach((x, i) => plinko.stars.push({ x, y: Y.plinko - 8.8, r: 1.5, spin: [2.4, -3.2, 1.7][i] * (i ? 1 : rand.sign()), phase: rand.range(0, 1) }));
    for (let i = 1; i < plinko.slots; i++) plinko.dividers.push(-plinko.hw + i * plinko.slotW);

    // 크리스마스볼 폭탄: 지붕 끝 트인 쪽에 두어 모든 공이 곁을 지난다. 위가 비어 있어 터지면 지붕 위로 되돌아간다. 나머지 둘은 풍선 하늘과 산타 구간 사이에 둔다.
    const side = Math.sign(roofs[0][0]);
    // 첫 지붕 끝, 핀 숲 가운데, 결승 깔때기 바로 위에도 하나씩 둔다.
    const bombs = [[side * 8.7, -42.6], [-side * 8.7, -62.8], [side * 5.2, Y.santa + 2.1], [-side * 5.2, Y.santa + 0.9], [-side * 8.7, -26.6], [0, -31.4], [(mode === 'last' ? side : -side) * 7.2, Y.funnel + 1.4]].map(([x, y]) => ({ x, y, r: 1.53 }));

    return {
      HW, ROOM, Y, r, mode, bombs, chimney, mouth, walls, roofs, ledges, stars, slats, plinko,
      pins: pins(rand, roofs, ledges, Y, mode).filter((p) => !bombs.some((b) => rng.len(p.x - b.x, p.y - b.y) < p.r + b.r + 1)),
      // 큰 팔 둘을 같은 방향으로 돌려야 공이 좌우로 크게 돈다(tools/check-mix.cjs 로 비교).
      mixers: [{ x: -4.9, y: -4.1, arm: 4.2, spin: 4.4 }, { x: 4.9, y: -4.1, arm: 4.2, spin: 4.4 }],
      bumps: [],
      // 날개 끝이 깔때기 벽을 타는 공을 스치도록, 벽과의 틈을 공 반지름의 1.8배로 둔다(1.1413 = 벽 기울기의 빗변 비).
      rotor: { x: 0, y: mouth + (1.7 + 0.2 + 1.8 * r) * 1.1413 - 0.55 * chimney, arm: 1.7, spin: 2.6, swing: 6 },
      santas: [...[-1, 1].map((s) => ({ x: s * (HW - 1.5), y: Y.santa - 3.1, side: s, r: 1.6, size: 1.7 })),
        { x: -side * (HW - 1.5), y: Y.santa - 16.3, side: -side, r: 1.6, size: 1.7 }], // 셋째는 가운데 지붕 출구를 지킨다
      lanes: [Y.santa - 5.3, Y.santa - 8.6, Y.santa - 19.2], // 썰매가 다니는 높이. 셋째는 두 지붕 사이
      // 썰매의 충돌 절반 크기, 나타나는 자리와 사라지는 자리(벽 바깥 거리), 충돌을 끄는 벽과의 거리
      sled: { w: 1.5, h: 0.45, from: 3, to: 3.2, edge: 2.7 },
      pocket: { hw: 3.6, top: Y.gate, bottom: Y.pocket },
      ship: { x: 0, y: Y.pivot - 0.6, depth: 6.2, half: 6.2, arc: 10.5 },
      wheel: { x: 0, y: Y.pivot - 1, r: 5.2, segs: 36 },
      // 미니맵·카메라가 쓰는 구간 이름
      zones: [
        { id: 'mix', name: '눈보라 스노우볼', y: Y.hopper },
        { id: 'pins', name: '오너먼트 숲', y: Y.floor },
        { id: 'kitchen', name: '진저맨의 부엌', y: Y.kitchen },
        { id: 'stars', name: '별 회전문', y: Y.stars + 1.5 },
        { id: 'balloon', name: '풍선 하늘', y: Y.open },
        { id: 'santa', name: '산타의 선물 세례', y: Y.santa },
        ...(mode === 'last' ? [] : [{ id: 'slope', name: '지붕 활강장', y: Y.slope }]),
        { id: 'gate', name: mode === 'last' ? '결선 굴뚝' : '결승 굴뚝', y: Y.funnel },
      ],
    };
  }

  return { build, ballRadius, HW, PINS };
});
