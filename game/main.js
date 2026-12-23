// 화면 흐름: 설정 → 추첨 → 결과. 시뮬레이션을 실시간으로 진행시키고 화면·소리·글자를 맞춘다.
(function () {
  'use strict';
  const XP = window.XP;
  const { sim, roster, rng, audio, setup } = XP;
  const $ = (id) => document.getElementById(id);
  const { RUN, POCKET, OUT, GOAL, GHOST } = sim;
  const isFile = location.protocol === 'file:';
  const query = new URLSearchParams(location.search);
  let view = null;
  let game = null;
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
    layout();
  }
  const SOUND_ON = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/></svg>';
  const SOUND_OFF = '<svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5"/></svg>';
  function paintMute() {
    $('mute').innerHTML = audio.isMuted() ? SOUND_OFF : SOUND_ON;
    $('mute').setAttribute('aria-label', audio.isMuted() ? '소리 켜기' : '소리 끄기');
  }
  function layout() {
    if (!view) return;
    const box = $('stage').getBoundingClientRect();
    const map = $('minimap').getBoundingClientRect();
    const panel = $('roster').getBoundingClientRect();
    const result = document.body.dataset.screen === 'result';
    // 좁은 화면에서는 명단이 판 아래에 있으므로 옆을 가리지 않는다.
    view.pad = result ? { l: 0, r: 0 } : { l: map.right + 4, r: panel.top < box.bottom - 40 ? box.right - panel.left + 8 : 0 };
    if (box.width && box.height) view.resize(Math.round(box.width), Math.round(box.height));
    if (game) paintMap(true);
  }

  /* ── 한 판 ───────────────────────────────────────────── */
  function start(cfg, seed, skip) {
    if (game) game.race.dispose();
    const race = new sim.Race(cfg, seed);
    const people = cfg.people.map((p, i) => ({ name: p.name, balls: p.balls, color: setup.cssColor(i) }));
    view.build(race, people);
    view.hero = null;
    game = { race, people, cfg, seed, acc: 0, over: false, nextRoster: 0, rowY: new Float64Array(people.length).fill(99), outAt: people.map(() => 0), tagged: [], skip: Math.round(((skip || 0) * sim.TEMPO) / sim.DT) };
    game.director = new XP.Director(race, view);
    window.__race = race; // 자동 확인 도구가 읽는다
    buildRoster();
    $('finalists').replaceChildren();
    $('tags').replaceChildren();
    $('toast').className = 'toast';
    screen('play');
    phaseText();
    audio.startMusic();
    if (!skip) audio.play('hoho', 0.8);
  }
  function stop() {
    if (game) {
      game.race.dispose();
      view.clear();
    }
    game = null;
    audio.stopMusic();
  }
  function toSetup() {
    stop();
    clearTimeout(waitTimer);
    screen('setup');
  }

  const PHASE = {
    mix: ['눈보라 스노우볼', '공을 섞고 있어요'],
    pocket: ['결선 진출 확정!', '나머지 공은 눈이 되어 사라졌어요'],
    plinko: ['산타의 선물 공장', ''],
    done: ['', ''],
  };
  function phaseText() {
    const r = game.race;
    let [a, b] = PHASE[r.phase] || ['', ''];
    $('phase').parentNode.hidden = r.phase === 'done';
    if (r.phase === 'race') {
      const zone = [...r.course.zones].reverse().find((z) => view && game.director.pos.y - 3 < z.y) || r.course.zones[0];
      a = zone.name;
      if (r.mode === 'last') {
        // 자리는 공으로 세고, 상품이 여럿이면 서로 다른 사람 수도 채워야 문이 닫힌다.
        const who = new Set(r.pocket.map((i) => r.owner[i])).size;
        if (r.closeAt >= 0) b = `문 닫히기 ${Math.max(0, (r.closeAt - r.t) / sim.TEMPO).toFixed(1)}초 전 · 공 ${r.pocket.length}개(${who}명) 진출`;
        else if (r.pocket.length < r.quota) b = `결선에 들어간 공 ${r.pocket.length} / ${r.quota}개`;
        else b = `결선에 들어간 사람 ${who} / ${r.needUnits}명`;
      }
      else {
        const left = r.seats.filter((p) => p.ball < 0).map((p) => p.rank).sort((x, y) => x - y);
        b = r.plinkoMode ? `선물 공장 도전자 ${r.winners.length} / ${r.seats.length}` : r.mode === 'first' ? (r.prizes.length > 1 ? `당첨 ${r.winners.length} / ${r.prizes.length}` : '가장 먼저 들어가면 우승') : `${r.rankCount ? `지금 ${r.rankCount}등 도착` : '아직 도착한 공 없음'} · 당첨은 ${left.slice(0, 3).join(', ')}등`;
      }
    }
    if (r.phase === 'final') {
      const wait = (r.final.t0 < 0 ? sim.INTRO : sim.INTRO - (r.t - r.final.t0)) / sim.TEMPO;
      a = r.finalType === 'ship' ? '흔들흔들 바이킹' : '빙글빙글 리스 바퀴';
      b = wait > 0 ? `${Math.ceil(wait)}초 뒤 시작! 물에 빠지면 탈락` : r.plinkoMode ? `${r.seats.length}명이 남으면 선물 공장으로` : '물에 빠지면 탈락, 마지막 한 명이 우승';
    }
    if (r.phase === 'plinko') {
      const k = r.course.plinko;
      const i = r.plinko.live[0];
      const slot = i === undefined ? -1 : Math.max(0, Math.min(k.slots - 1, Math.floor((r.x[i] + k.hw) / k.slotW)));
      b = slot < 0 ? `남은 선물 ${r.plinko.left.length}개` : r.plinko.live.length > 1 ? `남은 선물 ${r.plinko.left.length}개` : r.plinko.closed.includes(slot) ? '막힌 칸이에요, 다시 튀어 올라요!' : `남은 선물 ${r.plinko.left.length}개 · 지금 떨어지면 ${r.plinko.labels[slot]}`;
    }
    if ($('phase').textContent !== a) $('phase').textContent = a;
    if ($('hint').textContent !== b) $('hint').textContent = b;
    $('stage').classList.toggle('danger', r.phase === 'final' && r.final.stage > 0);
  }

  function onEvent(e, quiet) {
    const g = game;
    const r = g.race;
    g.director.event(e);
    if (quiet) return e.type === 'win' ? win(e) : e.type === 'close' ? closed(e) : e.type === 'prize' || e.type === 'miss' ? landed(e) : undefined;
    const name = (i) => g.people[r.owner[i]].name;
    const snow = [0xffffff, 0xcfe6ff, 0xe8f3ff];
    // 화면 근처에서 난 소리만 들려준다.
    const near = (y) => Math.abs(y - g.director.pos.y) < 14;
    switch (e.type) {
      case 'hit': {
        const p = e.kind === 'pin' ? r.course.pins[e.i] : e.kind === 'peg' ? r.course.plinko.pins[e.i] : r.course.bumps[e.i];
        if (e.kind === 'pin') view.kick(e.i);
        if (e.kind === 'peg') {
          // 내려올수록 음이 올라간다(5음계).
          view.kickPeg(e.i);
          const step = Math.floor(((r.course.plinko.top - p.y) / 17) * 9);
          audio.play(p.kind === 'jelly' ? 'bump' : 'pin', 0.45, 0.6 * 2 ** ([0, 2, 4, 7, 9, 12, 14, 16, 19, 21][step] / 12));
          view.burst(p.x, p.y, [0xffd24a, 0xffffff], 5, { speed: 4, life: 0.4, size: 0.18 });
          break;
        }
        if (!near(p.y)) break;
        if (p.kind === 'jelly' || e.kind === 'bump') audio.play('bump', 0.22, 0.9 + Math.random() * 0.3);
        else audio.play('pin', 0.16, p.kind === 'cookie' ? 0.62 + Math.random() * 0.12 : 0.8 + Math.random() * 0.5);
        break;
      }
      case 'open':
        audio.play('gate', 0.8);
        toast('쏟아진다!');
        break;
      case 'pop':
        view.burst(e.x, e.y, [XP.BALLOON[e.hue], 0xffffff], e.quiet ? 6 : 16, { speed: 7, life: 0.6 });
        if (!e.quiet && near(e.y)) audio.play('pop', 0.5, 0.85 + Math.random() * 0.4);
        break;
      case 'santaStart':
        audio.play('hoho', 0.9);
        toast('산타가 선물을 던져요!');
        break;
      case 'throw':
        view.throwArm(e.side);
        if (near(r.course.santas[0].y)) audio.play('throw', 0.35);
        break;
      case 'giftGone':
        view.burst(e.x, e.y, [0xffd24a, 0xffffff, 0xff7f95], 8, { speed: 4, life: 0.5 });
        break;
      case 'nudge':
        if (near(r.y[e.ball])) view.burst(r.x[e.ball], r.y[e.ball], snow, 4, { speed: 2, life: 0.4, gravity: 1, size: 0.16 });
        break;
      case 'hammer':
      case 'melt':
      case 'carry':
        view.burst(r.x[e.ball], r.y[e.ball], snow, 12, { speed: 4, life: 0.5, gravity: 2 });
        break;
      case 'enter':
        audio.play('enter', 0.7, 1 + e.count * 0.06);
        view.burst(r.x[e.ball], r.course.Y.gate, [0xffd24a, 0xffffff], 14, { speed: 5 });
        toast(`${name(e.ball)}, 결선 진출!`, 'gold');
        break;
      case 'full':
        audio.play('warn', 0.7);
        toast('2초 뒤 문이 닫혀요!', 'hot');
        break;
      case 'close':
        closed(e);
        audio.play('lock', 1);
        break;
      case 'drop':
        view.pocketOpen = 0;
        audio.play('gate', 0.6);
        audio.mood(1.12, 0.34);
        break;
      case 'stage':
        if (e.stage) {
          audio.play('warn', 0.8);
          toast(['', '이제 흔들려요!', '더 세게!', '꽉 잡아요!', '마지막 한 바퀴!'][e.stage], 'hot');
        }
        break;
      case 'lifebuoy':
        view.burst(r.x[e.ball], r.y[e.ball], [0xff5a6e, 0xffffff], 16, { speed: 4 });
        break;
      case 'splash':
        audio.play('splash', 0.9);
        view.burst(e.x, r.course.Y.water + 0.3, [0x8fe0ff, 0xffffff, 0x5ec8e5], 46, { speed: 5, vy: 7, life: 1, size: 0.34, gravity: 14 });
        toast(e.gone ? `${name(e.ball)} 탈락!` : `${name(e.ball)}, 공 하나 풍덩!`, 'cold');
        break;
      case 'arrive':
        audio.play('enter', 0.3, 0.8 + (e.rank % 8) * 0.06);
        view.burst(r.x[e.ball], r.course.Y.gate, [0xffd24a, 0xffffff], 6, { speed: 4 });
        break;
      case 'award':
        audio.play('prize', 0.9);
        view.burst(0, r.course.Y.gate, [0xff4d62, 0xffd24a, 0x4fdc93, 0xffffff], 60, { speed: 9, life: 1.2 });
        toast(r.plinkoMode ? `${name(e.ball)}, 선물 공장 도전!` : `${r.mode === 'nth' || r.prizes.length > 1 ? `${e.rank}등 ` : ''}${name(e.ball)}!`, 'gold');
        break;
      case 'raceOver':
        snowOut();
        break;
      case 'phase':
        if (e.name === 'plinko') prizeBoard();
        break;
      case 'shift':
        audio.play('tick', 0.35, 1 + Math.min(1, r.plinko.live.length ? (r.course.plinko.top - r.y[r.plinko.live[0]]) / 18 : 0) * 0.6);
        break;
      case 'plinkoDrop':
        audio.play('throw', 0.8);
        for (const i of e.balls) view.burst(r.x[i], r.y[i], [0xffd24a, 0xff7f95, 0xffffff], 8, { speed: 5, life: 0.6 });
        toast(`${e.balls.length}명 동시에 출발!`, 'gold');
        break;
      case 'prize':
        landed(e);
        audio.play('prize', 1);
        view.burst(r.x[e.ball], r.course.plinko.lock, [0xff4d62, 0xffd24a, 0x4fdc93, 0xffffff], 110, { speed: 9, vy: 7, life: 1.5, size: 0.34 });
        for (const x of [-7, 7]) view.confetti(x, r.course.plinko.lock + 6, 4);
        toast(`${name(e.ball)} → ${e.prize}`, 'gold');
        break;
      case 'door':
        view.doors[e.slot].userData.hit = 1;
        audio.play('bump', 0.7, 1.3);
        view.burst(r.x[e.ball], r.course.plinko.lock + 0.3, [0xffffff, 0xff5a6e], 14, { speed: 6, vy: 5, life: 0.5, size: 0.22 });
        break;
      case 'miss':
        landed(e);
        audio.play('splash', 0.5, 0.8);
        view.burst(r.x[e.ball], r.course.plinko.lock, snow, 40, { speed: 5, vy: 4, life: 0.9, size: 0.3 });
        toast(`${name(e.ball)}, 아쉽지만 꽝!`, 'cold');
        break;
      case 'soldOut': {
        const who = e.balls.map(name);
        toast(`선물이 모두 나갔어요! ${who.slice(0, 2).join(', ')}${who.length > 2 ? ` 외 ${who.length - 2}명` : ''} 탈락`, 'cold');
        break;
      }
      case 'blizzard':
        toast('눈보라! 지금 순서대로 확정해요');
        break;
      case 'win':
        win(e);
        audio.stopMusic();
        audio.play('win', 1);
        break;
      default:
    }
  }
  // 탈락한 공이 눈가루로 흩어진다.
  function snowOut() {
    const r = game.race;
    let n = 0;
    for (let i = 0; i < r.n && n < 1100; i++) {
      if (r.state[i] !== OUT || r.y[i] > r.course.Y.floor + 20) continue;
      view.burst(r.x[i], r.y[i], [view.colors[r.owner[i]].getHex(), 0xffffff, 0xdcecff], 3, { speed: 3, life: 1.6, gravity: 1.2, size: 0.3 });
      n += 3;
    }
  }
  function closed(e) {
    const g = game;
    const r = g.race;
    snowOut();
    if (view.lid) view.lid.visible = true;
    const owners = new Map();
    for (const i of e.balls) owners.set(r.owner[i], (owners.get(r.owner[i]) || 0) + 1);
    g.finalCards = new Map([...owners].map(([o]) => {
      const card = document.createElement('div');
      card.className = 'finalist';
      const dot = document.createElement('i');
      dot.className = 'dot';
      dot.style.background = g.people[o].color;
      const nm = document.createElement('b');
      nm.textContent = g.people[o].name;
      const cnt = document.createElement('span');
      card.append(dot, nm, cnt);
      return [o, { card, cnt }];
    }));
    $('finalists').classList.remove('board');
    // 진출자가 많으면 카드가 판을 가리므로 명단 패널에만 보여 준다.
    $('finalists').replaceChildren(...(owners.size > 8 ? [] : [...g.finalCards.values()].map((c) => c.card)));
    toast(`공 ${e.balls.length}개(${owners.size}명) 결선 진출, 문이 닫혔어요!`, 'gold');
  }
  // 선물 공장: 상품마다 누가 받았는지 아래쪽 카드로 남긴다.
  function prizeBoard() {
    const r = game.race;
    $('toast').className = 'toast'; // 간판을 가리지 않게 앞 알림을 지운다
    game.finalCards = null;
    game.board = r.prizes.map((p) => {
      const card = document.createElement('div');
      card.className = 'finalist';
      const nm = document.createElement('b');
      nm.textContent = `🎁 ${p.name}`;
      const who = document.createElement('span');
      who.textContent = '?';
      card.append(nm, who);
      return { name: p.name, card, who, done: false };
    });
    $('finalists').replaceChildren(...game.board.map((b) => b.card));
    $('finalists').classList.add('board');
  }
  function landed(e) {
    const slot = e.prize && game.board && game.board.find((b) => b.name === e.prize && !b.done);
    if (slot) {
      slot.done = true;
      slot.who.textContent = game.people[game.race.owner[e.ball]].name;
      slot.card.classList.add('got');
    }
    const s = view.slots[e.slot];
    s.flash = e.prize ? 1.2 : 0;
    if (e.prize) s.won = e.prize;
  }

  function win(e) {
    const g = game;
    const r = g.race;
    const main = e.winners[0];
    g.over = true;
    g.overAt = performance.now();
    // 우승 공은 마지막 자리에서 커진다. 결승선 방식은 결승 굴뚝 앞에 띄운다.
    const alive = r.mode === 'last' && !r.plinkoMode;
    const y = r.plinkoMode ? r.course.plinko.lock + 4 : alive ? Math.max(r.y[main.ball], r.course.Y.water + 3) : r.course.Y.gate + 2.5;
    view.setHero(alive ? r.x[main.ball] : 0, y, g.people[main.owner].color, alive ? r.ballR : 0.5);
    g.director.shot = null;
    g.director.event(e);
    $('finalists').replaceChildren();
    clearTimeout(g.resultTimer);
    g.resultTimer = setTimeout(() => game === g && showResult(e.winners), 1500);
  }
  function showResult(winners) {
    const g = game;
    const line = (w) => {
      const n = document.createElement('div');
      n.className = 'win-row';
      const nm = document.createElement('strong');
      nm.textContent = g.people[w.owner].name;
      nm.style.setProperty('--c', g.people[w.owner].color);
      const p = document.createElement('span');
      const rank = g.race.plinkoMode || (winners.length === 1 && g.race.mode !== 'nth') ? '' : `${w.rank}등 · `;
      p.textContent = `${rank}${w.prize}`;
      n.append(nm, p);
      return n;
    };
    const [first, ...rest] = winners;
    $('winner').replaceChildren(line(first));
    const size = [...g.people[first.owner].name].length;
    $('winner').style.setProperty('--len', Math.max(4, size));
    $('others').replaceChildren(...rest.map(line));
    $('result').classList.toggle('many', rest.length > 0);
    $('resultButtons').classList.remove('on');
    $('toast').className = 'toast';
    screen('result');
    g.buttonTimer = setTimeout(() => $('resultButtons').classList.add('on'), 2500);
  }

  /* ── 명단 ────────────────────────────────────────────── */
  function buildRoster() {
    const g = game;
    g.rows = g.people.map((p, o) => {
      const n = document.createElement('div');
      n.className = 'who';
      const dot = document.createElement('i');
      dot.className = 'dot';
      dot.style.background = p.color;
      const nm = document.createElement('b');
      nm.textContent = p.name;
      const c = document.createElement('span');
      n.append(dot, nm, c);
      n.hidden = !p.balls;
      return { n, c, o };
    });
    $('rosterList').replaceChildren(...g.rows.map((r) => r.n));
    paintRoster();
  }
  function paintRoster() {
    const g = game;
    const r = g.race;
    const P = g.people.length;
    const alive = new Uint16Array(P);
    const inFinal = new Uint16Array(P);
    const best = new Float64Array(P).fill(99);
    let total = 0;
    for (let i = 0; i < r.n; i++) {
      const s = r.state[i];
      const o = r.owner[i];
      if (s === RUN || s === POCKET) {
        alive[o]++;
        total++;
        if (r.y[i] < best[o]) best[o] = r.y[i];
      }
      if (s === POCKET) inFinal[o]++;
    }
    const close = new Set(g.director.focus.map((i) => r.owner[i]));
    const won = new Map(r.winners.map((w) => [w.owner, w]));
    const ended = r.phase !== 'mix' && r.phase !== 'race';
    for (let o = 0; o < P; o++) {
      // 순위 흔들림을 줄이려고 천천히 따라간다.
      g.rowY[o] = alive[o] ? g.rowY[o] + (best[o] - g.rowY[o]) * 0.5 : g.rowY[o];
      if (!alive[o] && !won.has(o) && !g.outAt[o] && r.phase !== 'mix') g.outAt[o] = r.t;
    }
    // 달리는 동안에는 순서를 1.6초에 한 번만 바꿔 글자를 읽을 수 있게 한다.
    const now = performance.now();
    const key = `${r.phase}${r.pocket.length}${r.winners.length}${g.outAt.filter(Boolean).length}`;
    // 명단을 밀어 보는 동안에는 순서를 바꾸지 않는다.
    const resort = !g.order || $('rosterList').scrollTop < 4 && (key !== g.orderKey || now > g.orderAt);
    if (resort) {
      g.orderKey = key;
      g.orderAt = now + (P > 24 ? 3000 : 1600);
    }
    const score = (o) => (won.has(o) ? -1e6 + (won.get(o).rank || 0) : alive[o] ? (inFinal[o] ? -1e5 + o : g.rowY[o]) : 1e6 - g.outAt[o] * 100);
    if (resort) g.order = g.rows.filter((q) => g.people[q.o].balls).sort((a, b) => score(a.o) - score(b.o) || a.o - b.o);
    const list = g.order;
    const box = $('rosterList').getBoundingClientRect();
    const cols = $('roster').clientWidth > 330 ? (box.width > 520 ? 3 : 2) : 1;
    const rowH = g.rows[0].n.offsetHeight + 4 || 32;
    const room = Math.max(1, Math.floor(box.height / rowH)) * cols;
    list.forEach((q, k) => {
      const o = q.o;
      const w = won.get(o);
      const state = w ? 'won' : !alive[o] ? 'out' : inFinal[o] ? 'final' : close.has(o) ? 'near' : '';
      if (q.state !== state) {
        q.state = state;
        q.n.className = `who ${state}`;
      }
      const text = w ? w.prize || (r.plinkoMode ? '도전' : '당첨') : !alive[o] ? '탈락' : ended ? `${alive[o]}개` : `${alive[o]}/${g.people[o].balls}`;
      if (q.c.textContent !== text) q.c.textContent = text;
      q.n.style.width = `calc(${100 / cols}% - 4px)`;
      q.n.style.transform = `translate(calc(${(k % cols) * 100}% + ${(k % cols) * 4}px), ${Math.floor(k / cols) * rowH}px)`;
    });
    const more = Math.max(0, list.length - room);
    $('rosterMore').textContent = more ? `외 ${more}명 · 밀어서 보기` : '';
    $('rosterList').classList.toggle('calm', list.length > 24);
    $('alive').textContent = r.phase === 'plinko' ? (r.plinko.left.length ? `선물 ${r.plinko.left.length}개 · 도전 ${r.plinko.contest}명` : '선물이 모두 나갔어요') : ended && r.mode === 'last' && r.phase !== 'done' ? `생존 ${list.filter((q) => alive[q.o]).length}명` : r.phase === 'done' ? '추첨 끝!' : `남은 공 ${total}개`;
    $('rosterNote').textContent = r.phase === 'race' ? (r.mode === 'last' ? '금색은 결선권' : r.mode === 'first' ? '금색은 당첨권' : '금색은 당첨 등수 근처') : '';
    if (g.finalCards) for (const [o, c] of g.finalCards) {
      c.card.classList.toggle('out', !inFinal[o] && !won.has(o));
      const t = inFinal[o] > 1 ? `×${inFinal[o]}` : inFinal[o] || won.has(o) ? '' : '풍덩';
      if (c.cnt.textContent !== t) c.cnt.textContent = t;
    }
  }

  /* ── 이름표 ──────────────────────────────────────────── */
  function paintTags(k) {
    const g = game;
    const r = g.race;
    const box = $('tags');
    let list = g.over ? [] : g.director.focus.filter((i) => r.state[i] !== OUT && r.state[i] !== GOAL).slice(0, 12);
    // 공이 몇 개뿐이면 전부 이름을 보여 준다.
    if (!g.over && r.n <= 12 && (r.phase === 'race' || r.phase === 'mix')) list = r.leaders();
    // 결선 공이 많으면 가장자리에 몰린, 곧 떨어질 공만 이름을 띄운다. 깜빡이지 않게 0.8초마다 다시 고른다.
    if ((r.phase === 'final' || r.phase === 'pocket') && g.director.focus.length > 8) {
      if (!g.riskAt || r.t > g.riskAt) {
        g.riskAt = r.t + 0.8 * sim.TEMPO;
        g.risk = g.director.focus.slice().sort((p, q) => Math.abs(r.x[q]) - Math.abs(r.x[p])).slice(0, 6);
      }
      list = g.risk.filter((i) => r.state[i] === POCKET);
    }
    while (box.children.length < list.length) box.append(document.createElement('span'));
    while (box.children.length > list.length) box.lastChild.remove();
    const big = view.h > 440 && (r.phase === 'final' || r.phase === 'pocket' || r.phase === 'plinko'); // 낮은 화면에서는 배를 가리지 않게 작게 둔다
    const placed = [];
    const zoom = view.h > 820 ? Math.min(1.7, view.h / 820) : 1; // 큰 화면에서는 이름표도 키운다
    box.style.setProperty('--zoom', zoom);
    const tags = list.map((i) => {
      const [x, y] = view.ballPos(i, k);
      const [px, py] = view.project(x, y + (r.phase === 'race' || r.phase === 'mix' ? r.r : r.ballR || r.r) + 0.25);
      return { i, px, py };
    }).sort((a, b) => b.py - a.py);
    tags.forEach((t, n) => {
      const e = box.children[n];
      const who = g.people[r.owner[t.i]];
      if (e.textContent !== who.name) e.textContent = who.name;
      e.className = big ? 'big' : '';
      e.style.borderColor = who.color;
      const w = ([...who.name].length * (big ? 19 : 13) + 22) * zoom, h = (big ? 32 : 23) * zoom;
      let y = t.py;
      for (let tries = 0; tries < 12; tries++) {
        const hit = placed.find((q) => Math.abs(q.x - t.px) < (q.w + w) / 2 && Math.abs(q.y - y) < h);
        if (!hit) break;
        y = hit.y - h - 1;
      }
      placed.push({ x: t.px, y, w });
      const x = Math.max(w / 2 + 2, Math.min(view.w - w / 2 - 2, t.px));
      e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      e.style.opacity = y < 20 || y > view.h + 10 ? 0 : 1;
    });
  }

  /* ── 미니맵 ──────────────────────────────────────────── */
  const ZONE_TINT = { mix: '#4d64ab', pins: '#2f7d6e', stars: '#6d59b3', balloon: '#4a93cf', santa: '#ad4a6b', slope: '#3d83a8', gate: '#96603f' };
  let mapBase = null;
  function paintMap(rebuild) {
    const cv = $('minimap');
    const box = cv.getBoundingClientRect();
    if (!box.width || !game) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const r = game.race;
    const c = r.course;
    const top = 8, bottom = r.mode === 'last' ? c.Y.water - 3 : c.Y.gate - 3;
    const W = box.width * dpr, H = box.height * dpr;
    const X = (x) => ((x + c.HW) / (c.HW * 2)) * (W - 8 * dpr) + 4 * dpr;
    const Y = (y) => ((top - y) / (top - bottom)) * (H - 12 * dpr) + 6 * dpr;
    if (rebuild || !mapBase || mapBase.width !== Math.round(W) || mapBase.height !== Math.round(H) || mapBase.race !== r) {
      mapBase = document.createElement('canvas');
      mapBase.width = cv.width = Math.round(W);
      mapBase.height = cv.height = Math.round(H);
      mapBase.race = r;
      const g = mapBase.getContext('2d');
      c.zones.forEach((z, i) => {
        const y1 = Y(Math.min(top, z.y)), y2 = Y(i + 1 < c.zones.length ? c.zones[i + 1].y : c.Y.gate);
        g.fillStyle = ZONE_TINT[z.id];
        g.fillRect(X(-c.HW), y1, X(c.HW) - X(-c.HW), y2 - y1);
      });
      if (r.mode === 'last') {
        g.fillStyle = '#35508f';
        g.fillRect(X(-c.HW), Y(c.Y.gate), X(c.HW) - X(-c.HW), Y(c.Y.water) - Y(c.Y.gate));
        g.fillStyle = '#5ec8e5';
        g.fillRect(X(-c.HW), Y(c.Y.water), X(c.HW) - X(-c.HW), Y(bottom) - Y(c.Y.water));
      }
      g.strokeStyle = 'rgba(255,255,255,.75)';
      g.lineWidth = 1.5 * dpr;
      g.beginPath();
      for (const s of [...c.roofs, ...c.walls.slice(1)]) {
        if (Math.abs(s[1]) < top + 200 && s[1] <= top) {
          g.moveTo(X(s[0]), Y(s[1]));
          g.lineTo(X(s[2]), Y(s[3]));
        }
      }
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,.4)';
      for (const p of [...c.pins, ...c.stars]) g.fillRect(X(p.x) - dpr * 0.6, Y(p.y) - dpr * 0.6, dpr * 1.4, dpr * 1.4);
      g.strokeStyle = '#ffd24a';
      g.lineWidth = 2.5 * dpr;
      g.beginPath();
      g.moveTo(X(-c.HW), Y(c.Y.gate));
      g.lineTo(X(c.HW), Y(c.Y.gate));
      g.stroke();
    }
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(mapBase, 0, 0);
    const near = new Set(game.director.focus);
    const size = (r.n > 200 ? 1.1 : 1.8) * dpr;
    for (const pass of [0, 1]) for (let i = 0; i < r.n; i++) {
      const s = r.state[i];
      if (s === OUT || s === GOAL || near.has(i) !== (pass === 1)) continue;
      g.fillStyle = s === GHOST ? '#9fb0cc' : game.people[r.owner[i]].color;
      g.beginPath();
      g.arc(X(r.x[i]), Y(r.y[i]), pass ? size * 1.9 : size, 0, 7);
      g.fill();
      if (pass) {
        g.strokeStyle = '#fff';
        g.lineWidth = dpr;
        g.stroke();
      }
    }
    if (r.phase === 'plinko' || r.phase === 'done') return;
    const p = game.director.pos;
    const half = p.d * Math.tan((view.camera.fov * Math.PI) / 360);
    g.strokeStyle = '#fff';
    g.lineWidth = 2 * dpr;
    const y1 = Math.max(2, Y(p.y + half)), y2 = Math.min(H - 2, Y(p.y - half));
    g.strokeRect(1.5 * dpr, y1, W - 3 * dpr, Math.max(4, y2 - y1));
  }

  /* ── 반복 ────────────────────────────────────────────── */
  let last = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    if (!game || !view) return;
    const g = game;
    const r = g.race;
    // 늦게 들어온 사람은 지난 시간만큼 빠르게 따라잡는다.
    if (g.skip > 0) {
      const until = performance.now() + 24;
      while (g.skip > 0 && r.phase !== 'done' && performance.now() < until) {
        r.step();
        g.skip--;
        for (const e of r.events.splice(0)) onEvent(e, true);
      }
      if (r.phase === 'final') view.pocketOpen = 1;
      if (r.phase === 'done') g.skip = 0;
      view.snapshot();
    } else {
      g.acc += dt * sim.TEMPO * g.director.timeScale() * (window.__speed || 1);
      let steps = 0;
      while (g.acc >= sim.DT && steps < 8 * (window.__speed || 1)) {
        view.snapshot();
        r.step();
        g.acc -= sim.DT;
        steps++;
        for (const e of r.events.splice(0)) onEvent(e, false);
        if (g !== game) return;
      }
      if (g.acc > 0.2) g.acc = 0;
    }
    const k = Math.min(1, g.acc / sim.DT);
    const look = g.director.update(dt);
    view.frame(dt, k, look, g.director.focus);
    if (g.over && Math.random() < dt * 14) view.confetti(look.x, look.y + 6, 8);
    $('sky').style.transform = `translateY(${(-6 * Math.min(1, Math.max(0, (10 - look.y) / 190))).toFixed(2)}%)`;
    paintTags(k);
    if (now > g.nextRoster) {
      g.nextRoster = now + 400;
      paintRoster();
    }
    if (now > (g.nextMap || 0)) {
      g.nextMap = now + 60;
      paintMap(false);
      phaseText();
    }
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
    setup.init(() => {
      // 설정을 고치면 받은 판이 아니라 새 판이 된다.
      if (!shared) return;
      shared = null;
      $('shared').hidden = true;
    });
    $('together').hidden = $('copyRace').hidden = isFile; // 파일로 열면 남에게 줄 주소가 없다
    $('start').disabled = true;
    view = new XP.View($('canvas'));
    await Promise.all([sim.init(), view.load()]);
    setup.render();
    new ResizeObserver(layout).observe($('stage'));
    requestAnimationFrame(frame);

    $('start').onclick = () => {
      audio.unlock();
      const seed = shared ? shared.seed : newSeed();
      start(copyCfg(), seed);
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
      if (!game || game.over || performance.now() < armed) {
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
      if (game && !game.over && !new URLSearchParams(location.search).has('auto')) e.preventDefault();
    });
    $('toSetup').onclick = toSetup;
    $('again').onclick = () => {
      audio.unlock();
      start(game.cfg, newSeed());
    };
    $('copyRace').onclick = () => copy(linkOf({ cfg: game.cfg, seed: game.seed }), '이 판을 그대로 볼 수 있는 링크예요');
    $('mute').onclick = () => {
      audio.unlock();
      audio.setMuted(!audio.isMuted());
      paintMute();
    };
    document.addEventListener('pointerdown', () => audio.unlock(), { once: true });

    shared = readLink();
    if (shared) {
      setup.set(shared.cfg);
      if (shared.at > Date.now() - 180000) return waitFor(shared, false);
      $('shared').hidden = false;
      $('shared').textContent = '링크로 받은 판이에요. 시작하면 같은 결과가 나와요.';
    }
    if (query.get('auto') === '1') start(copyCfg(), newSeed());
  }
  boot().catch((error) => {
    console.error('시작하지 못했습니다', error);
    $('summary').textContent = '이 브라우저에서는 3D 화면을 열 수 없어요. 최신 크롬이나 사파리로 열어 주세요.';
    $('summary').classList.add('bad');
  });
})();
