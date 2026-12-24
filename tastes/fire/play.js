// 매운맛의 한 판 진행: 시뮬레이션을 실시간으로 진행시키고 화면·소리·글자를 맞춘다. 대기실과 링크는 game/lobby.js 가 맡는다.
(function () {
  'use strict';
  const XP = window.XP; // 이 맛만의 이름 공간
  const { sim, audio, setup } = XP;
  const $ = (id) => document.getElementById(id);
  const { RUN, POCKET, OUT, GOAL, GHOST } = sim;
  const toast = (text, kind, hold) => XP.toast(text, kind, hold);
  const screen = (name) => XP.screen(name);
  let view = null;
  let game = null;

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
    game = { race, people, cfg, seed, acc: 0, over: false, nextRoster: 0, count: 0, notes: [], tagAt: new Map(), rowY: new Float64Array(people.length).fill(99), outAt: people.map(() => 0), tagged: [], skip: Math.round(((skip || 0) * sim.TEMPO) / sim.DT) };
    game.director = new XP.Director(race, view);
    window.__race = race; // 자동 확인 도구가 읽는다
    buildRoster();
    $('finalists').replaceChildren();
    $('tags').replaceChildren();
    $('notes').replaceChildren();
    $('countdown').replaceChildren();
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
    paintCount(r);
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
      case 'bomb':
        view.blast(e.k, e.x, e.y);
        view.burst(e.x, e.y, [0xffd24a, 0xffffff, 0xff4d62, 0xff9a3d], e.left ? 50 : 90, { speed: 12, life: 0.9, size: 0.34, gravity: 5 });
        if (near(e.y)) audio.play('boom', 0.8, 0.95 + Math.random() * 0.1);
        if (!near(e.y)) break;
        // 진저맨 등장 알림을 덮지 않게 겹치면 다음 폭발 때 알린다.
        if (!g.bombTold && performance.now() > (g.gingerTold || 0) + 1600) {
          g.bombTold = true;
          toast('폭탄볼! 닿으면 둘레 공까지 뒤로 밀려나요', 'hot', 1500);
        }
        note(e.x, e.y, pushed(e.hit));
        break;
      case 'gingerStart':
        audio.play('warn', 0.8);
        g.gingerTold = performance.now();
        toast('미친 진저맨 출몰! 잡힌 공은 탈락이에요', 'hot', 1600);
        break;
      case 'smash': {
        view.gingerCatch(e);
        const color = view.colors[r.owner[e.ball]].getHex();
        view.burst(e.x, e.y, [color, color, 0xffffff], e.carry ? 10 : 36, { speed: e.carry ? 5 : 10, vy: 4, life: 0.8, size: 0.3 });
        if (!near(e.y)) break;
        audio.play('out', 0.6, 1.2);
        if (!e.carry) audio.play('boom', 0.35, 1.7);
        note(e.x, e.y, `${name(e.ball)} ${e.carry ? '납치!' : '와장창!'}`, true);
        break;
      }
      case 'santaStart':
        audio.play('hoho', 0.9);
        toast('산타가 폭탄볼까지 던져요!', 'gold', 1200);
        break;
      case 'throw':
        view.throwArm(e.k);
        if (near(e.y)) audio.play('throw', 0.35);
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
      if (r.state[i] !== OUT || r.smashed.has(i) || r.y[i] > r.course.Y.floor + 20) continue;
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
  // 결선 장치가 흔들리기 전 화면 가운데에 크게 세는 숫자
  function paintCount(r) {
    const on = r.phase === 'final' && r.final.t0 >= 0 && !game.over;
    const left = on ? Math.ceil((sim.INTRO - (r.t - r.final.t0)) / sim.TEMPO) : 0;
    const n = left > 0 ? Math.min(left, Math.round(sim.INTRO / sim.TEMPO)) : 0;
    if (game.count === n) return;
    game.count = n;
    const digit = document.createElement('b');
    digit.textContent = n;
    $('countdown').replaceChildren(...(n ? [digit] : [])); // 새로 넣어 튀어나오는 움직임을 숫자마다 다시 시작한다
    $('countdown').style.left = `${view.project(0, r.course.Y.pivot)[0].toFixed(0)}px`; // 장치 바로 위
    if (n) audio.play('tick', 0.9, n <= 3 ? 1.3 : 1);
  }
  // 폭탄에 밀린 사람. 셋 이상이면 수로 줄인다.
  function pushed(hit) {
    const who = [...new Set(hit.map((i) => game.race.owner[i]))].map((o) => game.people[o].name);
    if (!who.length) return '펑!';
    return who.length <= 2 ? `${who.join(', ')} 뒤로!` : `${who[0]} 외 ${who.length - 1}명 뒤로!`;
  }
  // 일이 벌어진 자리에 잠깐 뜨는 말
  // 한꺼번에 여러 개가 떠서 어지럽지 않게 둘까지만 둔다. 공이 탈락한 소식(strong)은 밀려난 소식을 대신한다.
  function note(x, y, text, strong) {
    if (game.notes.length >= 2) {
      const weak = strong ? game.notes.findIndex((n) => !n.strong) : -1;
      if (weak < 0) return;
      game.notes.splice(weak, 1)[0].e.remove();
    }
    const e = document.createElement('b');
    e.textContent = text;
    if (view.w < 500) e.style.fontSize = '14px';
    $('notes').append(e);
    game.notes.push({ e, x, y, strong, t: performance.now() });
  }
  function paintNotes() {
    const now = performance.now();
    const put = []; // 이번에 놓은 자리
    game.notes = game.notes.filter((n) => {
      const age = (now - n.t) / 1500;
      if (age >= 1) {
        n.e.remove();
        return false;
      }
      const [px, py] = view.project(n.x, n.y + 2 + age * 1.5);
      const half = n.e.offsetWidth / 2 + 6;
      // 터진 자리가 화면 밖이면 숨기고, 가장자리에 걸리면 안쪽으로 당긴다.
      const seen = py > 0 && py < view.h;
      const left = Math.max(half, Math.min(view.w - half, px));
      let top = Math.max(158, Math.min(view.h - 30, py)); // 위쪽 안내문 아래
      if (seen) {
        for (const q of put) if (Math.abs(q.left - left) < q.half + half && Math.abs(q.top - top) < 38) top = q.top + (top < q.top && q.top > 200 ? -38 : 38);
        put.push({ left, top, half });
      }
      n.e.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px) translate(-50%, -50%)`;
      n.e.style.opacity = !seen ? 0 : age > 0.75 ? (1 - age) * 4 : 1;
      return true;
    });
  }
  // 결선 이름표: 위로 쌓지 않고 옆으로 펼친다. 붙어 있는 공끼리 묶어 한 줄(넘치면 두세 줄)로 놓고 공까지 선을 긋는다.
  function spreadTags(tags, zoom) {
    const room = Math.max(200, view.w * (view.w > 700 ? 0.72 : 0.96));
    tags.sort((a, b) => a.px - b.px);
    // 펼친 폭끼리 부딪히는 묶음은 합쳐서 다시 펼친다.
    const wideOf = (list) => Math.min(room, list.reduce((s, t) => s + t.w + 6, 0));
    const midOf = (list) => list.reduce((s, t) => s + t.px, 0) / list.length;
    const groups = [];
    for (const t of tags) {
      let list = [t];
      while (groups.length) {
        const last = groups[groups.length - 1];
        if (midOf(list) - midOf(last) >= (wideOf(list) + wideOf(last)) / 2) break;
        list = groups.pop().concat(list);
      }
      groups.push(list);
    }
    for (const list of groups) {
      const top = Math.min(...list.map((t) => t.py));
      const mid = midOf(list);
      const rows = Math.ceil(list.reduce((s, t) => s + t.w + 6, 0) / room);
      for (let q = 0; q < rows; q++) {
        const row = list.filter((_, n) => n % rows === q);
        const wide = row.reduce((s, t) => s + t.w + 6, -6);
        let x = Math.max(4, Math.min(view.w - wide - 4, mid - wide / 2));
        for (const t of row) {
          t.x = x + t.w / 2;
          t.y = list.length > 1 ? top - (12 + q * 36) * zoom : t.py;
          x += t.w + 6;
        }
      }
    }
  }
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
        g.risk = g.director.focus.slice().sort((p, q) => Math.abs(r.x[q]) - Math.abs(r.x[p])).filter((p, n, all) => all.findIndex((q) => r.owner[q] === r.owner[p]) === n).slice(0, 6); // 한 사람은 한 번만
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
      const w = ([...g.people[r.owner[i]].name].length * (big ? 19 : 13) + 22) * zoom;
      return { i, px, py, w, x: px, y: py };
    }).sort((a, b) => b.py - a.py);
    const spread = r.phase === 'final' || r.phase === 'pocket';
    if (spread) spreadTags(tags, zoom);
    tags.forEach((t, n) => {
      const e = box.children[n];
      const who = g.people[r.owner[t.i]];
      if (e.textContent !== who.name) e.textContent = who.name;
      e.className = `${big ? 'big' : ''} ${spread ? 'line' : ''}`;
      e.style.borderColor = who.color;
      const w = t.w, h = (big ? 32 : 23) * zoom;
      let y = t.y, hide = false;
      if (spread) {
        // 공이 자리를 바꿀 때 이름표가 튀지 않게 천천히 따라간다.
        const was = g.tagAt.get(t.i);
        if (was) {
          const follow = Math.hypot(t.x - was[0], y - was[1]) > 90 ? 0.4 : 0.18; // 많이 뒤처지면 빨리 따라붙는다
          t.x = was[0] + (t.x - was[0]) * follow;
          y = was[1] + (y - was[1]) * follow;
        }
        g.tagAt.set(t.i, [t.x, y]);
        // 공이 화면 아래 진출자 카드 뒤에 있으면 이름표를 띄우지 않는다.
        hide = t.py > view.h - 64 || y > view.h - 64;
        const dx = t.px - t.x, dy = t.py - y;
        e.style.setProperty('--len', `${Math.hypot(dx, dy).toFixed(1)}px`);
        e.style.setProperty('--turn', `${Math.atan2(-dx, Math.max(1, dy)).toFixed(3)}rad`);
      } else for (let tries = 0; tries < 12; tries++) {
        const hit = placed.find((q) => Math.abs(q.x - t.px) < (q.w + w) / 2 && Math.abs(q.y - y) < h);
        if (!hit) break;
        // 같은 사람 이름이 겹치거나 세 층 넘게 쌓이면 아래쪽 공을 가리므로 띄우지 않는다.
        if (hit.who === who || tries > 1) {
          hide = true;
          break;
        }
        y = hit.y - h - 1;
      }
      if (!hide) placed.push({ x: t.x, y, w, who });
      const x = Math.max(w / 2 + 2, Math.min(view.w - w / 2 - 2, t.x));
      e.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      e.style.opacity = hide || y < 20 || y > view.h + 10 ? 0 : 1;
    });
  }

  /* ── 미니맵 ──────────────────────────────────────────── */
  const ZONE_TINT = { mix: '#4d64ab', pins: '#2f7d6e', stars: '#6d59b3', balloon: '#4a93cf', santa: '#3a8296', slope: '#3d83a8', kitchen: '#b0506a', gate: '#96603f' };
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
      g.fillStyle = '#ff5a6e';
      for (const p of c.bombs) {
        g.beginPath();
        g.arc(X(p.x), Y(p.y), 2.6 * dpr, 0, 7);
        g.fill();
      }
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
    paintNotes();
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

  // 맛을 처음 쓸 때 한 번만 준비한다.
  async function ready(canvas) {
    view = new XP.View(canvas);
    await Promise.all([sim.init(), view.load()]);
    requestAnimationFrame(frame);
  }
  XP.play = { ready, layout, start, stop, now: () => game };
})();
