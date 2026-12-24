// 화면 조작 확인: 붙여넣기 입력, 규칙별 진행, 다시 하기, 링크로 같은 판 재현, 함께 보기, 좁은 화면 가로 넘침.
// 사용법: PLAYWRIGHT=/경로/node_modules/playwright node tools/check-ui.cjs
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const pw = require(process.env.PLAYWRIGHT || 'playwright');
const root = path.resolve(__dirname, '..');
const TYPE = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wav': 'audio/wav' };

(async () => {
  // GitHub Pages 처럼 하위 경로에서 연다.
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0]).replace(/^\/christmas\//, '') || 'index.html';
    const file = path.join(root, name);
    if (!file.startsWith(root) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { 'content-type': TYPE[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://localhost:${server.address().port}/christmas/`;
  const browser = await pw.chromium.launch({ args: process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : [] });
  const errors = [];
  let failed = 0;
  const check = (name, ok, detail) => {
    if (!ok) failed++;
    console.log(`${ok ? '통과' : '실패'}  ${name}${detail === undefined ? '' : ` (${detail})`}`);
  };
  const open = async (link, size) => {
    const ctx = await browser.newContext({ viewport: size || { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
    await page.addInitScript(() => (window.__speed = 6));
    await page.goto(link);
    return page;
  };
  const ready = (page) => page.waitForFunction(() => !document.getElementById('start').disabled);
  const finish = async (page) => {
    await page.waitForFunction(() => document.body.dataset.screen === 'result', null, { timeout: 90000 });
    // 끝난 뒤에도 공은 구르므로, 판이 끝난 순간에 굳은 값만 비교한다.
    return page.evaluate(() => ({ hash: JSON.stringify([__race.winners, __race.pocket, __race.fallen, __race.order, (__race.t - __race.phaseT).toFixed(4)]), name: document.querySelector('#winner strong').textContent, seed: __race.seed }));
  };

  // 알림이 다른 요소에 가려지지 않고 화면 안에 보이는가
  const shown = (page) => page.evaluate(async () => {
    await new Promise((ok) => setTimeout(ok, 350));
    const t = document.getElementById('toast');
    const b = t.getBoundingClientRect();
    t.style.pointerEvents = 'auto';
    const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    t.style.pointerEvents = '';
    return getComputedStyle(t).opacity > 0.9 && top === t;
  });

  const flows = [
    async () => {
      const page = await open(url, { width: 390, height: 844 });
      await ready(page);
      await page.click('#bulkOpen');
      await page.fill('#bulkText', Array.from({ length: 105 }, (_, i) => `아주아주긴이름의참가자${i + 1}*2`).join('\n'));
      await page.click('#bulkReplace');
      check('이름 붙여넣기: 100명까지만', (await page.textContent('#peopleCount')) === '100명', await page.textContent('#summary'));
      await page.click('#modes button:nth-child(3)');
      await page.click('#addPrize');
      const wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      check('390px 설정 화면 가로 넘침 없음', (await wide()) <= 0);
      await page.click('#start');
      await page.waitForTimeout(1500);
      check('390px 진행 화면 가로 넘침 없음', (await wide()) <= 0);
      const seen = await page.evaluate(() => {
        const b = (id) => document.getElementById(id).getBoundingClientRect();
        return b('stage').height > 400 && b('roster').height > 150 && b('roster').bottom <= innerHeight + 1 && b('stage').bottom <= b('roster').top + 1;
      });
      check('390px 에서 판과 명단이 함께 보임', seen);
      const a = await finish(page);
      check('지정 등수(상품 2개, 100명) 끝까지 진행', !!a.name, a.name);
      check('390px 결과 화면 가로 넘침 없음', (await wide()) <= 0);
    },
    async () => {
      const page = await open(url);
      await ready(page);
      await page.click('#start');
      const a = await finish(page);
      await page.waitForSelector('#resultButtons.on');
      await page.click('#copyRace');
      const link = await page.evaluate(() => navigator.clipboard.readText());
      const other = await open(link);
      await ready(other);
      check('링크로 받은 판 안내', await other.isVisible('#shared'));
      await other.click('#start');
      const b = await finish(other);
      check('링크로 연 판이 원래 판과 같음', a.hash === b.hash && a.name === b.name, `${a.name} / ${b.name}`);
      await page.click('#again');
      const c = await finish(page);
      check('다시 하기는 새 시드', c.seed !== a.seed);
      // 여러 판을 치른 페이지의 판도 새 페이지에서 똑같이 나와야 한다.
      await page.waitForSelector('#resultButtons.on');
      await page.click('#copyRace');
      const third = await open(await page.evaluate(() => navigator.clipboard.readText()));
      await ready(third);
      await third.click('#start');
      check('두 번째 판의 링크도 같은 결과', (await finish(third)).hash === c.hash);
      await page.waitForSelector('#resultButtons.on');
      await page.click('#toSetup');
      check('설정으로 돌아가기', await page.isVisible('#start'));
      await page.click('#start');
      await page.waitForTimeout(500);
      await page.click('#exit');
      check('나가기 한 번으로는 안 끝남', !(await page.isVisible('#start')) && (await shown(page)) && /한 번 더/.test(await page.textContent('#toast')), await page.textContent('#toast'));
      await page.click('#exit');
      check('두 번 누르면 그만두기', await page.isVisible('#start'));
      await page.focus('#people .name');
      await page.keyboard.press('Control+Enter');
      await page.waitForTimeout(300);
      check('Ctrl+Enter 로 시작', !(await page.isVisible('#start')));
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      check('Esc 두 번으로 그만두기', await page.isVisible('#start'));
    },
    async () => {
      // 가로로 눕힌 휴대폰: 키보드로 고른 칸이 시작 버튼 뒤에 숨지 않고, 결과 버튼에 손이 닿아야 한다.
      const page = await open(url, { width: 844, height: 390 });
      await ready(page);
      for (let i = 0; i < 4; i++) await page.click('#addPrize');
      let hidden = 0;
      for (let i = 0; i < 75; i++) {
        await page.keyboard.press('Tab');
        await page.waitForTimeout(40); // 스크롤이 끝난 뒤에 잰다
        hidden += await page.evaluate(() => {
          const e = document.activeElement;
          if (e === document.body || e.closest('.go')) return 0;
          const b = e.getBoundingClientRect(), g = document.querySelector('.go').getBoundingClientRect();
          return b.bottom > g.top + 2 && b.top < g.bottom - 2 ? 1 : 0; // 바와 실제로 겹칠 때만 센다
        });
      }
      check('844x390 키보드 이동 중 가려진 칸 없음', hidden === 0, `${hidden}개`);
      await page.click('#start');
      await finish(page);
      await page.waitForSelector('#resultButtons.on');
      check('844x390 결과 버튼이 화면 안에 있음', await page.evaluate(() => ['again', 'toSetup'].every((id) => document.getElementById(id).getBoundingClientRect().bottom <= innerHeight)));
      if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    },
    async () => {
      const page = await open(url);
      await ready(page);
      for (let i = 0; i < 6; i++) await page.click('#addPrize', { timeout: 1000 }).catch(() => {});
      check('시작 버튼이 첫 화면에 보임', await page.evaluate(() => document.getElementById('start').getBoundingClientRect().bottom <= innerHeight));
      check('상품은 5개까지', (await page.locator('#prizes .prize').count()) === 5, await page.textContent('#addPrize'));
      const state = () => page.evaluate(() => `${XP.setup.get().mode}/${XP.setup.get().prizeMode}`);
      await page.click('#modes button:nth-child(3)');
      await page.click('#prizeMode button:nth-child(2)');
      check('지정 등수에서 플링코를 고르면 규칙을 바꾸고 알림', (await state()) === 'last/plinko' && /지정 등수/.test(await page.textContent('#toast')) && (await shown(page)), await page.textContent('#toast'));
      await page.click('#modes button:nth-child(3)');
      check('플링코에서 지정 등수를 고르면 등수대로 바꾸고 알림', (await state()) === 'nth/match' && /플링코/.test(await page.textContent('#toast')) && (await shown(page)));
      await page.click('#prizeMode button:nth-child(2)');
      check('플링코 안내 문구', /지정 등수는 쓸 수 없어요/.test(await page.textContent('#prizeNote')));
      await page.click('#start');
      const a = await finish(page);
      const got = await page.evaluate(() => __race.winners.map((w) => w.prize));
      check('마지막 생존 + 플링코 상품 5개 끝까지 진행', new Set(got).size === 5 && got.every(Boolean), `${a.name} · ${got.join(', ')}`);
    },
    async () => {
      const page = await open(url);
      await ready(page);
      await page.click('#together');
      check('함께 보기 대기 화면', await page.isVisible('#waitTime'), await page.textContent('#waitTime'));
      const link = await page.evaluate(() => navigator.clipboard.readText());
      // 시작 시각이 이미 20초 지난 링크를 만들어 늦게 들어온 상황을 본다.
      const late = await page.evaluate((v) => {
        const m = v.match(/#r=(.+)$/)[1];
        const data = XP.roster.decode(m);
        data.at = Date.now() - 20000;
        return v.replace(m, XP.roster.encode(data));
      }, link);
      const other = await open(late);
      await other.waitForFunction(() => window.__race && __race.t > 25, null, { timeout: 8000 });
      check('늦게 들어와도 지난 만큼 따라잡음', true, `${(await other.evaluate(() => __race.t)).toFixed(0)} 물리초`);
      await finish(other);
    },
  ];
  // 맛마다: 버튼으로 고르고, 링크로 다시 봐도 같고, 다른 맛을 치른 뒤에도 결과가 그대로인가
  flows.push(...['순한맛', '얼큰한 맛', '매운맛'].map((name, i) => async () => {
    const id = ['mild', 'hot', 'fire'][i];
    const page = await open(`${url}?seed=77`);
    await ready(page);
    check('맛 버튼 문구', (await page.locator('#tastes button').allTextContents()).every((t, k) => t.endsWith(['순한맛', '얼큰한 맛', '매운맛'][k])));
    const run = async (k) => {
      await page.click(`#tastes button:nth-child(${k + 1})`);
      await page.click('#start');
      const out = await finish(page);
      const board = await page.evaluate(() => [...document.querySelectorAll('canvas.board')].filter((c) => !c.hidden).map((c) => c.dataset.taste).join());
      await page.waitForSelector('#resultButtons.on');
      return { ...out, board };
    };
    const a = await run(i);
    check(`${name}: 자기 화면으로 진행`, a.board === id, a.board);
    await page.click('#copyRace');
    const link = await page.evaluate(() => navigator.clipboard.readText());
    await page.click('#toSetup');
    const b = await run((i + 1) % 3);
    check(`${name}: 다른 맛과 결과가 다름`, a.hash !== b.hash);
    await page.click('#toSetup');
    check(`${name}: 다른 맛을 치른 뒤에도 같은 결과`, (await run(i)).hash === a.hash);
    const other = await open(link);
    await ready(other);
    check(`${name}: 링크에 맛이 담김`, (await other.evaluate(() => XP.setup.get().taste)) === id);
    await other.click('#start');
    check(`${name}: 링크로 연 판이 같음`, (await finish(other)).hash === a.hash);
    if (i) return;
    // 맛을 고르기 전에 발행한 링크에는 taste 가 없다. 순한맛으로 열려 그때 결과가 나와야 한다.
    const old = await open(await page.evaluate((v) => {
      const m = v.match(/#r=(.+)$/)[1];
      const data = XP.roster.decode(m);
      delete data.cfg.taste;
      return v.replace(m, XP.roster.encode(data));
    }, link));
    await ready(old);
    await old.click('#start');
    check('맛이 없는 옛 링크도 같은 결과', (await finish(old)).hash === a.hash);
  }));
  await Promise.all(flows.map((f, i) => f().catch((e) => check(`흐름 ${i + 1}`, false, e.message.split('\n')[0]))));
  check('콘솔 오류 0건', errors.length === 0, errors.slice(0, 3).join(' | ') || '0건');
  await browser.close();
  server.close();
  process.exitCode = failed ? 1 : 0;
})();
