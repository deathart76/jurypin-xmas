// 같은 시드가 어디서나 같은 결과를 내는지 확인한다: Node 와 크롬·파이어폭스·사파리(webkit)의 물리 해시를 비교한다.
// 사용법: PLAYWRIGHT=/경로/node_modules/playwright node tools/check-browser.cjs [시드 수=3]
const path = require('node:path');
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const sim = require('../core/sim.js');
const roster = require('../core/roster.js');

const seeds = Number(process.argv[2]) || 3;
const base = { people: Array.from({ length: 20 }, (_, i) => ({ name: `참가자 ${i + 1}`, balls: 10 })), prizes: [{ name: '선물', rank: 1 }, { name: '쿠폰', rank: 2 }] };
const cases = [];
for (let seed = 1; seed <= seeds; seed++) {
  cases.push([{ ...base, mode: 'last', finale: 'ship' }, seed], [{ ...base, mode: 'last', finale: 'wheel' }, seed], [{ ...base, mode: 'first', prizeMode: 'plinko' }, seed]);
}
// 브라우저 안에서도 그대로 쓰는 함수
function play(api, normalize, list) {
  return list.map(([cfg, seed]) => {
    const race = new api.Race(normalize(cfg), seed);
    while (race.phase !== 'done') {
      race.step();
      race.events.length = 0;
    }
    const out = `${race.hash()}/${race.winners.map((w) => `${w.owner}:${w.prize}`).join(',')}`;
    race.dispose();
    return out;
  });
}
(async () => {
  const url = `file://${path.resolve(__dirname, '../index.html')}`;
  const inNode = sim.init().then(() => play(sim, roster.normalize, cases));
  const inBrowser = ['chromium', 'firefox', 'webkit'].map(async (kind) => {
    const browser = await pw[kind].launch();
    const page = await browser.newPage();
    await page.goto(url);
    const out = await page.evaluate(async ([list, text]) => {
      await XP.sim.init();
      // 거꾸로 돌려 앞서 치른 판이 달라도 결과가 같은지까지 본다.
      return new Function(`return ${text}`)()(XP.sim, XP.roster.normalize, list.slice().reverse()).reverse();
    }, [cases, play.toString()]);
    await browser.close();
    return [kind, out];
  });
  const [node, ...rest] = await Promise.all([inNode, ...inBrowser]);
  let bad = 0;
  for (const [kind, out] of rest) {
    const diff = out.filter((v, i) => v !== node[i]).length;
    bad += diff;
    console.log(`${kind}: ${out.length}판 중 다른 판 ${diff}건`);
  }
  console.log(bad ? '결과가 다릅니다' : 'Node 와 모든 브라우저의 결과가 같습니다');
  process.exitCode = bad ? 1 : 0;
})();
