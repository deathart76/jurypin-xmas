// 규칙과 물리. 화면 없이 step() 만 반복 호출해도 한 판이 끝난다.
// 화면은 이 객체의 상태를 읽고 events 를 가져갈 뿐, 결과에 영향을 주지 않는다.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../../core/rng.js'), require('./course.js'), require('../../core/roster.js'), require('../../vendor/rapier.js'));
  else (root.XP = root.XP || {}).sim = factory(root.XP.rng, root.XP.course, root.XP.roster, root.RAPIER);
})(typeof self !== 'undefined' ? self : this, function (rng, courses, roster, rapierModule) {
  'use strict';
  const R = rapierModule.default || rapierModule;
  const { sin, cos, len, clamp, PI, TAU } = rng;
  const DT = 1 / 60;
  const GRAVITY = 14; // 공이 빠르게 떨어지되 눈으로 따라갈 수 있는 정도
  const DAMPING = 0.8;
  const BOUNCE = 0.6; // 공 탄성. 결선에서는 배 위에서 튀어 나가지 않게 낮춘다
  const BOUNCE_FINAL = 0.4;
  const MAX_SPEED = 24;
  const TEMPO = 1.35; // 화면에서 흘려보내는 배속. 물리 계산은 그대로 두고 전체를 빠르게 보여 준다
  const MIX_TIME = 7;
  const BOMB = { lives: 4, until: 50, reach: 5, push: 0.8, up: 22, side: 2, rest: 2.5 }; // 터지는 횟수, 치우는 때(화면 초), 충격파가 닿는 거리, 미는 시간(초), 위·옆 속도, 다시 부풀기까지(초)
  const TOSS = { reach: 3.2, push: 0.45, up: 17 }; // 산타가 던진 폭탄볼의 거리·시간·속도
  const GINGER = { per: 4, limit: 30, kitchen: 2, speed: 8, away: 6, reach: 1.15, patience: 7, most: 4, joy: 0.7, apart: 6.5 }; // 진저맨 한 명이 맡는 공의 수, 한 판에 나오는 최대 수, 부엌에서 나오는 빈도 배율, 쫓는 속도, 나가는 속도, 잡는 거리, 포기하기까지(초), 한꺼번에 나와 있는 수, 잡고 뽐내는 시간(초), 서로 떨어지는 거리
  const HARD_CAP = 120 * TEMPO; // 경주가 화면 시간 2분을 넘으면 그때의 순서로 확정한다
  const GRACE = 2 * TEMPO; // 정원이 찬 뒤 문이 닫히기까지(화면 시간 2초). 이 사이에 들어온 공도 결선에 오른다
  const QUOTA = 5;
  const MISS = '꽝';
  const INTRO = 5 * TEMPO; // 첫 공이 결선 장치에 닿은 뒤 흔들기까지(화면 시간 5초)
  const FINAL_R = 0.42;
  const LABEL_TIME = 1.2;

  // 공 상태
  const RUN = 0; // 경주 중
  const CALM = { star: 35 * TEMPO, pin: 45 * TEMPO };
  const BALLOON_GAP = 3.9; // 위아래 풍선 사이(줄까지 겹치지 않는 거리)
  const POCKET = 1; // 결선 확정
  const OUT = 2; // 탈락(또는 경기 종료 후 남은 공)
  const GOAL = 3; // 결승선 통과
  const GHOST = 4; // 이미 당첨된 사람의 남은 공. 굴러가지만 등수에 세지 않는다.

  // 충돌 그룹: 구제 중인 공은 벽에만 부딪힌다.
  const G_WALL = 1, G_OBST = 2, G_BALL = 4, G_GIFT = 8;
  const group = (member, filter) => ((member << 16) | filter) >>> 0;
  const ALL = G_WALL | G_OBST | G_BALL | G_GIFT;
  const BALL_GROUPS = group(G_BALL, ALL);
  const PASS_GROUPS = group(G_BALL, G_WALL);

  let ready = null;
  const init = () => (ready = ready || R.init());

  class Race {
    constructor(cfg, seed) {
      this.cfg = cfg;
      this.seed = seed >>> 0;
      this.mode = cfg.mode;
      const rs = (salt) => rng.stream(this.seed, salt);
      this.rand = { mixer: rs(rng.SALT.mixer), balloon: rs(rng.SALT.balloon), gift: rs(rng.SALT.gift), runner: rs(rng.SALT.runner), final: rs(rng.SALT.final), plinko: rs(rng.SALT.plinko), rescue: rs(rng.SALT.rescue), ginger: rs(rng.SALT.ginger) };

      // 공 번호를 시드로 섞는다. 번호가 출발 자리이자 동시 판정의 마지막 기준이다.
      const owners = [];
      cfg.people.forEach((p, o) => { for (let i = 0; i < p.balls; i++) owners.push(o); });
      rs(rng.SALT.slot).shuffle(owners);
      const n = (this.n = owners.length);
      this.owner = Uint8Array.from(owners);
      this.course = courses.build(n, cfg.mode, this.seed);
      this.r = this.course.r;
      this.state = new Uint8Array(n);
      this.x = new Float64Array(n);
      this.y = new Float64Array(n);
      this.vx = new Float64Array(n);
      this.vy = new Float64Array(n);
      this.a = new Float64Array(n);
      this.best = new Float64Array(n).fill(99); // 지금까지 가장 깊이 내려간 높이
      this.anchorX = new Float64Array(n);
      this.stuck = new Float64Array(n); // 진행이 멈춘 시간
      this.pass = new Float64Array(n); // 일시 통과 남은 시간
      this.lastX = new Float64Array(n);
      this.lastY = new Float64Array(n);

      // 당첨 단위: 1인 1상품이면 사람, 중복 허용이면 공
      this.unit = cfg.allowRepeat ? (b) => b : (b) => this.owner[b];
      this.units = cfg.allowRepeat ? n : new Set(owners).size;
      this.prizes = cfg.prizes.map((p, i) => ({ name: p.name, rank: roster.rankOf(cfg, i), ball: -1 }));
      // 플링코는 상품보다 많은 도전자를 올리고, 상품이 다 나가면 남은 도전자는 탈락한다.
      // 상품은 플링코에서 정해지므로 그 전까지는 이름 없는 도전 자리만 채운다.
      this.plinkoMode = cfg.prizeMode === 'plinko';
      const spare = clamp(this.units - this.prizes.length - 1, 0, clamp(this.prizes.length, 2, 6));
      this.seats = this.plinkoMode ? Array.from({ length: this.prizes.length + spare }, (_, i) => ({ name: null, rank: i + 1, ball: -1 })) : this.prizes;
      this.topRank = Math.max(...this.prizes.map((p) => p.rank));
      this.quota = Math.min(n, Math.max(2, Math.min(Math.ceil(n / 2), QUOTA)));
      this.needUnits = Math.min(this.units, this.plinkoMode ? this.seats.length + 1 : Math.max(2, this.topRank));
      this.finalType = cfg.finale !== 'auto' ? cfg.finale : this.rand.final.next() < 0.5 ? 'ship' : 'wheel';

      this.t = 0;
      this.stepN = 0;
      this.propN = 0; // 풍선·선물·썰매가 함께 쓰는 번호. 겹치면 화면이 서로를 바꿔 그린다
      this.phase = 'mix'; // mix → race → (pocket → final) → (plinko) → done
      this.phaseT = 0;
      this.events = [];
      this.winners = []; // {ball, prize, rank}
      this.order = []; // 결승선 통과 순서(공 번호)
      this.rankCount = 0;
      this.pocket = [];
      this.closeAt = -1; // 정원이 차면 문 닫을 시각
      this.fallen = []; // 결선에서 떨어진 순서
      this.once = {};
      this.stats = { nudge: 0, hammer: 0, ghost: 0, carry: 0, escape: 0, blast: 0, hardCap: false, zone: {} };
      this.balloons = [];
      this.gifts = [];
      this.runners = [];
      this.nextBalloon = 0;
      this.nextGift = 0;
      this.giftSide = 0;
      this.laneAt = this.course.lanes.map((_, i) => 1 + i * 1.1);
      this.laneDir = this.rand.runner.sign();
      this.blasts = []; // 던진 폭탄볼이 일으킨 충격파
      this.thrown = 0;
      this.smashed = new Set(); // 진저맨이 깨뜨린 공
      this.gingers = [];
      this.gingerLeft = Math.min(GINGER.limit, Math.floor(n / GINGER.per)); // 공이 아주 많으면 화면이 뒤덮이지 않게 30명까지만 나온다
      this.gingerGap = 42 / Math.max(1, this.gingerLeft);
      this.nextGinger = MIX_TIME + 2;
      this.plinko = { left: [], contest: 0, closed: [], sleigh: 0, queue: [], live: [], next: 0, labels: [], shift: 0, shiftAt: 0, landed: [] };
      this.slatOpen = 0;
      this.final = { t0: -1, stage: -1, angle: 0, phase: 0, amp: 0, spin: 0, holes: [], rail: 2, stopAt: -1, spinV: 0 };
      this.few = n < 12;
      this.buildWorld();
    }

    emit(type, data) {
      this.events.push(Object.assign({ type, t: this.t }, data));
    }
    first(type, data) {
      if (this.once[type]) return;
      this.once[type] = true;
      this.emit(type, data);
    }

    /* ── 판 만들기 ───────────────────────────────────────── */
    buildWorld() {
      const c = this.course;
      const w = (this.world = new R.World({ x: 0, y: -GRAVITY }));
      w.timestep = DT;
      this.queue = new R.EventQueue(true);
      this.hitOf = new Map(); // collider handle → 소리·반짝임 대상
      const MAX = R.CoefficientCombineRule.Max;
      const wallGroups = group(G_WALL, ALL);
      const obstGroups = group(G_OBST, ALL);
      const segment = (x1, y1, x2, y2, th, body, back) => {
        const dx = x2 - x1, dy = y2 - y1, l = len(dx, dy);
        // 회전각 대신 방향 벡터로 볼록 껍질을 만들면 삼각함수가 필요 없다.
        const nx = (-dy / l) * th, ny = (dx / l) * th;
        // back: 맵 바깥쪽으로 더하는 두께. 무거운 선물에 눌려도 벽을 통과하지 못하게 한다.
        const out = back ? (nx * (x1 + x2) >= 0 ? 1 : -1) * (back / th) : 0;
        const p = 1 + Math.max(0, out), q = 1 + Math.max(0, -out);
        const d = R.ColliderDesc.convexHull(new Float32Array([x1 + nx * p, y1 + ny * p, x2 + nx * p, y2 + ny * p, x2 - nx * q, y2 - ny * q, x1 - nx * q, y1 - ny * q]));
        return w.createCollider(d.setFriction(0.05).setRestitution(0.35).setRestitutionCombineRule(MAX).setCollisionGroups(wallGroups), body);
      };
      this.segment = segment;
      for (const s of c.walls) segment(s[0], s[1], s[2], s[3], 0.25, undefined, s[1] === s[3] ? 0 : 1);
      // 벽 두 장이 꺾여 만나는 곳은 바깥쪽이 쐐기처럼 벌어진다. 세게 튕긴 공이 끼어들지 못하게 뒤에서 메운다.
      for (const a of c.walls) for (const b of c.walls) {
        if (a[2] !== b[0] || a[3] !== b[1] || !a[2]) continue;
        const la = len(a[0] - a[2], a[1] - a[3]), lb = len(b[2] - b[0], b[3] - b[1]);
        const ox = -((a[0] - a[2]) / la + (b[2] - b[0]) / lb), oy = -((a[1] - a[3]) / la + (b[3] - b[1]) / lb);
        const l = len(ox, oy);
        if (l < 1e-6 || ox * a[2] <= 0) continue; // 안쪽으로 볼록한 모서리는 틈이 없다
        // 꼭짓점에 꽂히지 않게 안쪽에 짧은 빗면을 댄다.
        const cut = Math.min(0.9, la / 3, lb / 3);
        segment(a[2] + ((a[0] - a[2]) / la) * cut, a[3] + ((a[1] - a[3]) / la) * cut, b[0] + ((b[2] - b[0]) / lb) * cut, b[1] + ((b[3] - b[1]) / lb) * cut, 0.25, undefined, 1);
        const plug = R.ColliderDesc.ball(1).setTranslation(a[2] + (ox / l) * 1.05, a[3] + (oy / l) * 1.05);
        w.createCollider(plug.setFriction(0.05).setRestitution(0.35).setRestitutionCombineRule(MAX).setCollisionGroups(wallGroups));
      }
      for (const q of c.roofs) segment(q[0], q[1], q[2], q[3], 0.25).setFriction(0.03);
      for (const l of c.ledges) {
        const d = R.ColliderDesc.convexHull(new Float32Array([l.x, l.y + l.h / 2, l.x - l.side * l.w, l.y - l.h / 2, l.x, l.y - l.h / 2]));
        w.createCollider(d.setFriction(0.02).setRestitution(0.5).setRestitutionCombineRule(MAX).setCollisionGroups(wallGroups));
      }
      const lively = (this.lively = []); // 시간이 지나면 얌전해지는 장애물
      const pin = (p, i, kind) => {
        const col = w.createCollider(
          R.ColliderDesc.ball(p.r).setTranslation(p.x, p.y).setFriction(0.05).setRestitution(p.rest === undefined ? 0.55 : p.rest)
            .setRestitutionCombineRule(MAX).setCollisionGroups(obstGroups).setActiveEvents(R.ActiveEvents.COLLISION_EVENTS));
        this.hitOf.set(col.handle, { kind, i });
        if (kind === 'pin') lively.push({ col, rest: p.rest * 0.55, at: CALM.pin });
      };
      c.pins.forEach((p, i) => pin(p, i, 'pin'));
      c.bumps.forEach((p, i) => pin(Object.assign({ rest: 0.9 }, p), i, 'bump'));
      c.plinko.pins.forEach((p, i) => pin(p, i, 'peg'));

      const mover = (x, y) => w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y));
      const obst = (desc, body, rest) => w.createCollider(desc.setFriction(0.05).setRestitution(rest).setRestitutionCombineRule(MAX).setCollisionGroups(obstGroups), body);
      this.mixers = c.mixers.map((m) => {
        const body = mover(m.x, m.y);
        obst(R.ColliderDesc.cuboid(m.arm, 0.16), body, 0.5);
        obst(R.ColliderDesc.cuboid(0.16, m.arm), body, 0.5);
        return { body, angle: 0 };
      });
      const starBody = (s) => {
        const rest = s.y > c.Y.gate ? 2.3 : 0.45; // 별 회전문은 공을 통통 튕겨 순위를 섞고, 플링코 별은 얌전하다
        const body = mover(s.x, s.y);
        const pt = (k, r) => [r * cos(PI / 2 + (k * PI) / 5), r * sin(PI / 2 + (k * PI) / 5)];
        const core = [];
        for (let k = 0; k < 5; k++) {
          const a = pt(k * 2 - 1, s.r * 0.45), b = pt(k * 2, s.r), d = pt(k * 2 + 1, s.r * 0.45);
          core.push(...a);
          lively.push({ col: obst(R.ColliderDesc.convexHull(new Float32Array([...a, ...b, ...d, 0, 0])), body, rest), rest: 0.45, at: CALM.star });
        }
        lively.push({ col: obst(R.ColliderDesc.convexHull(new Float32Array(core)), body, rest), rest: 0.45, at: CALM.star });
        return { body, angle: s.phase * TAU };
      };
      this.stars = c.stars.map(starBody);
      this.plinkoStars = c.plinko.stars.map(starBody);
      // 당첨된 칸을 막는 문. 평소에는 꺼 둔다.
      this.doors = Array.from({ length: c.plinko.slots }, (_, i) => {
        const k = c.plinko;
        const door = obst(R.ColliderDesc.cuboid(k.slotW / 2 - 0.05, 0.12).setTranslation(-k.hw + (i + 0.5) * k.slotW, k.lock - 0.05), undefined, 1.2);
        door.setEnabled(false);
        return door;
      });
      // 산타 썰매: 공이 떨어지는 길목을 오가며 공을 사방으로 튕겨 낸다.
      this.sleigh = mover(0, c.plinko.sleighY);
      obst(R.ColliderDesc.cuboid(1.6, 0.3), this.sleigh, 1.3);
      obst(R.ColliderDesc.ball(0.95).setTranslation(0, 1), this.sleigh, 1.3);
      this.rotor = { body: mover(c.rotor.x, c.rotor.y), angle: 0 };
      for (let k = 0; k < 3; k++) obst(R.ColliderDesc.cuboid(c.rotor.arm, 0.12).setRotation((k * PI) / 3), this.rotor.body, 0.3);
      this.slats = c.slats.map((s) => {
        const body = mover(s.x, s.y);
        w.createCollider(R.ColliderDesc.cuboid(s.half, 0.14).setFriction(0.05).setRestitution(0.3).setCollisionGroups(wallGroups), body);
        return { body, angle: 0 };
      });
      this.bombs = c.bombs.map((b) => ({ x: b.x, y: b.y, r: b.r, left: BOMB.lives, push: 0, rest: 0, hit: [], col: obst(R.ColliderDesc.ball(b.r).setTranslation(b.x, b.y), undefined, 0.5) }));
      for (const s of c.santas) obst(R.ColliderDesc.ball(s.r).setTranslation(s.x, s.y), undefined, 0.8);
      if (c.mode !== 'last') {
        // 결승 깔때기 위를 오가는 사탕지팡이: 막판 순위를 한 번 더 흔든다.
        this.cane = { body: mover(0, c.Y.funnel - 1), x: 0 };
        obst(R.ColliderDesc.capsule(1.1, 0.22), this.cane.body, 0.9);
      }

      // 결선 대기 공간과 장치
      const p = c.pocket;
      this.pocketWalls = [];
      if (c.mode === 'last') {
        for (const s of [-1, 1]) {
          this.pocketWalls.push(segment(s * p.hw, p.top, s * p.hw, p.bottom, 0.2));
          this.pocketWalls.push(segment(s * c.chimney, p.top, s * p.hw, p.top, 0.2));
        }
        this.pocketFloor = segment(-p.hw, p.bottom, p.hw, p.bottom, 0.2);
        this.lid = segment(-c.chimney - 0.2, p.top, c.chimney + 0.2, p.top, 0.2);
        this.lid.setEnabled(false);
        for (const s of [-1, 1]) segment(s * c.HW, c.Y.gate - 3, s * c.HW, c.Y.water - 4, 0.25);
        if (this.finalType === 'ship') this.buildShip();
        else this.buildWheel();
      }

      const k = c.plinko;
      for (const s of [-1, 1]) segment(s * k.hw, k.top + 4, s * k.hw, k.bottom, 0.2);
      segment(-k.hw, k.bottom, k.hw, k.bottom, 0.2);
      segment(-k.hw, k.top + 4, k.hw, k.top + 4, 0.2);
      for (const x of k.dividers) {
        w.createCollider(R.ColliderDesc.capsule((k.lock - k.bottom) / 2 - 0.1, 0.1).setTranslation(x, (k.lock + k.bottom) / 2).setFriction(0.02).setRestitution(0.3).setCollisionGroups(wallGroups));
      }

      // 공: 천장 아래에 줄 맞춰 놓으면 교반 장치 위로 쏟아진다.
      this.balls = [];
      const gap = this.r * 2.1;
      const perRow = Math.floor((c.ROOM * 2 - 1.2) / gap);
      const colliders = (this.colliders = []);
      for (let i = 0; i < this.n; i++) {
        const row = Math.floor(i / perRow);
        const inRow = Math.min(perRow, this.n - row * perRow);
        this.x[i] = ((i % perRow) - (inRow - 1) / 2) * gap + (row % 2 ? this.r * 0.4 : 0);
        this.y[i] = 0.8 + row * gap;
        const body = w.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(this.x[i], this.y[i]).setLinearDamping(DAMPING).setAngularDamping(0.6).setCcdEnabled(true).setCanSleep(false));
        colliders.push(w.createCollider(R.ColliderDesc.ball(this.r).setRestitution(BOUNCE).setFriction(0.08).setDensity(1).setCollisionGroups(BALL_GROUPS), body));
        this.balls.push(body);
      }
    }

    buildShip() {
      const s = this.course.ship;
      const w = this.world;
      const body = (this.device = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(s.x, s.y)));
      const deckY = (x) => -s.depth + s.arc - Math.sqrt(s.arc * s.arc - x * x);
      const parts = 10;
      for (let i = 0; i < parts; i++) {
        const x1 = -s.half + (i * 2 * s.half) / parts, x2 = x1 + (2 * s.half) / parts;
        this.segment(x1, deckY(x1), x2, deckY(x2), 0.16, body).setFriction(0.25);
      }
      // 난간은 높은 안전 그물 → 난간 → 낮은 난간 → 없음 순으로 내려간다.
      const top = deckY(s.half);
      this.rails = [6, 1.1, 0.5].map((h) => [-1, 1].map((side) => this.segment(side * s.half, top - 0.1, side * (s.half + 0.12 * h), top + h, 0.12, body)));
      this.setRail(0);
    }
    setRail(level) {
      this.final.rail = level;
      this.rails.forEach((pair, i) => pair.forEach((col) => col.setEnabled(i === level)));
    }

    buildWheel() {
      const c = this.course.wheel;
      const body = (this.device = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(c.x, c.y)));
      this.rim = [];
      for (let i = 0; i < c.segs; i++) {
        const a = (i / c.segs) * TAU, b = ((i + 1.04) / c.segs) * TAU;
        this.rim.push(this.segment(c.r * cos(a), c.r * sin(a), c.r * cos(b), c.r * sin(b), 0.2, body));
      }
      this.final.holes = this.rim.map((_, i) => Math.abs(i + 0.5 - c.segs / 4) < c.segs / 8); // 위쪽 입구
      // 안쪽 막대: 공을 끌어올렸다 떨어뜨린다.
      this.paddles = [];
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU + 0.2;
        this.paddles.push(this.segment(c.r * cos(a), c.r * sin(a), (c.r - 1.3) * cos(a), (c.r - 1.3) * sin(a), 0.12, body));
      }
      this.paddles.forEach((p) => p.setEnabled(false));
      this.applyHoles();
    }
    applyHoles() {
      this.rim.forEach((col, i) => col.setEnabled(!this.final.holes[i]));
    }

    /* ── 한 스텝 ─────────────────────────────────────────── */
    step() {
      if (this.phase === 'done' && this.phaseT > 12) return;
      this.t = ++this.stepN * DT;
      this.phaseT += DT;
      this.moveDevices();
      this.world.step(this.queue);
      this.readBalls();
      this.queue.drainCollisionEvents((a, b, on) => {
        if (!on) return;
        const hit = this.hitOf.get(a) || this.hitOf.get(b);
        if (hit) this.emit('hit', hit);
      });
      if (this.phase === 'mix' && this.t >= MIX_TIME) {
        this.setPhase('race');
        this.emit('open');
      }
      if (this.phase === 'race') {
        this.updateBalloons();
        this.updateBombs();
        this.updateGifts();
        this.updateRunners();
        this.updateGingers();
        this.checkGate();
        this.rescue();
        if (this.phase === 'race' && this.closeAt >= 0 && (this.t >= this.closeAt || !this.state.includes(RUN))) this.closeGate();
        this.calmDown();
        if (this.phase === 'race' && this.t >= HARD_CAP) this.forceFinish();
      } else {
        if (this.gifts.length || this.runners.length || this.balloons.length) this.clearProps();
        if (this.phase === 'pocket' || this.phase === 'final') this.updateFinal();
        else if (this.phase === 'plinko') this.updatePlinko();
      }
    }
    setPhase(name) {
      this.phase = name;
      this.phaseT = 0;
      this.emit('phase', { name });
    }

    readBalls() {
      const c = this.course;
      for (let i = 0; i < this.n; i++) {
        const s = this.state[i];
        if (s === OUT || s === GOAL) continue;
        const b = this.balls[i];
        const p = b.translation();
        const v = b.linvel();
        let vx = v.x, vy = v.y;
        const speed = len(vx, vy);
        if (speed > MAX_SPEED) {
          vx *= MAX_SPEED / speed;
          vy *= MAX_SPEED / speed;
          b.setLinvel({ x: vx, y: vy }, true);
        }
        this.x[i] = p.x;
        this.y[i] = p.y;
        this.vx[i] = vx;
        this.vy[i] = vy;
        this.a[i] = b.rotation();
        // 맵 이탈: 마지막 정상 위치로 되돌리고 기록한다.
        if (s === RUN || s === GHOST) {
          const limit = p.y > c.Y.floor ? c.ROOM : c.HW;
          if (!(Math.abs(p.x) < limit + 0.1) || p.y > c.Y.hopper + 0.3) {
            this.stats.escape++;
            this.place(i, this.lastX[i] * 0.95, this.lastY[i]);
          } else {
            this.lastX[i] = p.x;
            this.lastY[i] = p.y;
          }
        }
      }
    }
    place(i, x, y, vx, vy) {
      this.balls[i].setTranslation({ x, y }, true);
      this.balls[i].setLinvel({ x: vx || 0, y: vy || 0 }, true);
      this.x[i] = x;
      this.y[i] = y;
    }
    push(i, vx, vy) {
      this.balls[i].setLinvel({ x: vx, y: vy }, true);
      this.vx[i] = vx;
      this.vy[i] = vy;
    }
    // 판에서 빼낸다. 화면은 마지막 위치에서 눈가루로 흩어지게 그린다.
    remove(i, state) {
      this.state[i] = state;
      this.balls[i].setEnabled(false);
    }

    moveDevices() {
      const c = this.course;
      const turn = (o, spin) => {
        o.angle += spin * DT;
        o.body.setNextKinematicRotation(o.angle);
      };
      if (this.phase === 'mix' || this.phase === 'race') {
        // 교반 장치는 천천히 돌기 시작해 세지다가, 중간에 한 번 방향을 바꾼다.
        const t = this.t;
        const k = t < 1 ? t : t < 3.9 ? 1 : t < 4.5 ? 1 - (t - 3.9) / 0.3 : -1;
        this.mixers.forEach((m, i) => turn(m, c.mixers[i].spin * k));
        this.stars.forEach((s, i) => turn(s, c.stars[i].spin));
        // 한 방향으로만 돌면 한쪽 벽의 공을 끝없이 밀어 올린다. 주기마다 방향을 바꿔 놓아 준다.
        turn(this.rotor, c.rotor.spin * sin((this.t / c.rotor.swing) * TAU));
        if (this.phase === 'race' && this.slatOpen < 1) {
          this.slatOpen = Math.min(1, this.slatOpen + DT / 0.55);
          this.slats.forEach((s, i) => {
            s.angle = c.slats[i].side * this.slatOpen * (PI / 2);
            s.body.setNextKinematicRotation(s.angle);
          });
        }
        if (this.cane) {
          this.cane.x = 7 * sin((this.t / 3.2) * TAU);
          this.cane.body.setNextKinematicTranslation({ x: this.cane.x, y: c.Y.funnel - 1 });
        }
      }
      if (this.phase === 'plinko') {
        this.plinkoStars.forEach((s, i) => turn(s, c.plinko.stars[i].spin));
        this.plinko.sleigh = 5.4 * sin(((this.phaseT - 3.2) / 4.4) * TAU); // 공이 내려올 때 가운데를 지난다
        this.sleigh.setNextKinematicTranslation({ x: this.plinko.sleigh, y: c.plinko.sleighY });
      }
      for (const g of this.runners) {
        g.x += g.v * DT;
        g.body.setNextKinematicTranslation({ x: g.x, y: g.y + 0.25 * sin(this.t * 6 + g.id) });
      }
    }

    /* ── 장애물 ──────────────────────────────────────────── */
    lead() {
      let y = 99;
      for (let i = 0; i < this.n; i++) if (this.state[i] === RUN && this.y[i] < y) y = this.y[i];
      return y;
    }
    updateBalloons() {
      const Y = this.course.Y;
      if (!this.once.balloonStart) {
        if (this.lead() > Y.stars) return;
        this.first('balloonStart');
        this.nextBalloon = this.t;
      }
      if (this.t >= this.nextBalloon) {
        this.floatOne();
      }
      const keep = [];
      const tall = 1.14; // 그림처럼 위아래로 조금 길게 판정한다
      for (const b of this.balloons) {
        b.y += b.v * DT;
        // 다른 기믹과는 부딪히지 않는다. 화면에서도 앞쪽으로 지나가 별 구간 위까지 떠오른다.
        if (b.y > Y.stars) {
          this.emit('pop', { x: b.x, y: b.y, hue: b.hue, quiet: true });
          continue;
        }
        let hit = false;
        for (let i = 0; i < this.n; i++) {
          if (this.state[i] !== RUN && this.state[i] !== GHOST) continue;
          const dx = this.x[i] - b.x, dy = (this.y[i] - b.y) / tall, d = len(dx, dy);
          if (d < b.r + this.r) {
            hit = true;
            break;
          }
        }
        if (!hit) {
          keep.push(b);
          continue;
        }
        // 터지면서 가까운 공을 바깥으로 크게 튕긴다.
        for (let i = 0; i < this.n; i++) {
          if (this.state[i] !== RUN && this.state[i] !== GHOST) continue;
          const dx = this.x[i] - b.x, dy = (this.y[i] - b.y) / tall, d = len(dx, dy) || 1;
          if (d > b.r + this.r + 0.7) continue;
          const k = d < b.r + this.r ? 13 : 7;
          this.push(i, (dx / d) * k, Math.max(5.5, (dy / d) * k));
        }
        this.emit('pop', { x: b.x, y: b.y, hue: b.hue });
      }
      this.balloons = keep;
    }
    floatOne() {
      const Y = this.course.Y;
      // 산타 구간과 겹칠 때는 뜸하게 띄워 화면이 붐비지 않게 한다.
      this.nextBalloon = this.t + 0.8 * (this.once.santaStart ? 1.6 : 1) * (this.few ? 1.3 : this.n > 100 ? 0.43 : 0.5) * this.rand.balloon.range(0.8, 1.3);
      // 다 떠오를 때까지 앞 풍선과 겹치지 않을 자리를 찾는다. 없으면 이번에는 띄우지 않는다.
      const y = Y.santa - 0.5, r = 1.1;
      let best = null, most = -1, seen = 0;
      for (let tries = 0; tries < 12 && seen < 3; tries++) {
        const x = this.rand.balloon.range(-10.3, 10.3), v = this.rand.balloon.range(2.2, 3.1);
        const clear = this.balloons.every((b) => Math.abs(b.x - x) > r * 2 + 0.2 || (b.y - y > BALLOON_GAP && Y.stars - y - (v * (Y.stars - b.y)) / b.v > BALLOON_GAP));
        if (!clear) continue;
        // 되는 자리 세 곳만 보고 그중 공이 많이 내려오는 쪽을 고른다. 다 살펴 고르면 노린 티가 난다.
        seen++;
        const due = this.countNear(x, 2.2, Y.open - 6, Y.stars + 8);
        if (due > most) {
          most = due;
          best = { x, v };
        }
      }
      if (best) this.balloons.push({ id: ++this.propN, x: best.x, y, r, v: best.v, hue: this.rand.balloon.int(3) });
    }
    // 공이 닿으면 바로 터져 둘레의 공까지 한동안 위로 민다. 앞선 공이 먼저 터뜨리므로 뒤 공이 따라잡을 틈이 생긴다.
    // 앞 무리가 다 지나갔을 때. 뒤처진 공을 더 괴롭히지 않는다.
    get late() {
      return this.t > BOMB.until * TEMPO;
    }
    updateBombs() {
      const runs = (i) => this.state[i] === RUN || this.state[i] === GHOST;
      this.bombs.forEach((b, k) => {
        const far = (i) => len(this.x[i] - b.x, this.y[i] - b.y);
        if (b.push > 0) {
          b.push -= DT;
          this.blow(b, BOMB.up);
          return;
        }
        if (b.rest > 0) {
          b.rest -= DT;
          if (b.rest <= 0) b.col.setEnabled(true);
          return;
        }
        if (b.left <= 0) return;
        if (this.late) return void (b.left = 0, b.col.setEnabled(false)); // 뒤처진 공이 끝없이 되밀리지 않게 치운다
        let touched = false;
        for (let i = 0; i < this.n && !touched; i++) touched = this.state[i] === RUN && far(i) < b.r + this.r + 0.12;
        if (!touched) return;
        b.left--;
        b.push = BOMB.push;
        b.rest = b.left ? BOMB.rest : 0;
        b.col.setEnabled(false);
        b.hit = [];
        for (let i = 0; i < this.n; i++) if (runs(i) && far(i) < b.r + BOMB.reach) b.hit.push(i);
        this.stats.blast += b.hit.length;
        this.emit('bomb', { k, x: b.x, y: b.y, left: b.left, balls: b.hit.length, hit: b.hit.slice() });
      });
    }
    blow(b, up) {
      for (const i of b.hit) {
        if (this.state[i] !== RUN && this.state[i] !== GHOST) continue;
        // 벽 옆 공을 벽 쪽으로 계속 밀면 무리에 눌려 벽을 뚫는다.
        const side = (BOMB.side * (this.x[i] - b.x)) / b.r;
        this.push(i, side * this.x[i] > 0 && Math.abs(this.x[i]) > this.course.HW - 1.5 ? 0 : side, up);
      }
    }
    // 산타가 던진 폭탄볼. 공에 닿거나 시간이 다 되면 고정된 폭탄볼보다 작게 터진다.
    updateBombGifts() {
      this.blasts = this.blasts.filter((b) => {
        b.push -= DT;
        this.blow(b, TOSS.up);
        return b.push > 0;
      });
      for (const g of this.gifts) {
        if (!g.bomb || g.gone) continue;
        const far = (i) => len(this.x[i] - g.x, this.y[i] - g.y);
        let touched = this.t >= g.until - DT;
        for (let i = 0; i < this.n && !touched; i++) touched = this.state[i] === RUN && far(i) < g.size + this.r + 0.12;
        if (!touched) continue;
        g.gone = true;
        const hit = [];
        for (let i = 0; i < this.n; i++) if ((this.state[i] === RUN || this.state[i] === GHOST) && far(i) < g.size + TOSS.reach) hit.push(i);
        this.stats.blast += hit.length;
        this.blasts.push({ x: g.x, y: g.y, r: 1.2, push: TOSS.push, hit });
        this.emit('bomb', { k: -1, x: g.x, y: g.y, left: 1, balls: hit.length, hit: hit.slice() });
      }
    }
    updateGifts() {
      const c = this.course;
      const near = this.once.santaStart || this.lead() < c.Y.santa + 5;
      if (!near) return;
      if (!this.once.santaStart) {
        this.first('santaStart');
        this.nextGift = this.t + 0.3;
        this.idleGift = this.t;
      }
      this.updateBombGifts();
      if (this.t >= this.nextGift && this.gifts.length < 6) {
        // 다음 차례부터 돌아가며, 앞에 공이 지나가는 산타가 그 공을 겨눠 던진다. 누구 공인지는 보지 않는다.
        let s = null, aim = null;
        for (let k = 0; k < c.santas.length && !aim; k++) {
          s = c.santas[(this.giftSide + k) % c.santas.length];
          aim = this.aimGift(s);
        }
        if (!aim && this.t < this.idleGift) {
          this.nextGift = this.t + 0.2;
          return this.sweepGifts();
        }
        if (!aim) s = c.santas[this.giftSide];
        this.idleGift = this.t + 3; // 공이 없어도 가끔은 던져 산타가 놀지 않게 한다
        this.giftSide = (c.santas.indexOf(s) + 1) % c.santas.length;
        this.nextGift = this.t + (this.late ? 2.5 : 0.7) * (this.few ? 1.2 : 0.85) * this.rand.gift.range(0.85, 1.2);
        const vx = aim ? aim[0] : -s.side * this.rand.gift.range(6, 12), vy = aim ? aim[1] : this.rand.gift.range(2, 7);
        const bomb = !this.late && ++this.thrown % 3 === 0; // 세 번에 한 번은 폭탄볼
        this.throwGift(c.santas.indexOf(s), s.x - s.side * 2.5, s.y + 1, vx, vy, this.rand.gift.range(0.55, 0.75), bomb);
      }
      this.sweepGifts();
    }
    throwGift(k, x, y, vx, vy, size, bomb) {
      const body = this.world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y).setLinvel(vx, vy).setAngvel(this.rand.gift.range(-7, 7)).setCcdEnabled(true));
      const shape = bomb ? R.ColliderDesc.ball(size) : R.ColliderDesc.cuboid(size, size);
      this.world.createCollider(shape.setDensity(1.4).setRestitution(0.5).setFriction(0.2).setCollisionGroups(group(G_GIFT, ALL)), body);
      this.gifts.push({ id: ++this.propN, body, size, bomb: !!bomb, until: this.t + 4, x, y, a: 0, hue: this.rand.gift.int(4) });
      this.emit('throw', { k, y: this.course.santas[k].y });
    }
    // 폭 안에서 위아래 두 높이 사이를 지나는 공의 수
    countNear(x, half, low, high) {
      let n = 0;
      for (let i = 0; i < this.n; i++) if (this.state[i] === RUN && this.y[i] > low && this.y[i] < high && Math.abs(this.x[i] - x) < half) n++;
      return n;
    }
    // 앞을 지나는 공 가운데 아무나 골라 그 근처로 던진다. 노린 티가 나지 않게 크게 빗나가게 둔다. 던질 만한 공이 없으면 null
    aimGift(s) {
      const T = 0.7, x = s.x - s.side * 2.5, y = s.y + 1;
      const list = [];
      for (let i = 0; i < this.n; i++) if (this.state[i] === RUN && this.y[i] > s.y - 6 && this.y[i] < s.y + 9 && (this.x[i] - x) * -s.side > 2) list.push(i);
      if (!list.length) return null;
      const i = list[this.rand.gift.int(list.length)];
      const dx = this.x[i] - x + this.rand.gift.range(-4.5, 4.5);
      const dy = this.y[i] - 3 - y + this.rand.gift.range(-2.5, 2.5);
      return [-s.side * clamp(dx * -s.side / T, 4, 18), clamp(dy / T + (GRAVITY * T) / 2, -4, 11)];
    }
    sweepGifts() {
      const c = this.course;
      this.gifts = this.gifts.filter((g) => {
        const p = g.body.translation();
        g.x = p.x;
        g.y = p.y;
        g.a = g.body.rotation();
        if (!g.gone && this.t < g.until && p.y > c.Y.slope + 3 && Math.abs(p.x) < c.HW + 1) return true;
        this.world.removeRigidBody(g.body);
        if (!g.gone) this.emit('giftGone', { x: g.x, y: g.y });
        return false;
      });
    }
    /* ── 미친 진저맨 ─────────────────────────────────────── */
    // 볼거리가 적은 초반부터 풍선 하늘까지, 벽에서 튀어나와 공 하나를 깨거나 들고 만족해서 나간다. 다른 기믹과는 부딪히지 않는다.
    updateGingers() {
      const c = this.course;
      const rd = this.rand.ginger;
      const lead = this.lead();
      // 앞 무리가 부엌을 지나는 동안에는 기다리는 시간이 두 배로 빨리 줄어 두 배 자주 나온다.
      const home = lead < c.Y.kitchen && lead > c.Y.stars - 6;
      if (home) this.nextGinger -= DT * (GINGER.kitchen - 1);
      if (this.gingerLeft > 0 && this.t >= this.nextGinger && this.gingers.length < GINGER.most + (home ? 1 : 0)) {
        if (lead < c.Y.pins && lead > c.Y.santa) {
          const i = this.pickPrey(lead);
          if (i >= 0) {
            const side = this.x[i] > 0 ? 1 : -1; // 가까운 벽에서 나온다
            this.gingerLeft--;
            this.nextGinger = this.t + this.gingerGap * rd.range(0.7, 1.3);
            this.gingers.push({ id: ++this.propN, x: side * (c.HW + 1.5), y: this.y[i] + rd.range(-1, 3), dir: -side, ball: i, got: -1, carry: rd.next() < 0.5, leave: false, until: this.t + GINGER.patience });
            this.first('gingerStart', { x: side * 8, y: this.y[i] });
          } else this.nextGinger = this.t + 0.5;
        }
      }
      this.gingers = this.gingers.filter((g) => {
        if (g.leave) {
          g.joy -= DT;
          if (g.joy > 0) return true;
          g.dir = g.x > 0 ? 1 : -1;
          g.x += g.dir * GINGER.away * DT;
          return Math.abs(g.x) < c.HW + 1.8;
        }
        if (this.t > g.until) return this.gingerLeave(g);
        // 노리던 공이 먼저 사라졌거나 멀리 떨어지면 다른 공을 찾는다.
        if (this.state[g.ball] !== RUN || Math.abs(this.y[g.ball] - g.y) > 14) {
          g.ball = this.pickPrey(g.y - 6);
          if (g.ball < 0) return this.gingerLeave(g);
        }
        const i = g.ball;
        const dx = this.x[i] - g.x, dy = this.y[i] - g.y, d = len(dx, dy);
        if (d > GINGER.reach + this.r) {
          const step = Math.min(d, GINGER.speed * DT);
          g.x += (dx / d) * step;
          g.y += (dy / d) * step;
          if (Math.abs(dx) > 0.4) g.dir = Math.sign(dx);
          return true;
        }
        if (!this.canSmash(i)) return this.gingerLeave(g);
        this.remove(i, OUT);
        this.smashed.add(i);
        g.got = i;
        this.emit('smash', { id: g.id, x: this.x[i], y: this.y[i], ball: i, carry: g.carry });
        return this.gingerLeave(g);
      });
    }
    gingerLeave(g) {
      g.leave = true;
      g.joy = g.got < 0 ? 0 : GINGER.joy;
      return true;
    }
    // 앞 무리가 있는 화면 안에서 아무 공이나 고른다. 누구 공인지는 보지 않는다.
    pickPrey(low) {
      const list = [];
      for (let i = 0; i < this.n; i++) if (this.state[i] === RUN && this.y[i] >= low && this.y[i] < low + 14 && !this.gingers.some((g) => g.ball === i)) list.push(i);
      if (!list.length) return -1;
      // 한곳에 몰려 공을 덮지 않게, 다른 진저맨과 떨어진 공부터 고른다.
      const apart = list.filter((k) => !this.gingers.some((g) => len(this.x[k] - g.x, this.y[k] - g.y) < GINGER.apart));
      const from = apart.length ? apart : list;
      const i = from[this.rand.ginger.int(from.length)];
      return this.canSmash(i) ? i : -1;
    }
    // 깨뜨려도 정원·상품·지정 등수를 채울 수 있는가
    canSmash(i) {
      const units = new Set();
      const count = new Map();
      let run = 0;
      for (let j = 0; j < this.n; j++) {
        if (j === i || (this.state[j] !== RUN && this.state[j] !== POCKET)) continue;
        units.add(this.unit(j));
        count.set(this.unit(j), (count.get(this.unit(j)) || 0) + 1);
        run++;
      }
      if (this.mode === 'last') return run >= this.quota + 3 && units.size >= Math.min(this.units, this.needUnits + 1);
      const left = this.seats.filter((p) => p.ball < 0);
      const most = Math.max(...left.map((p) => p.rank)) - this.rankCount;
      // 당첨된 사람의 남은 공은 등수를 채우지 않으므로 그만큼 넉넉히 남긴다.
      const spare = this.cfg.allowRepeat ? 0 : (left.length - 1) * Math.max(0, ...count.values());
      return units.size >= Math.min(this.units, left.length + 1) && run >= most + spare;
    }
    updateRunners() {
      const c = this.course;
      if (!this.once.santaStart) return;
      c.lanes.forEach((y, i) => {
        this.laneAt[i] -= DT;
        if (this.laneAt[i] > 0) return;
        // 공이 다가올 때 출발한다. 오래 비면 그냥 지나간다.
        if (this.laneAt[i] > -4 && !this.countNear(0, c.HW, y + 1, y + 13)) return;
        this.laneAt[i] = (this.rand.runner.range(3.4, 5) / (this.late ? 0.6 : 1.25)) * (this.few ? 1.6 : 1);
        const dir = this.laneDir * (i % 2 ? -1 : 1); // 한 줄은 한 방향으로만 다녀 서로 겹치지 않는다
        const x = -dir * (c.HW + c.sled.from);
        const body = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y));
        const col = this.world.createCollider(R.ColliderDesc.roundCuboid(c.sled.w - 0.3, c.sled.h, 0.3).setRestitution(0.85).setRestitutionCombineRule(R.CoefficientCombineRule.Max).setFriction(0.02).setCollisionGroups(group(G_OBST, ALL)), body);
        const v = this.rand.runner.range(4.4, 5.2) * (this.late ? 1 : 1.25);
        const id = ++this.propN;
        this.runners.push({ id, body, col, x, y, v: dir * v });
      });
      this.runners = this.runners.filter((g) => {
        // 벽 가까이에서는 충돌을 꺼서 공이 벽에 눌려 빠져나가지 않게 한다.
        g.col.setEnabled(Math.abs(g.x) < c.HW - c.sled.edge);
        if (g.x * g.v < 0 || Math.abs(g.x) < c.HW + c.sled.to) return true;
        this.world.removeRigidBody(g.body);
        return false;
      });
    }
    clearProps() {
      for (const g of this.gifts) {
        this.world.removeRigidBody(g.body);
        this.emit('giftGone', { x: g.x, y: g.y });
      }
      for (const g of this.runners) this.world.removeRigidBody(g.body);
      for (const b of this.balloons) this.emit('pop', { x: b.x, y: b.y, hue: b.hue, quiet: true });
      this.gifts = [];
      this.runners = [];
      this.balloons = [];
    }

    /* ── 커트라인과 결승선 ───────────────────────────────── */
    checkGate() {
      const line = this.course.Y.gate - this.r - 0.25;
      const cross = [];
      for (let i = 0; i < this.n; i++) if ((this.state[i] === RUN || this.state[i] === GHOST) && this.y[i] < line) cross.push(i);
      if (!cross.length) return;
      cross.sort((a, b) => this.y[a] - this.y[b] || a - b); // 같은 스텝이면 더 깊은 공 먼저
      for (const i of cross) {
        if (this.phase !== 'race') return;
        if (this.mode === 'last') {
          this.enterPocket(i);
        } else {
          this.arrive(i);
        }
      }
    }
    enterPocket(i) {
      this.state[i] = POCKET;
      this.pocket.push(i);
      this.emit('enter', { ball: i, count: this.pocket.length, quota: this.quota });
      const units = new Set(this.pocket.map(this.unit)).size;
      if (this.closeAt >= 0 || this.pocket.length < this.quota || units < this.needUnits) return;
      this.closeAt = this.t + GRACE;
      this.emit('full', { count: this.pocket.length });
    }
    closeGate() {
      this.lid.setEnabled(true);
      for (let i = 0; i < this.n; i++) if (this.state[i] === RUN) this.remove(i, OUT);
      for (const i of this.pocket) this.colliders[i].setRestitution(BOUNCE_FINAL);
      this.finalR = Math.min(FINAL_R, Math.max(this.r, 1.35 / Math.sqrt(this.pocket.length)));
      this.setPhase('pocket');
      this.emit('close', { balls: this.pocket.slice() });
    }
    arrive(i) {
      const ghost = this.state[i] === GHOST;
      this.remove(i, GOAL);
      this.order.push(i);
      if (!ghost) this.rankCount++;
      this.emit('arrive', { ball: i, rank: ghost ? 0 : this.rankCount });
      if (!ghost) {
        const prize = this.seats.find((p) => p.ball < 0 && p.rank === this.rankCount);
        if (prize) this.award(prize, i);
      }
      const left = this.seats.filter((p) => p.ball < 0);
      if (!left.length) return this.endRace();
      // 남은 공이 모두 유령이 되어 등수가 비면, 늦게 도착한 순서로 남은 상품을 채운다.
      if (!this.state.some((s) => s === RUN)) this.fillLeft();
    }
    award(prize, i) {
      prize.ball = i;
      this.winners.push({ ball: i, owner: this.owner[i], prize: prize.name, rank: prize.rank });
      this.emit('award', { ball: i, rank: prize.rank, prize: prize.name });
      if (this.cfg.allowRepeat) return;
      for (let j = 0; j < this.n; j++) if (this.state[j] === RUN && this.owner[j] === this.owner[i]) this.state[j] = GHOST;
    }
    fillLeft() {
      const won = new Set(this.winners.map((w) => this.unit(w.ball)));
      const late = this.order.slice().reverse().filter((b) => {
        const u = this.unit(b);
        if (won.has(u)) return false;
        won.add(u);
        return true;
      });
      for (const p of this.seats.filter((q) => q.ball < 0).sort((a, b) => b.rank - a.rank)) if (late.length) this.award(p, late.shift());
      this.endRace();
    }
    // 시간 상한: 아래에 있는 공부터 도착한 것으로 친다.
    forceFinish() {
      this.stats.hardCap = true;
      this.emit('blizzard');
      if (this.closeAt >= 0) return this.closeGate();
      const rest = [];
      for (let i = 0; i < this.n; i++) if (this.state[i] === RUN || this.state[i] === GHOST) rest.push(i);
      rest.sort((a, b) => this.y[a] - this.y[b] || a - b);
      for (const i of rest) {
        if (this.phase !== 'race') return;
        if (this.mode === 'last') {
          this.place(i, this.rand.rescue.range(-2, 2), this.course.Y.pocket + 1.2);
          this.enterPocket(i);
          if (this.closeAt >= 0) return this.closeGate();
        } else this.arrive(i);
      }
    }
    endRace() {
      for (let i = 0; i < this.n; i++) if (this.state[i] === RUN || this.state[i] === GHOST) this.remove(i, OUT);
      this.emit('raceOver');
      if (this.plinkoMode) this.startPlinko(this.winners.map((w) => w.ball));
      else this.finish();
    }
    finish() {
      // 플링코는 방장이 적은 상품 순서로 보여 준다.
      if (this.plinkoMode) this.prizes.forEach((p, i) => (this.winners.find((w) => w.prize === p.name && !w.at).at = i + 1));
      this.winners.sort((a, b) => (this.plinkoMode ? a.at - b.at : a.rank - b.rank));
      this.setPhase('done');
      this.emit('win', { winners: this.winners.slice() });
    }

    /* ── 정체 구제 ───────────────────────────────────────── */
    // 끝까지 남은 공이 되튕기며 오래 헤매지 않게, 앞 무리가 지나간 뒤에는 별과 핀의 탄성을 낮춘다.
    calmDown() {
      if (!this.lively.length || this.t < CALM.star) return;
      this.lively = this.lively.filter((o) => {
        if (this.t < o.at) return true;
        o.col.setRestitution(o.rest);
        return false;
      });
    }
    rescue() {
      const c = this.course;
      const rd = this.rand.rescue;
      if (this.t < MIX_TIME + 3) {
        this.best.set(this.y);
        return;
      }
      for (let i = 0; i < this.n; i++) {
        if (this.state[i] !== RUN && this.state[i] !== GHOST) continue;
        if (this.pass[i] > 0) {
          this.pass[i] -= DT;
          if (this.pass[i] <= 0) this.colliders[i].setCollisionGroups(BALL_GROUPS);
        }
        // 풍선에 튕겨 올라간 공은 거기서부터 다시 센다.
        // 경사로를 따라 옆으로 흐르는 것도 진행으로 본다.
        if (this.y[i] < this.best[i] - 0.5 || this.y[i] > this.best[i] + 5 || Math.abs(this.x[i] - this.anchorX[i]) > 2.5) {
          this.best[i] = this.y[i];
          this.anchorX[i] = this.x[i];
          this.stuck[i] = 0;
          continue;
        }
        const before = this.stuck[i];
        const s = (this.stuck[i] = before + DT);
        const passed = (at) => before < at && s >= at;
        // 굴뚝 앞 줄서기는 정상이다. 거기서는 기다리는 시간을 늘려 준다.
        const k = this.y[i] < c.Y.funnel ? 2 : 1;
        const dir = this.x[i] > 0 ? -1 : 1;
        if (passed(2.5 * k)) {
          this.push(i, rd.range(-2.5, 2.5), rd.range(1, 2.5));
          this.stats.nudge++;
          this.emit('nudge', { ball: i });
        } else if (passed(4.5 * k)) {
          this.push(i, dir * rd.range(3, 5), 4.5);
          this.stats.hammer++;
          this.emit('hammer', { ball: i });
        } else if (passed(7.5 * k)) {
          this.pass[i] = 0.5;
          this.colliders[i].setCollisionGroups(PASS_GROUPS);
          this.push(i, 0, -5);
          this.stats.ghost++;
          this.emit('melt', { ball: i });
        } else if (passed(10.5 * k)) {
          const next = c.zones.map((z) => z.y).find((y) => y < this.y[i] - 1);
          const y = next === undefined || next < c.Y.funnel ? c.Y.funnel + 1 : next - 0.8;
          this.place(i, rd.range(-8, 8), y);
          this.best[i] = y;
          this.stuck[i] = 0;
          this.stats.carry++;
          this.emit('carry', { ball: i });
        }
      }
    }

    /* ── 결선 ────────────────────────────────────────────── */
    updateFinal() {
      const c = this.course;
      const f = this.final;
      if (this.phase === 'pocket') {
        // 결선 진출 공을 키워 멀리서도 보이게 한다.
        const k = clamp((this.phaseT - 0.6) / 1, 0, 1);
        const r = this.r + (this.finalR - this.r) * k;
        for (const i of this.pocket) this.colliders[i].setRadius(r);
        this.ballR = r;
        if (this.phaseT >= 3.2) {
          this.pocketFloor.setEnabled(false);
          this.setPhase('final');
          this.emit('drop');
          // 남은 사람이 플링코 도전 자리보다 많지 않으면 떨어뜨릴 필요가 없다.
          const units = new Set(this.pocket.map(this.unit));
          if (this.plinkoMode && units.size <= this.seats.length) {
            for (const u of units) this.crown(this.pocket.find((b) => this.unit(b) === u), 1);
            this.endFinal();
          }
        }
        return;
      }
      if (this.phaseT > 3 && this.pocketWalls.length) {
        this.pocketWalls.forEach((col) => col.setEnabled(false));
        this.lid.setEnabled(false);
        this.pocketWalls = [];
      }
      const alive = this.pocket.filter((i) => this.state[i] === POCKET);
      if (f.t0 < 0) {
        const reach = this.finalType === 'ship' ? c.ship.y - c.ship.depth + 1.8 : c.wheel.y - 3;
        if (alive.some((i) => this.y[i] < reach) || this.phaseT > 4) {
          f.t0 = this.t;
          this.setStage(0);
        }
      } else {
        const e = this.t - f.t0;
        const len = this.finalType === 'ship' ? 5.5 : 8; // 배는 단계가 길면 아무도 안 떨어지는 시간이 생긴다
        const stage = e < INTRO ? 0 : e < INTRO + len ? 1 : e < INTRO + len * 2 ? 2 : e < INTRO + len * 3 ? 3 : 4;
        if (stage !== f.stage) this.setStage(stage);
      }
      if (this.finalType === 'ship') this.moveShip();
      else this.moveWheel();

      // 물에 빠진 공. 소개 시간에는 구조 튜브가 다시 올려 준다.
      const wet = alive.filter((i) => this.y[i] < c.Y.water);
      wet.sort((a, b) => this.y[a] - this.y[b] || a - b);
      for (const i of wet) {
        if (this.phase !== 'final') return;
        if (f.stage < 1) {
          this.place(i, this.rand.final.range(-1.5, 1.5), c.Y.pivot - 1.5);
          this.emit('lifebuoy', { ball: i });
          continue;
        }
        this.drown(i);
      }
    }
    drown(i) {
      this.remove(i, OUT);
      this.fallen.push(i);
      const rest = this.pocket.filter((b) => this.state[b] === POCKET);
      const units = new Set(rest.map(this.unit));
      const gone = !units.has(this.unit(i)); // 이 사람의 마지막 공이었는가
      this.emit('splash', { ball: i, x: this.x[i], left: units.size, gone });
      if (this.plinkoMode) {
        if (gone && units.size === this.seats.length) {
          for (const u of units) this.crown(rest.find((b) => this.unit(b) === u), 1);
          this.endFinal();
        }
        return;
      }
      if (gone) this.crown(i, units.size + 1);
      if (units.size === 1) {
        this.crown(rest[0], 1);
        this.endFinal();
      }
    }
    crown(i, rank) {
      const prize = this.seats.find((p) => (this.plinkoMode ? p.ball < 0 : p.rank === rank));
      if (!prize) return;
      prize.ball = i;
      this.winners.push({ ball: i, owner: this.owner[i], prize: prize.name, rank: this.plinkoMode ? 0 : rank });
    }
    endFinal() {
      this.champions = this.pocket.filter((b) => this.state[b] === POCKET);
      if (this.plinkoMode) this.startPlinko(this.winners.map((w) => w.ball));
      else this.finish();
    }
    setStage(stage) {
      const f = this.final;
      f.stage = stage;
      this.emit('stage', { stage });
      if (this.finalType === 'ship') {
        this.setRail(Math.min(stage, 3));
        return;
      }
      const segs = this.course.wheel.segs;
      const wide = this.ballR > 0.33 ? 2 : 1; // 구멍 폭을 공보다 넉넉하게
      if (stage === 0) return;
      if (stage <= 3) {
        const count = stage + 1;
        const start = this.rand.final.int(segs);
        f.holes = f.holes.map(() => false);
        for (let k = 0; k < count; k++) for (let j = 0; j < wide; j++) f.holes[(start + Math.floor((k * segs) / count) + j) % segs] = true;
        this.paddles.forEach((p, i) => p.setEnabled(stage === 3 || (stage === 2 && i % 2 === 0)));
      }
      f.breakAt = this.t;
      this.applyHoles();
    }
    moveShip() {
      const f = this.final;
      const target = [0.12, 1.05, 1.3, 1.45, 1.45][Math.max(0, f.stage)];
      const period = [4.4, 3.3, 3, 2.8, 2.8][Math.max(0, f.stage)];
      f.amp += (target - f.amp) * (f.stage > 0 ? 0.02 : 0.05);
      f.phase += DT / period;
      if (f.stage === 4) {
        f.spinV = Math.min(1.7, f.spinV + DT * 0.8);
        f.spin += f.spinV * DT;
      }
      f.angle = f.amp * sin(f.phase * TAU) * (f.stage === 4 ? Math.max(0, 1 - f.spinV) : 1) + f.spin;
      this.device.setNextKinematicRotation(f.angle);
    }
    moveWheel() {
      const f = this.final;
      const e = this.t - f.t0;
      let v = 0;
      if (f.stage === 1) v = 1.5;
      else if (f.stage === 2) v = Math.floor(e / 4) % 2 ? 1.9 : -1.9;
      else if (f.stage === 3) v = 2.4;
      else if (f.stage === 4) {
        v = 1.6;
        if (this.t >= f.breakAt) {
          // 바닥 쪽 조각부터 떨어져 나가 반드시 끝난다.
          f.breakAt = this.t + 0.45;
          const segs = this.course.wheel.segs;
          const down = ((((-PI / 2 - f.angle) / TAU) % 1) + 1) % 1;
          const at = Math.floor(down * segs);
          for (let j = -1; j <= 1; j++) f.holes[(at + j + segs) % segs] = true;
          this.applyHoles();
          this.emit('break');
        }
      }
      f.spinV += (v - f.spinV) * 0.04;
      f.angle += f.spinV * DT;
      this.device.setNextKinematicRotation(f.angle);
    }

    /* ── 플링코 ──────────────────────────────────────────── */
    startPlinko(queue) {
      const p = this.plinko;
      p.queue = queue.slice();
      p.contest = queue.length; // 아직 결과가 안 나온 도전자 수
      p.left = this.prizes.map((q) => q.name);
      this.rand.plinko.shuffle(p.left);
      p.next = this.t + 2.6;
      p.shiftAt = this.t + LABEL_TIME;
      this.ballR = FINAL_R;
      for (const i of this.pocket) if (this.state[i] === POCKET && !queue.includes(i)) this.remove(i, OUT);
      // 도전자 전원을 꼭대기에 섞어 늘어놓고, 때가 되면 한꺼번에 뿌린다.
      const k = this.course.plinko;
      const row = this.rand.plinko.shuffle(queue.slice());
      const per = Math.min(row.length, 12);
      row.forEach((i, n) => {
        this.colliders[i].setRadius(FINAL_R);
        this.colliders[i].setRestitution(BOUNCE);
        this.colliders[i].setCollisionGroups(BALL_GROUPS);
        this.balls[i].setEnabled(false);
        this.state[i] = POCKET;
        this.place(i, ((n % per) - (Math.min(per, row.length - n + (n % per)) - 1) / 2) * 1.25, k.top + 1.6 + Math.floor(n / per) * 1.1);
      });
      this.label();
      this.setPhase('plinko');
    }
    // 남은 상품을 칸에 돌려 채운다. 빈 칸(꽝)은 없다.
    label() {
      const p = this.plinko;
      p.labels = [];
      // 도전자가 남은 상품보다 많을 때만 꽝 칸이 섞인다. 수가 같아지면 꽝이 사라져 상품이 반드시 모두 나간다.
      const miss = p.contest > p.left.length;
      let n = p.shift;
      let open = p.shift; // 막힌 칸은 건너뛰고 열린 칸끼리만 돈다
      for (let k = 0; k < this.course.plinko.slots; k++) {
        if (!p.left.length || p.closed.includes(k)) p.labels.push('');
        else if (miss && open++ % 3 === 2) p.labels.push(MISS);
        else p.labels.push(p.left[n++ % p.left.length]);
      }
    }
    updatePlinko() {
      const p = this.plinko;
      const k = this.course.plinko;
      if (this.t >= p.shiftAt) {
        // 공이 내려올수록 상품이 빨리 바뀐다.
        const deep = p.live.reduce((d, i) => Math.max(d, k.top - this.y[i]), 0);
        p.shiftAt += deep > 13 ? 0.5 : deep > 7 ? 0.8 : LABEL_TIME;
        p.shift++;
        this.label();
        this.emit('shift');
      }
      if (p.queue.length && this.t >= p.next) {
        p.live = p.queue;
        p.dropAt = this.t;
        p.queue = [];
        for (const i of p.live) {
          this.balls[i].setEnabled(true);
          this.push(i, this.rand.plinko.range(-5, 5), this.rand.plinko.range(-3, 3));
          this.stuck[i] = 0;
          this.best[i] = this.y[i];
        }
        this.emit('plinkoDrop', { balls: p.live.slice() });
      }
      p.live = p.live.filter((i) => {
        if (!p.left.length) return false;
        const at = clamp(Math.floor((this.x[i] + k.hw) / k.slotW), 0, k.slots - 1);
        if (p.closed.includes(at) && this.y[i] < k.lock + 0.6 && this.vy[i] < 5) {
          // 막힌 칸의 문은 공을 다시 위로 튕겨 올린다.
          if (this.y[i] < k.lock + 0.4) this.place(i, this.x[i], k.lock + 0.5);
          // 오래 끌면 가장 가까운 열린 칸 쪽으로 튕긴다. 칸의 상품은 계속 돌므로 유불리는 없다.
          let vx = this.rand.plinko.range(-5, 5);
          if (this.t - p.dropAt > 7) {
            let near = -1;
            for (let j = 0; j < k.slots; j++) if (!p.closed.includes(j) && (near < 0 || Math.abs(j - at) < Math.abs(near - at))) near = j;
            vx = (near < at ? -1 : 1) * (1.5 + Math.abs(vx));
          }
          this.push(i, vx, this.rand.plinko.range(11, 14));
          this.stuck[i] = 0;
          this.best[i] = this.y[i] + 8;
          this.emit('door', { ball: i, slot: at });
          return true;
        }
        if (this.y[i] < k.lock - 0.3) {
          const slot = clamp(Math.floor((this.x[i] + k.hw) / k.slotW), 0, k.slots - 1);
          const name = p.labels[slot];
          p.contest--;
          if (name === MISS) {
            this.label();
            this.winners = this.winners.filter((q) => q.ball !== i);
            this.emit('miss', { ball: i, slot });
            this.remove(i, OUT);
            return false;
          }
          p.left.splice(p.left.indexOf(name), 1);
          // 당첨된 칸은 내용을 확정하고 막는다. 상품이 5개까지라 마지막 상품이 나갈 때까지 7칸 중 3칸은 열려 있다.
          p.closed.push(slot);
          this.doors[slot].setEnabled(true);
          this.place(i, this.x[i], k.lock - 0.8);
          this.label();
          const w = this.winners.find((q) => q.ball === i);
          w.prize = name;
          p.landed.push({ ball: i, slot, prize: name });
          this.emit('prize', { ball: i, slot, prize: name });
          return false;
        }
        if (this.y[i] < this.best[i] - 0.4) {
          this.best[i] = this.y[i];
          this.stuck[i] = 0;
        } else if ((this.stuck[i] += DT) > 2) {
          this.stuck[i] = 0;
          this.push(i, this.rand.plinko.sign() * 3, 3);
          this.stats.nudge++;
        }
        return true;
      });
      // 상품이 다 나가면 아직 못 떨어진 도전자는 탈락이다.
      if (!p.left.length && !p.end) {
        const rest = this.winners.filter((w) => !w.prize).map((w) => w.ball);
        for (const i of rest) this.remove(i, OUT);
        this.winners = this.winners.filter((w) => w.prize);
        p.queue = [];
        p.live = [];
        if (rest.length) this.emit('soldOut', { balls: rest });
      }
      if (!p.queue.length && !p.live.length) {
        p.end = p.end || this.t + 1.6;
        if (this.t >= p.end) this.finish();
      }
    }

    /* ── 조회 ────────────────────────────────────────────── */
    // 결승에 가까운 공부터. 화면 표시와 카메라에만 쓴다.
    leaders(count) {
      const list = [];
      for (let i = 0; i < this.n; i++) if (this.state[i] === RUN) list.push(i);
      list.sort((a, b) => this.y[a] - this.y[b] || a - b);
      return count ? list.slice(0, count) : list;
    }
    // 재현 확인용 상태 해시
    hash() {
      let h = 2166136261;
      const add = (v) => { h = Math.imul(h ^ (Math.round(v * 1e4) | 0), 16777619) >>> 0; };
      for (let i = 0; i < this.n; i++) {
        add(this.x[i]);
        add(this.y[i]);
        add(this.state[i]);
      }
      return h;
    }
    dispose() {
      this.queue.free();
      this.world.free();
    }
  }

  return { init, Race, DT, TEMPO, INTRO, HARD_CAP, MIX_TIME, RUN, POCKET, OUT, GOAL, GHOST, FINAL_R };
});
