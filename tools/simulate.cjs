// 화면 없이 여러 판을 돌려 판 길이·정체·이탈·공정성을 잰다.
// 사용법: node tools/simulate.cjs [판수=100] [--people=20] [--balls=30] [--mode=last|first|nth] [--taste=mild|hot|fire] [--finale=ship|wheel] [--prizes=1] [--rank=3] [--plinko] [--repeat] [--seed=1] [--verbose] [--json=파일]
const fs = require('node:fs');
const os = require('node:os');
const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const roster = require('../core/roster.js');

const arg = (name, d) => {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  return hit === undefined ? d : hit.includes('=') ? hit.split('=')[1] : true;
};
const pct = (list, p) => list.slice().sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))];
const f1 = (v) => (Math.round(v * 10) / 10).toFixed(1);

// 판끼리는 서로 독립이라 스레드에 나눠도 결과가 같다. 컴퓨터가 버벅이지 않게 코어 4개는 남긴다.
async function run(opt) {
  const lanes = Math.max(1, Math.min(10, os.cpus().length - 4, opt.games));
  const began = performance.now();
  const parts = await Promise.all(Array.from({ length: lanes }, (_, lane) => new Promise((done, fail) => {
    const w = new Worker(__filename, { workerData: { ...opt, lane, lanes } });
    w.once('message', done);
    w.once('error', fail);
  })));
  const out = parts.shift();
  const merge = (a, b) => {
    for (const k in b) {
      if (k === 'games') continue;
      if (Array.isArray(b[k])) a[k] = k === 'wins' ? a[k].map((v, i) => v + b[k][i]) : (a[k] || []).concat(b[k]);
      else if (b[k] && typeof b[k] === 'object') a[k] = merge(a[k] || {}, b[k]);
      else a[k] = k === 'maxStep' ? Math.max(a[k], b[k]) : (a[k] || 0) + b[k];
    }
    return a;
  };
  for (const p of parts) merge(out, p);
  out.wall = performance.now() - began;
  return out;
}

async function runLane(opt) {
  const sim = require(`../tastes/${opt.taste}/sim.js`); // 맛마다 규칙이 따로 있다
  await sim.init();
  const cfg = roster.normalize({
    people: Array.from({ length: opt.people }, (_, i) => ({ name: `참가자${i + 1}`, balls: opt.balls })),
    mode: opt.mode,
    finale: opt.finale,
    taste: opt.taste,
    prizeMode: opt.plinko ? 'plinko' : 'match',
    allowRepeat: opt.repeat,
    prizes: Array.from({ length: opt.prizes }, (_, i) => ({ name: `상품${i + 1}`, rank: opt.mode === 'nth' ? opt.rank + i : i + 1 })),
  });
  const bad = roster.problem(cfg);
  if (bad) throw new Error(bad);
  const out = { games: opt.games, times: [], smash: [], finalists: [], gate: [], final: [], marks: {}, stuck: 0, escape: 0, unfinished: 0, nudge: 0, hammer: 0, ghost: 0, carry: 0, wins: Array(opt.people).fill(0), startX: [], stages: {}, where: {}, slow: [], maxStep: 0 };
  for (let g = opt.lane; g < opt.games; g += opt.lanes) {
    const race = new sim.Race(cfg, opt.seed + g * 7919);
    const x0 = Float64Array.from(race.x);
    const mark = {};
    while (race.phase !== 'done' && race.t < 300) {
      const a = performance.now();
      race.step();
      out.maxStep = Math.max(out.maxStep, performance.now() - a);
      for (const e of race.events.splice(0)) {
        if (['open', 'balloonStart', 'santaStart', 'close', 'raceOver', 'win'].includes(e.type) && mark[e.type] === undefined) mark[e.type] = e.t;
        if (e.type === 'arrive' && mark.arrive === undefined) mark.arrive = e.t;
        if (e.type === 'enter' && mark.enter === undefined) mark.enter = e.t;
        if (['nudge', 'hammer', 'melt', 'carry'].includes(e.type)) {
          const z = `${e.type} ${Math.round(race.y[e.ball] / 4) * 4}`;
          out.where[z] = (out.where[z] || 0) + 1;
        }
        if (e.type === 'stage') race.lastStage = e.stage;
      }
    }
    const s = race.stats;
    if (race.phase !== 'done') out.unfinished++;
    if (s.hardCap) out.stuck++;
    if (s.escape) out.escape++;
    for (const k of ['nudge', 'hammer', 'ghost', 'carry']) out[k] += s[k];
    // 화면에서 보는 시간으로 바꿔 적는다(슬로모션 최대 3초는 빠져 있다).
    out.times.push(race.t / sim.TEMPO);
    if (race.smashed) out.smash.push(race.smashed.size);
    if (race.mode === 'last') out.finalists.push(race.pocket.length);
    for (const k in mark) (out.marks[k] = out.marks[k] || []).push(mark[k] / sim.TEMPO);
    if (race.lastStage !== undefined) out.stages[race.lastStage] = (out.stages[race.lastStage] || 0) + 1;
    if (race.winners.length !== cfg.prizes.length || race.winners.some((w) => !w.prize)) throw new Error(`시드 ${race.seed}: 상품이 다 나가지 않았습니다`);
    out.wins[race.winners[0].owner]++;
    out.startX.push(x0[race.winners[0].ball]);
    if (opt.verbose) console.log(race.seed, f1(race.t), race.finalType, JSON.stringify(s), JSON.stringify(mark));
    race.dispose();
  }
  return out;
}

