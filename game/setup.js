// 설정 화면: 명단·규칙·상품 입력. 값은 이 브라우저에만 저장한다.
(function () {
  'use strict';
  const XP = (window.XP = window.XP || {});
  const { roster } = XP;
  const KEY = 'jurypin-christmas:setup';
  const $ = (id) => document.getElementById(id);
  const MODES = [
    { id: 'last', icon: '⛵', name: '마지막까지 생존', text: '먼저 도착한 공만 결선에 올라요. 끝까지 물에 안 빠지면 우승!' },
    { id: 'first', icon: '🏁', name: '1등으로 도착', text: '결승 굴뚝에 가장 먼저 들어간 공이 우승해요.' },
    { id: 'nth', icon: '🎯', name: '지정 등수', text: '정해 둔 등수로 들어온 공이 당첨돼요.' },
  ];
  const TASTES = [['mild', '🍭', '순한맛'], ['hot', '🌶️', '얼큰한 맛'], ['fire', '🔥', '매운맛']];
  const FINALE = [['auto', '아무거나'], ['ship', '바이킹'], ['wheel', '리스 바퀴']];
  const PRIZE_MODE = [['match', '등수대로'], ['plinko', '플링코로 뽑기']];
  let cfg = null;
  let onChange = () => {};

  const cssColor = (i) => {
    const h = Math.round(roster.hue(i) * 360);
    // 같은 계열이 되풀이되는 사람은 밝기를 바꿔 구분한다.
    return `hsl(${h}, ${[88, 78, 92][i % 3]}%, ${[54, 68, 42][Math.floor(i / 8) % 3]}%)`; // three.js 도 읽는 쉼표 표기
  };
  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(cfg));
    } catch (error) {
      // 저장할 수 없는 환경에서도 그대로 쓸 수 있다.
    }
  }
  function load() {
    try {
      return roster.normalize(JSON.parse(localStorage.getItem(KEY)));
    } catch (error) {
      return roster.defaults();
    }
  }
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const k in attrs) {
      if (k === 'on') for (const e in attrs.on) n.addEventListener(e, attrs.on[e]);
      else if (k in n && k !== 'list') n[k] = attrs[k];
      else n.setAttribute(k, attrs[k]);
    }
    n.append(...kids);
    return n;
  };
  const aria = (n, label) => {
    n.setAttribute('aria-label', label);
    return n;
  };

  function changed(full) {
    save();
    if (full) render();
    else summary();
    onChange();
  }
  function personRow(p, i) {
    const dot = el('i', { className: 'dot' });
    dot.style.background = cssColor(i);
    const name = aria(el('input', {
      type: 'text', value: p.name, maxLength: roster.MAX_NAME, className: 'name',
      on: {
        change(e) {
          const v = roster.clean(e.target.value);
          if (v) p.name = v;
          cfg.people = roster.dedupe(cfg.people);
          changed(true);
        },
        keydown(e) {
          if (e.key === 'Enter' && !e.isComposing) e.target.blur();
        },
      },
    }), `${i + 1}번 참가자 이름`);
    const count = aria(el('input', {
      type: 'number', value: p.balls, min: 0, max: roster.MAX_BALLS_EACH, inputMode: 'numeric', className: 'count',
      on: {
        change(e) {
          p.balls = roster.clampInt(e.target.value, 0, roster.MAX_BALLS_EACH, p.balls);
          e.target.value = p.balls;
          changed(false);
        },
      },
    }), `${p.name} 공 개수`);
    const step = (d) => () => {
      p.balls = roster.clampInt(p.balls + d, 0, roster.MAX_BALLS_EACH, 1);
      count.value = p.balls;
      changed(false);
    };
    return el('div', { className: 'person' }, dot, name,
      aria(el('button', { type: 'button', className: 'step', on: { click: step(-1) } }, '−'), `${p.name} 공 빼기`), count,
      aria(el('button', { type: 'button', className: 'step', on: { click: step(1) } }, '+'), `${p.name} 공 더하기`),
      aria(el('button', { type: 'button', className: 'del', on: { click() { cfg.people.splice(i, 1); changed(true); } } }, '×'), `${p.name} 삭제`));
  }
  function pills(box, list, value, pick) {
    box.replaceChildren(...list.map(([id, name]) => {
      const b = el('button', { type: 'button', className: 'pill', on: { click: () => pick(id) } }, name);
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(id === value));
      return b;
    }));
  }
  function setMode(id) {
    if (cfg.mode === id) return;
    cfg.mode = id;
    if (id === 'nth' && cfg.prizeMode === 'plinko') {
      cfg.prizeMode = 'match';
      XP.toast('지정 등수는 플링코와 함께 쓸 수 없어서 상품을 등수대로 나눠요.');
    }
    // 지정 등수로 바꾸면 3등부터, 다른 규칙에서는 상품 순서가 곧 등수다.
    cfg.prizes.forEach((p, i) => (p.rank = id === 'nth' ? 3 + i : i + 1));
    changed(true);
  }
  function setPrizeMode(id) {
    cfg.prizeMode = id;
    if (id === 'plinko' && cfg.mode === 'nth') {
      setMode('last'); // 다시 그리기와 저장까지 한다
      return XP.toast('플링코는 지정 등수와 함께 쓸 수 없어서 규칙을 "마지막까지 생존"으로 바꿨어요.');
    }
    changed(true);
  }
  function render() {
    $('people').replaceChildren(...cfg.people.map(personRow));
    $('peopleCount').textContent = `${cfg.people.length}명`;
    $('addPerson').disabled = cfg.people.length >= roster.MAX_PEOPLE;
    $('modes').replaceChildren(...MODES.map((m) => {
      const b = el('button', { type: 'button', className: 'choice', on: { click: () => setMode(m.id) } }, el('span', { className: 'choice-icon' }, m.icon), el('b', {}, m.name), el('small', {}, m.id === 'nth' && cfg.prizeMode === 'plinko' ? '플링코로 뽑을 때는 쓸 수 없어요. 고르면 등수대로 나누기로 바뀌어요.' : m.text));
      b.classList.toggle('blocked', m.id === 'nth' && cfg.prizeMode === 'plinko');
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(cfg.mode === m.id));
      return b;
    }));
    $('tastes').replaceChildren(...TASTES.map(([id, icon, name]) => {
      const b = el('button', { type: 'button', className: 'choice taste', on: { click: () => { cfg.taste = id; changed(true); } } }, el('span', { className: 'choice-icon' }, icon), el('b', {}, name));
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(cfg.taste === id));
      return b;
    }));
    $('finaleRow').hidden = cfg.mode !== 'last';
    pills($('finale'), FINALE, cfg.finale, (id) => { cfg.finale = id; changed(true); });
    $('prizes').replaceChildren(...cfg.prizes.map((p, i) => {
      const rank = cfg.mode === 'nth'
        ? el('label', { className: 'rank' }, aria(el('input', { type: 'number', min: 1, max: roster.MAX_BALLS, value: p.rank, inputMode: 'numeric', on: { change(e) { p.rank = roster.clampInt(e.target.value, 1, roster.MAX_BALLS, p.rank); e.target.value = p.rank; changed(false); } } }), '당첨 등수'), '등')
        : el('span', { className: 'rank' }, cfg.prizeMode === 'plinko' ? '🎁' : `${i + 1}등`);
      const name = aria(el('input', { type: 'text', value: p.name, maxLength: 24, className: 'name', on: { change(e) { p.name = roster.clean(e.target.value, 24) || p.name; e.target.value = p.name; changed(false); } } }), `상품 ${i + 1} 이름`);
      const del = aria(el('button', { type: 'button', className: 'del', disabled: cfg.prizes.length < 2, on: { click() { cfg.prizes.splice(i, 1); if (cfg.prizes.length < 2) cfg.prizeMode = 'match'; changed(true); } } }, '×'), `${p.name} 삭제`);
      return el('div', { className: 'prize' }, rank, name, del);
    }));
    $('addPrize').disabled = cfg.prizes.length >= roster.MAX_PRIZES;
    $('addPrize').textContent = cfg.prizes.length >= roster.MAX_PRIZES ? `상품은 ${roster.MAX_PRIZES}개까지예요` : '상품 추가';
    $('prizeModeRow').hidden = cfg.prizes.length < 2;
    pills($('prizeMode'), PRIZE_MODE, cfg.prizeMode, setPrizeMode);
    $('prizeNote').textContent = cfg.prizeMode === 'plinko'
      ? '상품보다 많은 사람이 도전해요. 공이 떨어진 칸의 상품을 받고, 상품이 다 나가면 남은 사람은 탈락이에요. 등수와 상관없이 정해지므로 지정 등수는 쓸 수 없어요.'
      : cfg.mode === 'nth' ? '지정 등수에서는 플링코를 쓸 수 없어요.' : '적은 순서대로 1등 상품, 2등 상품이 돼요.';
    $('allowRepeat').checked = cfg.allowRepeat;
    summary();
  }
  function summary() {
    const bad = roster.problem(cfg);
    const total = roster.totalBalls(cfg);
    const s = $('summary');
    s.textContent = bad || `${cfg.people.filter((p) => p.balls > 0).length}명 · 공 ${total}개 · 약 1분`;
    s.classList.toggle('bad', !!bad);
    $('start').disabled = $('together').disabled = !!bad;
  }
  function all(d) {
    for (const p of cfg.people) p.balls = roster.clampInt(p.balls + d, 1, roster.MAX_BALLS_EACH, 1);
    changed(true);
  }
  function bulk(replace) {
    const add = roster.parse($('bulkText').value, roster.DEFAULT_BALLS);
    if (!add.length) return $('bulkText').focus();
    const next = replace ? add : cfg.people.concat(add);
    const cut = next.length - roster.MAX_PEOPLE;
    cfg.people = roster.dedupe(next.slice(0, roster.MAX_PEOPLE));
    $('bulkText').value = '';
    changed(true);
    if (cut > 0) XP.toast(`${roster.MAX_PEOPLE}명까지 넣을 수 있어서 ${cut}명은 빠졌어요.`);
  }
  function init(change) {
    onChange = change;
    cfg = load();
    $('addPerson').onclick = () => {
      cfg.people.push({ name: `참가자 ${cfg.people.length + 1}`, balls: roster.DEFAULT_BALLS });
      cfg.people = roster.dedupe(cfg.people);
      changed(true);
      const last = $('people').lastElementChild.querySelector('.name');
      last.focus();
      last.select();
    };
    $('resetPeople').onclick = () => { cfg.people = roster.defaults().people; changed(true); };
    $('allMinus').onclick = () => all(-1);
    $('allPlus').onclick = () => all(1);
    $('bulkOpen').onclick = () => {
      const open = ($('bulk').hidden = !$('bulk').hidden);
      $('bulkOpen').setAttribute('aria-expanded', String(!open));
      if (!open) $('bulkText').focus();
    };
    $('bulkAdd').onclick = () => bulk(false);
    $('bulkReplace').onclick = () => bulk(true);
    $('addPrize').onclick = () => {
      const top = Math.max(0, ...cfg.prizes.map((p) => p.rank));
      cfg.prizes.push({ name: `선물 ${cfg.prizes.length + 1}`, rank: cfg.mode === 'nth' ? top + 1 : cfg.prizes.length + 1 });
      changed(true);
    };
    $('allowRepeat').onchange = (e) => { cfg.allowRepeat = e.target.checked; changed(false); };
    render();
  }
  XP.setup = {
    init, render, cssColor, MODES,
    get: () => cfg,
    set(next) { cfg = roster.normalize(next); render(); },
  };
})();
