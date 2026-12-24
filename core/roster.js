// 명단·상품·설정 값 정리. DOM 에 의존하지 않는다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.XP = root.XP || {}).roster = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const MAX_PEOPLE = 100;
  const MAX_BALLS_EACH = 100;
  const MAX_BALLS = 1000;
  const MAX_PRIZES = 5;
  const MAX_NAME = 20;
  const DEFAULT_BALLS = 5;
  const DEFAULT_PEOPLE = ['루돌프', '눈사람', '진저맨', '산타', '꼬마요정', '펭귄', '북극곰', '호두병정'];
  const MODES = ['last', 'first', 'nth'];
  const TASTES = ['mild', 'hot', 'fire']; // 순한맛, 얼큰한 맛, 매운맛

  const clean = (s, max) =>
    [...String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f\u200b\u200c\u200e\u200f\u202a-\u202e]/g, ' ').replace(/\s+/g, ' ').trim()]
      .slice(0, max || MAX_NAME)
      .join('')
      .replace(/^\u200d+|\u200d+$/g, ''); // 가족 이모지를 잇는 글자는 남기되 끝에 홀로 남으면 지운다
  const clampInt = (v, a, b, d) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(b, Math.max(a, n)) : d;
  };

  // 같은 이름은 "이름 (2)" 로 구분한다. 앞에 있는 이름은 바뀌지 않는다.
  function dedupe(people) {
    const used = new Set();
    return people.map((p) => {
      let name = p.name;
      for (let k = 2; used.has(name); k++) {
        const tail = ` (${k})`;
        name = [...p.name].slice(0, MAX_NAME - tail.length).join('') + tail;
      }
      used.add(name);
      return { name, balls: p.balls };
    });
  }

  // 한 줄에 한 명 또는 쉼표 구분. "이름*3", "이름 x3", "이름<TAB>3"(엑셀) 을 공 개수로 읽는다.
  function parse(text, balls) {
    const out = [];
    for (const piece of String(text || '').split(/[\r\n,]+/)) {
      const m = piece.match(/^(.*?)(?:\s*[*×]\s*|\s+[xX]\s*|\t+)(\d+)\s*$/);
      const name = clean(m ? m[1] : piece);
      if (name) out.push({ name, balls: clampInt(m ? m[2] : balls, 1, MAX_BALLS_EACH, DEFAULT_BALLS) });
    }
    return out;
  }

  function defaults() {
    return {
      people: DEFAULT_PEOPLE.map((name) => ({ name, balls: DEFAULT_BALLS })),
      mode: 'last',
      prizeMode: 'match', // match: 등수에 상품 매칭, plinko: 결승선에서 바뀌는 상품
      prizes: [{ name: '크리스마스 선물', rank: 1 }],
      allowRepeat: false,
      finale: 'auto', // auto | ship | wheel
      taste: 'mild',
    };
  }

  // 1등·마지막 우승은 상품 순서가 곧 등수다. 지정 등수만 방장이 등수를 적는다.
  const rankOf = (cfg, i) => (cfg.mode === 'nth' ? cfg.prizes[i].rank : i + 1);

  // 저장값·링크처럼 믿을 수 없는 입력을 안전한 설정으로 바꾼다.
  function normalize(raw) {
    const d = defaults();
    if (!raw || typeof raw !== 'object') return d;
    const people = Array.isArray(raw.people)
      ? raw.people
          .slice(0, MAX_PEOPLE)
          .map((p) => ({ name: clean(p && p.name), balls: clampInt(p && p.balls, 0, MAX_BALLS_EACH, DEFAULT_BALLS) }))
          .filter((p) => p.name)
      : d.people;
    const prizes = Array.isArray(raw.prizes)
      ? raw.prizes
          .slice(0, MAX_PRIZES)
          .map((p, i) => ({ name: clean(p && p.name, 24), rank: clampInt(p && p.rank, 1, MAX_BALLS, i + 1) }))
          .filter((p) => p.name)
      : d.prizes;
    return {
      people: dedupe(people),
      mode: MODES.includes(raw.mode) ? raw.mode : d.mode,
      // 플링코는 떨어진 칸이 상품을 정하므로 지정 등수와 함께 쓸 수 없다.
      prizeMode: raw.prizeMode === 'plinko' && raw.mode !== 'nth' ? 'plinko' : 'match',
      prizes: prizes.length ? prizes : d.prizes,
      allowRepeat: raw.allowRepeat === true,
      finale: ['ship', 'wheel'].includes(raw.finale) ? raw.finale : 'auto',
      // 맛을 고르기 전에 만든 링크에는 맛이 없다. 그때 규칙인 순한맛으로 열어 같은 결과를 보여 준다.
      taste: TASTES.includes(raw.taste) ? raw.taste : d.taste,
    };
  }

  const totalBalls = (cfg) => cfg.people.reduce((s, p) => s + p.balls, 0);

  // 시작할 수 없는 이유(사람이 읽는 문장). 없으면 빈 문자열.
  function problem(cfg) {
    const playing = cfg.people.filter((p) => p.balls > 0).length;
    const total = totalBalls(cfg);
    if (playing < 2) return '공이 있는 참가자가 2명 이상이어야 해요.';
    if (total > MAX_BALLS) return `공이 ${total}개예요. ${MAX_BALLS}개까지 넣을 수 있어요.`;
    if (!cfg.allowRepeat && cfg.prizes.length > playing) return `상품 ${cfg.prizes.length}개를 나눠 받기에는 참가자가 ${playing}명뿐이에요.`;
    if (cfg.prizes.length > total) return '상품이 공보다 많아요.';
    if (cfg.prizeMode === 'plinko' && cfg.prizes.length < 2) return '플링코는 상품이 2개 이상일 때 고를 수 있어요.';
    if (cfg.prizeMode === 'plinko' && cfg.prizes.some((p) => p.name === '꽝')) return '플링코에서는 상품 이름을 "꽝"으로 지을 수 없어요.';
    if (cfg.mode === 'nth') {
      const ranks = cfg.prizes.map((p) => p.rank);
      if (new Set(ranks).size !== ranks.length) return '같은 등수에 상품이 두 개 있어요.';
      const worst = Math.max(...ranks);
      if (worst > total) return `공이 ${total}개라 ${worst}등은 나올 수 없어요.`;
    }
    return '';
  }

  // 링크 공유용. 한글 이름이 있으므로 UTF-8 로 바꾼 뒤 base64url 로 적는다.
  function encode(obj) {
    const bytes = new TextEncoder().encode(JSON.stringify(obj));
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decode(text) {
    try {
      const s = atob(String(text).replace(/-/g, '+').replace(/_/g, '/'));
      return JSON.parse(new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0))));
    } catch (error) {
      return null;
    }
  }

  // 황금비 간격 색상. 인원이 많아도 이웃한 사람끼리 색이 겹치지 않는다.
  const hue = (i) => (i * 0.618034 + 0.02) % 1;

  return {
    TASTES, MAX_PEOPLE, MAX_BALLS_EACH, MAX_BALLS, MAX_PRIZES, MAX_NAME, DEFAULT_BALLS,
    clean, clampInt, dedupe, parse, defaults, normalize, totalBalls, problem, rankOf, encode, decode, hue,
  };
});
