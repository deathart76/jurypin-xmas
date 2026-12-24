// 스노우볼에서 공이 얼마나 섞이는지 잰다. 출발 자리와 바닥이 열릴 때 자리의 상관(0 이면 완전히 섞임)과 평균 이동 거리를 본다.
// 사용법: node tools/check-mix.cjs [판수=8] [맛=mild|hot|fire]
const sim = require(`../tastes/${process.argv[3] || 'mild'}/sim.js`);
const roster = require('../core/roster.js');

const corr = (a, b) => {
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  return ab / Math.sqrt(aa * bb || 1);
};
(async () => {
  await sim.init();
  const games = Number(process.argv[2]) || 8;
  for (const [people, balls] of [[8, 5], [20, 5], [20, 30]]) {
    let cx = 0, cy = 0, move = 0, low = 0, r = 0;
    for (let g = 0; g < games; g++) {
      const race = new sim.Race(roster.normalize({ people: Array.from({ length: people }, (_, i) => ({ name: `참가자${i}`, balls })), mode: 'last', prizes: [{ name: '선물', rank: 1 }] }), 100 + g);
      const x0 = Array.from(race.x), y0 = Array.from(race.y);
      while (race.phase === 'mix') {
        race.step();
        race.events.length = 0;
      }
      const x = Array.from(race.x), y = Array.from(race.y);
      cx += Math.abs(corr(x0, x));
      cy += Math.abs(corr(y0, y));
      move += x.reduce((s, v, i) => s + Math.abs(v - x0[i]), 0) / x.length;
      low += Math.min(...x.map((v) => 10 - Math.abs(v)));
      r = race.r;
      race.dispose();
    }
    const f = (v) => (v / games).toFixed(2);
    console.log(`${people}명×${balls}개 (공 반지름 ${r.toFixed(2)}): 가로 상관 ${f(cx)} · 세로 상관 ${f(cy)} · 평균 가로 이동 ${f(move)}`);
  }
})();
