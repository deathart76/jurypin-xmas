// 같은 시드 두 판을 나란히 돌려 스텝마다 비교한다. 앞서 치른 판이나 메모리 상태가 결과에 영향을 주면 여기서 갈라진다.
// 사용법: node tools/check-determinism.cjs [시드 수=6]
const sim = require('../core/sim.js');
const roster = require('../core/roster.js');

(async () => {
  await sim.init();
  const seeds = Number(process.argv[2]) || 6;
  const people = Array.from({ length: 12 }, (_, i) => ({ name: `참가자${i + 1}`, balls: 6 }));
  const prizes = [{ name: '가', rank: 1 }, { name: '나', rank: 5 }, { name: '다', rank: 9 }];
  const cases = [{ mode: 'last', finale: 'ship' }, { mode: 'last', finale: 'wheel' }, { mode: 'first' }, { mode: 'nth' }, { mode: 'last', prizeMode: 'plinko' }, { mode: 'first', prizeMode: 'plinko' }];
  let split = 0;
  for (const c of cases) for (let seed = 1; seed <= seeds; seed++) {
    const cfg = roster.normalize({ people, prizes, ...c });
    const a = new sim.Race(cfg, seed * 101);
    const b = new sim.Race(cfg, seed * 101);
    while (a.phase !== 'done' && a.t < 400) {
      a.step();
      b.step();
      a.events.length = b.events.length = 0;
      if (a.hash() === b.hash()) continue;
      split++;
      console.log(`갈라짐: ${JSON.stringify(c)} 시드 ${seed * 101}, ${a.t.toFixed(2)}초`);
      break;
    }
    a.dispose();
    b.dispose();
  }
  console.log(`${cases.length * seeds}쌍 비교 · 갈라짐 ${split}쌍`);
  process.exitCode = split ? 1 : 0;
})();