function report(o) {
  console.log(`판 길이(초)  평균 ${f1(o.times.reduce((a, b) => a + b, 0) / o.games)} · 최소 ${f1(pct(o.times, 0))} · 10% ${f1(pct(o.times, 0.1))} · 중앙 ${f1(pct(o.times, 0.5))} · 90% ${f1(pct(o.times, 0.9))} · 최대 ${f1(pct(o.times, 1))}`);
  console.log('구간 시각(중앙/최대)', Object.entries(o.marks).map(([k, v]) => `${k} ${f1(pct(v, 0.5))}/${f1(pct(v, 1))}`).join(' · '));
  console.log(`정체(상한 도달) ${o.stuck}판 · 맵 이탈 ${o.escape}판 · 미완료 ${o.unfinished}판`);
  console.log(`구제/판: 눈바람 ${f1(o.nudge / o.games)} · 뿅망치 ${f1(o.hammer / o.games)} · 일시 통과 ${f1(o.ghost / o.games)} · 순록 ${f1(o.carry / o.games)}`);
  if (o.verboseWhere) console.log('구제 위치', Object.entries(o.where).sort((a, b) => b[1] - a[1]).slice(0, 14).map(([k, v]) => `${k}:${v}`).join(' · '));
  if (o.smash.length) console.log(`깨진 공/판 중앙 ${pct(o.smash, 0.5)} · 최대 ${pct(o.smash, 1)}`);
  if (o.finalists.length) console.log(`결선 진출 공  최소 ${pct(o.finalists, 0)} · 중앙 ${pct(o.finalists, 0.5)} · 90% ${pct(o.finalists, 0.9)} · 최대 ${pct(o.finalists, 1)}`);
  if (Object.keys(o.stages).length) console.log('결선이 끝난 단계', JSON.stringify(o.stages));
  console.log(`최다 당첨 ${Math.max(...o.wins)}회 · 당첨자 출발 x 평균 ${f1(o.startX.reduce((a, b) => a + b, 0) / o.games)}`);
  console.log(`계산 ${f1(o.wall / 1000)}초 · 가장 긴 스텝 ${f1(o.maxStep)}ms`);
}

module.exports = { run, report };
if (!isMainThread) runLane(workerData).then((o) => parentPort.postMessage(o));
else if (require.main === module) {
  const opt = {
    games: Number(process.argv[2]) || 100, people: +arg('people', 20), balls: +arg('balls', 30), mode: arg('mode', 'last'), finale: arg('finale', 'auto'), taste: arg('taste', 'mild'),
    prizes: +arg('prizes', 1), rank: +arg('rank', 3), plinko: !!arg('plinko', false), repeat: !!arg('repeat', false), seed: +arg('seed', 1), verbose: !!arg('verbose', false),
  };
  run(opt).then((o) => {
    o.verboseWhere = opt.verbose;
    report(o);
    if (arg('json')) fs.writeFileSync(arg('json'), JSON.stringify({ opt, ...o }, null, 1));
    if (o.stuck || o.escape || o.unfinished) process.exitCode = 1;
  }).catch((e) => { console.error(e); process.exit(1); });
}
