// 배치 검사: 고정된 물체 사이 틈이 "완전히 막힘" 도 "공이 지나감" 도 아닌 어중간한 폭이면 공이 낀다.
// 사용법: node tools/check-course.cjs [시드 수=300]
const seeds = Number(process.argv[2]) || 300;
const segDist = (px, py, [x1, y1, x2, y2]) => {
  const dx = x2 - x1, dy = y2 - y1;
  const k = Math.min(1, Math.max(0, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - x1 - dx * k, py - y1 - dy * k);
};
let bad = 0;
let least = 99;
let pinCount = [999, 0];
for (const taste of ['mild', 'hot', 'fire']) for (const n of [10, 60, 200, 600, 1000]) for (const mode of ['last', 'first', 'nth']) for (let seed = 1; seed <= seeds; seed++) {
  const c = require(`../tastes/${taste}/course.js`).build(n, mode, seed);
  const d = c.r * 2;
  const round = [...c.pins.map((p) => ({ ...p, what: 'pin' })), ...c.stars.map((p) => ({ ...p, what: 'star' })), ...c.bumps.map((p) => ({ ...p, what: 'bump' })), ...(c.bombs || []).map((p) => ({ ...p, what: 'bomb' })), { x: c.rotor.x, y: c.rotor.y, r: c.rotor.arm, what: 'rotor' }];
  const lines = [...c.walls.map((s) => ({ s, h: 0.25, what: 'wall' })), ...c.roofs.map((s) => ({ s, h: 0.25, what: 'roof' })), ...c.slats.map((s) => ({ s: [s.x, s.y - s.half, s.x, s.y + s.half], h: 0.14, what: 'slat' })),
    ...c.ledges.filter((l) => !l.porch).map((l) => ({ s: [l.x, l.y + l.h / 2, l.x - l.side * l.w, l.y - l.h / 2], h: 0, what: 'ledge' }))];
  pinCount = [Math.min(pinCount[0], c.pins.length), Math.max(pinCount[1], c.pins.length)];
  const test = (gap, a, b) => {
    least = Math.min(least, gap / d);
    if (gap < d * 1.1) {
      if (bad++ < 12) console.log(`틈 ${gap.toFixed(2)} (공 지름 ${d.toFixed(2)}) ${a.what}(${a.x.toFixed(1)},${a.y.toFixed(1)}) ↔ ${b} · ${taste} n=${n} ${mode} 시드 ${seed}`);
    }
  };
  round.forEach((a, i) => {
    for (let j = i + 1; j < round.length; j++) test(Math.hypot(a.x - round[j].x, a.y - round[j].y) - a.r - round[j].r, a, round[j].what);
    // 눈결정은 벽을 타는 공을 스치려고 일부러 붙여 두었다. 계속 돌아서 공이 끼어 있지 않는다.
    for (const l of lines) if (a.what !== 'rotor' || l.what !== 'wall') test(segDist(a.x, a.y, l.s) - a.r - l.h, a, l.what);
  });
  // 지붕 끝과 반대 벽 사이
  for (const q of c.roofs) if (c.HW - Math.abs(q[2]) - 0.5 < d * 3) bad++;
}
console.log(`검사 ${seeds * 45}개 맵 · 핀 ${pinCount.join('~')}개 · 가장 좁은 틈 = 공 지름의 ${least.toFixed(2)}배 · 문제 ${bad}건`);
process.exitCode = bad ? 1 : 0;
