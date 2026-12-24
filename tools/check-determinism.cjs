// 1) 같은 시드 두 판을 나란히 돌려 스텝마다 비교한다. 앞서 치른 판이나 메모리 상태가 결과에 영향을 주면 여기서 갈라진다.
// 2) 맛마다 저장해 둔 기준 결과(golden.json)와 비교한다. 한 맛을 고쳤는데 다른 맛의 결과가 바뀌면 여기서 걸린다.
// 사용법: node tools/check-determinism.cjs [시드 수=4] [--save=맛]   (--save: 일부러 바꾼 그 맛의 기준만 새로 저장)
const fs = require('node:fs');
const path = require('node:path');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const roster = require('../core/roster.js');
const FILE = path.join(__dirname, 'golden.json');
const TASTES = ['mild', 'hot', 'fire'];
const seeds = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a))) || 4;
const people = Array.from({ length: 12 }, (_, i) => ({ name: `참가자${i + 1}`, balls: 6 }));
const prizes = [{ name: '가', rank: 1 }, { name: '나', rank: 5 }, { name: '다', rank: 9 }];
const cases = [{ mode: 'last', finale: 'ship' }, { mode: 'last', finale: 'wheel' }, { mode: 'first' }, { mode: 'nth' }, { mode: 'last', prizeMode: 'plinko' }, { mode: 'first', prizeMode: 'plinko' }];

async function lane({ taste, c }) {
  const sim = require(`../tastes/${taste}/sim.js`);
  await sim.init();
  const out = { split: 0, results: {} };
  for (let seed = 1; seed <= seeds; seed++) {
    const cfg = roster.normalize({ people, prizes, taste, ...cases[c] });
    const a = new sim.Race(cfg, seed * 101);
    const b = new sim.Race(cfg, seed * 101);
    while (a.phase !== 'done' && a.t < 400) {
      a.step();
      b.step();
      a.events.length = b.events.length = 0;
      if (a.hash() === b.hash()) continue;
      out.split++;
      break;
    }
    out.results[`${taste}/${c}/${seed}`] = `${a.hash()}|${a.t.toFixed(3)}|${a.winners.map((w) => `${w.owner}:${w.prize}`)}`;
    a.dispose();
    b.dispose();
  }
  return out;
}
if (!isMainThread) lane(workerData).then((o) => parentPort.postMessage(o));
else (async () => {
  const jobs = TASTES.flatMap((taste) => cases.map((_, c) => ({ taste, c })));
  const all = [];
  await Promise.all(Array.from({ length: 9 }, async () => {
    while (jobs.length) {
      const job = jobs.shift();
      all.push(await new Promise((ok, no) => new Worker(__filename, { workerData: job, argv: process.argv.slice(2) }).once('message', ok).once('error', no)));
    }
  }));
  const split = all.reduce((s, o) => s + o.split, 0);
  const now = Object.assign({}, ...all.map((o) => o.results));
  console.log(`${Object.keys(now).length}쌍 비교 · 갈라짐 ${split}쌍`);
  const golden = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : {};
  const save = (process.argv.find((a) => a.startsWith('--save=')) || '').slice(7);
  let changed = 0;
  for (const taste of TASTES) {
    const keys = Object.keys(now).filter((k) => k.startsWith(`${taste}/`)).sort();
    if (save === taste) {
      for (const k of Object.keys(golden)) if (k.startsWith(`${taste}/`)) delete golden[k];
      for (const k of keys) golden[k] = now[k];
      console.log(`${taste}: 기준 ${keys.length}판 저장`);
      continue;
    }
    const known = keys.filter((k) => golden[k] !== undefined);
    const diff = known.filter((k) => golden[k] !== now[k]).length;
    changed += diff + (known.length ? 0 : 1);
    console.log(`${taste}: 기준 ${known.length}판 중 달라진 판 ${diff}`);
  }
  if (save) fs.writeFileSync(FILE, `${JSON.stringify(golden, null, 1)}\n`);
  process.exitCode = split || (changed && !save) ? 1 : 0;
})();
