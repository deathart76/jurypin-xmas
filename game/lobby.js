// 대기실: 설정 화면, 맛 고르기, 링크, 함께 보기. 한 판의 규칙과 화면은 맛별 폴더(tastes/*)가 따로 맡는다.
(function () {
  'use strict';
  const XP = window.XP;
  const { roster, rng, audio, setup } = XP;
  const $ = (id) => document.getElementById(id);
  const isFile = location.protocol === 'file:';
  const query = new URLSearchParams(location.search);
  let play = null; // 지금 쓰는 맛
  let shared = null; // 링크로 받은 판 {cfg, seed, at}
  let waitTimer = 0;

  /* ── 공용 ────────────────────────────────────────────── */
  let toastTimer = 0;
  let toastHold = 0;
  // hold: 게임 알림이 덮어쓰지 못하게 붙잡아 둘 시간(ms)
  function toast(text, kind, hold) {
    if (!hold && performance.now() < toastHold) return;
    toastHold = hold ? performance.now() + hold : 0;
    const t = $('toast');
    t.textContent = text;
    t.className = `toast show ${kind || ''}`;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = 'toast'), 2400);
  }
  XP.toast = toast;
  function screen(name) {
    document.body.dataset.screen = name;
    $('result').hidden = name !== 'result';
    $('wait').hidden = name !== 'wait';
    if (play) play.layout();
  }
  const SOUND_ON = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
  const SOUND_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5"/></svg>';
  function paintMute() {
    $('mute').innerHTML = audio.isMuted() ? SOUND_OFF : SOUND_ON;
    $('mute').setAttribute('aria-label', audio.isMuted() ? '소리 켜기' : '소리 끄기');
  }
  XP.screen = screen;

  /* ── 맛 ──────────────────────────────────────────────── */
  const loading = {};
  const now = () => play && play.now();
  // 맛마다 자기 캔버스와 화면 코드를 쓴다. 처음 고를 때 한 번만 준비한다.
  function load(id) {
    if (loading[id]) return loading[id];
    const canvas = document.createElement('canvas');
    canvas.className = 'board';
    canvas.hidden = true;
    canvas.dataset.taste = id;
    $('stage').prepend(canvas);
    loading[id] = XP.tastes[id].play.ready(canvas);
    return loading[id];
  }
  async function use(id) {
    await load(id);
    if (setup.get().taste !== id && !now()) return; // 준비하는 사이 다른 맛을 골랐다
    show(id);
  }
  function show(id) {
    play = XP.tastes[id].play;
    for (const c of document.querySelectorAll('canvas.board')) c.hidden = c.dataset.taste !== id;
    play.layout();
  }
  let turn = 0; // 준비를 기다리는 사이 다시 누르거나 그만두면 앞의 시작은 버린다
  async function start(cfg, seed, skip) {
    const mine = ++turn;
    const began = performance.now();
    if (now()) play.stop();
    clearBoard();
    await load(cfg.taste);
    if (mine !== turn) return;
    show(cfg.taste);
    // 준비하느라 늦은 만큼은 건너뛰어 함께 보는 사람들과 맞춘다.
    const late = (performance.now() - began) / 1000;
    play.start(cfg, seed, skip === undefined ? undefined : skip + (late > 0.5 ? late : 0));
  }
  // 맛을 바꿔 다시 할 때 앞 판의 글자가 남지 않게 한다.
  function clearBoard() {
    for (const id of ['tags', 'notes', 'countdown', 'finalists']) $(id).replaceChildren();
    $('finalists').classList.remove('board');
    $('stage').classList.remove('danger');
  }
  function toSetup() {
    turn++;
    if (play) play.stop();
    clearBoard();
    clearTimeout(waitTimer);
    screen('setup');
  }
  function fail(error) {
    console.error('시작하지 못했습니다', error);
    $('summary').textContent = '이 브라우저에서는 3D 화면을 열 수 없어요. 최신 크롬이나 사파리로 열어 주세요.';
    $('summary').classList.add('bad');
  }

  /* ── 링크 ────────────────────────────────────────────── */
  const linkOf = (data) => `${location.origin}${location.pathname}#r=${roster.encode(data)}`;
  async function copy(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      toast(done);
    } catch (error) {
      window.prompt('아래 링크를 복사하세요.', text);
    }
  }
  function readLink() {
    const m = location.hash.match(/^#r=([\w-]+)$/);
    const raw = m && roster.decode(m[1]);
    if (!raw || !raw.cfg) return null;
    const cfg = roster.normalize(raw.cfg);
    if (roster.problem(cfg)) return null;
    return { cfg, seed: Number(raw.seed) >>> 0, at: Number.isFinite(raw.at) ? raw.at : 0 };
  }
  // 정해진 시각까지 기다렸다가 모두 같은 판을 동시에 시작한다.
  function waitFor(data, host) {
    screen('wait');
    $('waitText').textContent = host ? '링크를 받은 사람들과 함께 시작해요' : '곧 추첨이 시작돼요';
    $('waitCopy').hidden = !host;
    $('waitCopy').onclick = () => copy(linkOf(data), '링크를 복사했어요');
    clearTimeout(waitTimer);
    const tick = () => {
      const left = data.at - Date.now();
      if (left <= 0) return start(data.cfg, data.seed, Math.max(0, -left / 1000 > 0.5 ? -left / 1000 : 0));
      $('waitTime').textContent = `${Math.ceil(left / 1000)}`;
      waitTimer = setTimeout(tick, Math.min(200, left));
    };
    tick();
  }
  const newSeed = () => {
    const fixed = query.get('seed');
    return fixed !== null && fixed !== '' && Number.isFinite(Number(fixed)) ? Number(fixed) >>> 0 : rng.freshSeed();
  };
  const copyCfg = () => JSON.parse(JSON.stringify(setup.get()));

  async function boot() {
    paintMute();
    const shared0 = readLink();
    setup.init(() => {
      // 설정을 고치면 받은 판이 아니라 새 판이 된다.
      use(setup.get().taste).catch(fail); // 고른 맛을 미리 준비해 둔다
      if (!shared) return;
      shared = null;
      $('shared').hidden = true;
    });
    $('together').hidden = $('copyRace').hidden = isFile; // 파일로 열면 남에게 줄 주소가 없다
    if (shared0) setup.set(shared0.cfg);
    $('start').disabled = true;
    await use(setup.get().taste);
    setup.render();
    new ResizeObserver(() => play && play.layout()).observe($('stage'));

    $('start').onclick = () => {
      audio.unlock();
      const seed = shared ? shared.seed : newSeed();
      start(copyCfg(), seed).catch(fail);
    };
    $('together').onclick = () => {
      audio.unlock();
      const data = { cfg: copyCfg(), seed: newSeed(), at: Date.now() + 60000 };
      copy(linkOf(data), '링크를 복사했어요. 1분 뒤 함께 시작해요');
      waitFor(data, true);
    };
    $('waitCancel').onclick = toSetup;
    // 잘못 눌러 판을 잃지 않게 두 번 눌러야 그만둔다.
    let armed = 0;
    const quit = () => {
      if (!now() || now().over || performance.now() < armed) {
        armed = 0;
        $('exit').classList.remove('armed');
        return toSetup();
      }
      armed = performance.now() + 3000;
      $('exit').classList.add('armed');
      setTimeout(() => performance.now() >= armed && $('exit').classList.remove('armed'), 3050);
      toast('한 번 더 누르면 이 판을 그만둬요', 'hot', 2000);
    };
    $('exit').onclick = quit;
    addEventListener('keydown', (e) => {
      const on = document.body.dataset.screen;
      if (e.key === 'Escape' && on !== 'setup' && on !== 'wait' && !e.repeat) quit();
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && on === 'setup' && !$('start').disabled) {
        document.activeElement.blur(); // 고치던 칸의 값을 먼저 반영한다
        if (!$('start').disabled) $('start').click();
      }
    });
    addEventListener('beforeunload', (e) => {
      if (now() && !now().over && !new URLSearchParams(location.search).has('auto')) e.preventDefault();
    });
    $('toSetup').onclick = toSetup;
    $('again').onclick = () => {
      audio.unlock();
      start(now().cfg, newSeed()).catch(fail);
    };
    $('copyRace').onclick = () => copy(linkOf({ cfg: now().cfg, seed: now().seed }), '이 판을 그대로 볼 수 있는 링크예요');
    $('mute').onclick = () => {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      paintMute();
    };
    document.addEventListener('pointerdown', () => audio.unlock(), { once: true });

    shared = shared0;
    if (shared) {
      if (shared.at > Date.now() - 180000) return waitFor(shared, false);
      $('shared').hidden = false;
      $('shared').textContent = '링크로 받은 판이에요. 시작하면 같은 결과가 나와요.';
    }
    if (query.get('auto') === '1') start(copyCfg(), newSeed());
  }
  boot().catch(fail);
})();
