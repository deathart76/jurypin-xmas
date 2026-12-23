// 브라우저로 한 판을 끝까지 돌리며 화면을 찍는다(확인용). playwright 가 있는 폴더를 PLAYWRIGHT 로 알려 준다.
// 사용법: PLAYWRIGHT=/경로/node_modules/playwright node tools/shots.cjs <저장 폴더> [--w=1280] [--h=800] [--speed=1] [--seed=1] [--every=6] [--url=주소] [--cfg=JSON] [--browser=chromium]
const path = require('node:path');
const fs = require('node:fs');
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const arg = (name, d) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : d;
};
(async () => {
  const dir = process.argv[2];
  fs.mkdirSync(dir, { recursive: true });
  const kind = arg('browser', 'chromium');
  const browser = await pw[kind].launch(kind === 'chromium' ? { args: ['--use-angle=metal', '--enable-gpu', '--autoplay-policy=no-user-gesture-required'] } : {});
  const page = await browser.newPage({ viewport: { width: +arg('w', 1280), height: +arg('h', 800) }, deviceScaleFactor: +arg('dpr', 1) });
  const errors = [];
  const warns = [];
  page.on('console', (m) => (m.type() === 'error' ? errors : m.type() === 'warning' ? warns : []).push(m.text()));
  page.on('pageerror', (e) => errors.push(`예외: ${e.message}`));
  const cfg = arg('cfg');
  if (cfg) await page.addInitScript((v) => localStorage.setItem('jurypin-christmas:setup', v), cfg);
  await page.addInitScript((v) => (window.__speed = v), +arg('speed', 1));
  const url = arg('url', `file://${path.resolve(__dirname, '../index.html')}`);
  await page.goto(`${url}?seed=${arg('seed', 1)}`);
  await page.waitForFunction(() => !document.getElementById('start').disabled, null, { timeout: 20000 });
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  const over = [await wide()];
  await page.screenshot({ path: `${dir}/00-setup.png` });
  await page.click('#start');
  const seen = new Set();
  const began = Date.now();
  let next = 0;
  let n = 1;
  let state;
  let frames = await page.evaluate(() => { window.__f = 0; const t = () => { window.__f++; requestAnimationFrame(t); }; t(); return 0; });
  while (Date.now() - began < 200000) {
    state = await page.evaluate(() => ({ screen: document.body.dataset.screen, phase: __race.phase, t: __race.t, stage: __race.final.stage, zone: document.getElementById('phase').textContent }));
    const key = `${state.phase}${state.stage}${state.phase === 'race' ? state.zone : ''}${state.screen}`;
    if (!seen.has(key) || Date.now() > next) {
      const fresh = !seen.has(key);
      seen.add(key);
      next = Date.now() + +arg('every', 6) * 1000;
      if (fresh) await page.waitForTimeout(350);
      await page.screenshot({ path: `${dir}/${String(n++).padStart(2, '0')}-${state.phase}${state.stage >= 0 ? state.stage : ''}-${Math.round(state.t)}s.png` });
      over.push(await wide());
    }
    if (state.screen === 'result') break;
    await page.waitForTimeout(100);
  }
  frames = await page.evaluate(() => window.__f);
  const wall = (Date.now() - began) / 1000;
  await page.waitForTimeout(2900);
  await page.screenshot({ path: `${dir}/99-result.png` });
  const info = await page.evaluate(() => ({ winners: __race.winners.map((w) => `${w.rank}:${w.owner}:${w.prize}`), hash: __race.hash(), t: __race.t, stats: __race.stats }));
  console.log(JSON.stringify({ kind, ...info, 실제시간: +wall.toFixed(1), 평균fps: +(frames / wall).toFixed(1), 가로넘침: Math.max(...over), 콘솔오류: errors, 콘솔경고: warns.length }, null, 1));
  await browser.close();
  if (errors.length || Math.max(...over) > 0 || state.screen !== 'result') process.exitCode = 1;
})();
