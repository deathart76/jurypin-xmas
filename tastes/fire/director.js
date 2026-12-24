// 카메라 연출. 이벤트마다 샷을 고르고, 우선순위가 높은 샷이 낮은 샷을 끊는다.
// 슬로모션은 "실제 1초에 시뮬레이션을 몇 초 진행할지" 만 바꾸므로 결과는 달라지지 않는다.
(function () {
  'use strict';
  const XP = (window.XP = window.XP || {});
  const SLOW_BUDGET = 3; // 한 판에서 슬로모션에 쓸 수 있는 실제 시간(초)
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

  class Director {
    constructor(race, view) {
      this.race = race;
      this.view = view;
      this.c = race.course;
      this.shot = null;
      this.slow = null;
      this.spent = 0;
      this.shake = 0;
      this.leadY = null;
      this.held = -1; // 지난 프레임에 화면에 담고 있던 선두
      this.focus = [];
      this.real = 0;
      this.gateUntil = -1; // 이때까지 결선 문 앞을 비춘다
      const s = this.base();
      this.pos = { x: s.x, y: s.y + 6, d: view.distance(s.w, s.h) * 1.5 };
    }
    // 샷: {prio, dur, x, y, w, h} 또는 frame() 함수. slow = [배율, 길이]
    cut(shot, slow) {
      if (!this.shot || shot.prio >= this.shot.prio) this.shot = Object.assign({ until: this.real + shot.dur }, shot);
      if (slow && this.spent < SLOW_BUDGET) this.slow = { k: slow[0], until: this.real + slow[1] };
    }
    event(e) {
      const c = this.c;
      const r = this.race;
      switch (e.type) {
        case 'open':
          this.cut({ prio: 50, dur: 1.5, x: 0, y: -8, w: 24, h: 15 });
          break;
        case 'pop':
          if (!e.quiet && !this.popped) {
            this.popped = true;
            this.cut({ prio: 50, dur: 1.1, x: e.x * 0.3, y: e.y, w: 22, h: 18 }, [0.45, 0.4]);
          }
          break;
        case 'bomb':
          this.shake = Math.max(this.shake, 0.4);
          if (!this.bombed) {
            this.bombed = true;
            this.cut({ prio: 50, dur: 1.3, x: e.x * 0.5, y: e.y + 4, w: 20, h: 17 }, [0.45, 0.4]);
          }
          break;
        case 'smash':
          this.shake = Math.max(this.shake, e.carry ? 0.1 : 0.25);
          break;
        case 'santaStart':
          this.cut({ prio: 60, dur: 2.2, x: 0, y: c.santas[0].y - 1.5, w: 25, h: 14 });
          break;
        case 'enter':
          if (e.count >= e.quota - 1) this.cut({ prio: 70, dur: 1.6, x: 0, y: c.Y.gate + 4.5, w: 18, h: 18 }); // 깔때기 위에서 굴러오는 공까지 담는다
          break;
        case 'full': // 문이 닫힐 때까지 누가 더 뛰어드는지 보여 준다
          this.cut({ prio: 75, dur: 2.2, x: 0, y: c.Y.gate + 5, w: 20, h: 19 });
          break;
        case 'close':
          this.shake = 0.5;
          this.cut({ prio: 80, dur: 2.1, frame: (t) => (t < 0.7 ? { x: 0, y: c.Y.gate + 0.5, w: 9, h: 8 } : t < 1.5 ? { x: 0, y: c.Y.gate + 12, w: 25, h: 37 } : { x: 0, y: c.Y.gate - 1.6, w: 11, h: 8 }) }, [0.6, 0.3]);
          break;
        case 'drop':
          this.shot = null;
          break;
        case 'stage':
          if (e.stage > 0) this.shake = 0.35;
          break;
        case 'splash':
          this.shake = 0.3;
          this.cut({ prio: 90, dur: 0.9, x: e.x * 0.5, y: c.Y.water + 8, w: 20, h: 23 }, e.left <= 2 ? [0.4, 0.6] : undefined);
          break;
        case 'award':
          this.shake = 0.3;
          this.cut({ prio: 90, dur: 1.4, x: 0, y: c.Y.gate + 1, w: 11, h: 9 }, [0.45, 0.5]);
          break;
        case 'miss':
        case 'prize': {
          const k = c.plinko;
          this.shake = e.type === 'miss' ? 0.1 : 0.4;
          if (this.race.plinko.live.length > 2 && this.race.plinko.left.length) break; // 아직 떨어지는 공이 많으면 전체를 계속 본다
          this.cut({ prio: 90, dur: e.type === 'miss' ? 0.9 : 1.5, x: (-k.hw + (e.slot + 0.5) * k.slotW) * 0.7, y: k.lock - 0.6, w: 12, h: 11.5 }, e.type === 'miss' ? undefined : [0.35, 0.6]);
          break;
        }
        case 'phase':
          if (e.name === 'plinko') {
            this.shot = null;
            const s = this.base();
            this.pos = { x: s.x, y: s.y + 5, d: this.view.distance(s.w, s.h) * 1.15 };
          }
          break;
        case 'win': {
          this.shake = 0.6;
          const h = this.view.hero;
          this.cut({ prio: 100, dur: 1e9, frame: () => ({ x: h.x, y: h.y - 1.4, w: 11, h: 13 }) }, [0.25, 0.9]);
          this.spent = 0;
          this.slow = { k: 0.25, until: this.real + 0.9 };
          break;
        }
        default:
      }
      if (e.type === 'hit' && e.kind === 'bump') this.shake = Math.max(this.shake, 0.05);
      return r;
    }
    // 지금 주목할 공: 최후 생존은 결선권, 1등은 선두, 지정 등수는 그 등수 언저리
    pickFocus() {
      const r = this.race;
      if (r.phase === 'pocket' || r.phase === 'final') return r.pocket.filter((i) => r.state[i] === XP.sim.POCKET);
      if (r.phase === 'plinko') return r.plinko.live;
      if (r.phase !== 'race') return [];
      const list = r.leaders();
      if (r.mode === 'last') return [...r.pocket, ...list.slice(0, Math.max(1, r.quota - r.pocket.length))];
      const next = r.seats.filter((p) => p.ball < 0).map((p) => p.rank - r.rankCount - 1);
      return next.filter((k) => list[k] !== undefined).slice(0, 10).map((k) => list[k]);
    }
    base() {
      const r = this.race;
      const c = this.c;
      if (r.phase === 'mix') return { x: 0, y: -2.6 + Math.max(0, 2 - r.t) * 1.5, w: 23, h: 17 };
      if (r.phase === 'race') {
        const list = this.focus.filter((i) => r.state[i] === XP.sim.RUN);
        // 주목하는 공이 깔때기에 닿으면 문까지 한 화면에 담고, 들어간 뒤에도 잠깐 머문다.
        // 뒤따르는 공과의 평균만 보면 첫 공이 화면 밖에서 들어가 버린다.
        if (list.some((i) => r.y[i] < c.Y.funnel - 1)) this.gateUntil = this.real + 0.5;
        const atGate = this.real < this.gateUntil;
        const y = atGate ? c.Y.gate + 11.8 : list.length ? mean(list.map((i) => r.y[i])) : this.leadY || c.Y.pins;
        if (this.leadY === null) this.leadY = -6;
        this.leadY += (y - this.leadY) * (atGate ? 0.12 : 0.05);
        // 문을 비추는 동안에도 바로 위 산타와 썰매가 함께 보이게 넓게 잡는다.
        if (atGate) return { x: 0, y: this.leadY - 2, w: 25, h: 28 };
        // 앞으로 지나갈 장애물이 보이도록 선두보다 조금 아래를 본다.
        const near = this.leadY < c.Y.funnel + 4;
        return { x: 0, y: Math.max(this.leadY - 2, c.Y.gate + (near ? 5 : 9)), w: 25, h: near ? 18 : 22 };
      }
      if (r.phase === 'pocket') return { x: 0, y: c.Y.gate - 1.6, w: 11, h: 8 };
      if (r.phase === 'final') {
        const alive = this.focus;
        const device = { x: 0, y: c.Y.pivot - 4, w: 21, h: 21 };
        // 공이 장치에 내려앉을 때까지는 떨어지는 공도 함께 보여 준다.
        const top = Math.max(-1e9, ...alive.map((i) => r.y[i])) + 2;
        const low = c.Y.pivot - 8;
        if (r.final.stage < 1 && top > device.y + 10) return { x: 0, y: (top + low) / 2, w: 19, h: top - low + 2 };
        if (alive.length === 2) {
          const [a, b] = alive;
          const dx = Math.abs(r.x[a] - r.x[b]), dy = Math.abs(r.y[a] - r.y[b]);
          return { x: (r.x[a] + r.x[b]) / 2, y: (r.y[a] + r.y[b]) / 2, w: Math.min(19, dx + 10), h: Math.min(20, dy + 10) };
        }
        return device;
      }
      if (r.phase === 'plinko') {
        const k = c.plinko;
        const foot = k.bottom - 3.4; // 아래쪽 상품 카드가 칸을 가리지 않을 여백
        const whole = { x: 0, y: (k.top + 10 + foot) / 2, w: 19, h: k.top + 10 - foot };
        const live = r.plinko.live;
        if (!live.length) return r.phaseT < 3.5 && r.phaseT > 1.2 ? { x: 0, y: k.top + 0.5, w: 18, h: 17 } : whole;
        if (live.length > 1) {
          // 함께 떨어지는 공을 모두 담고, 앞선 공이 칸에 가까워지면 칸까지 담는다.
          const top = Math.max(...live.map((i) => r.y[i])) + 1.5;
          const low = Math.min(...live.map((i) => r.y[i]));
          const bottom = low < k.lock + 8 ? foot : low - 4;
          return { x: 0, y: (top + bottom) / 2, w: 17.5, h: Math.max(15, top - bottom) };
        }
        // 마지막 한 공은 공을 가까이서 따라가고, 칸이 가까워지면 칸을 함께 담는다.
        const i = r.plinko.live[0];
        const near = r.y[i] < k.lock + 8;
        return { x: r.x[i] * (near ? 0.35 : 0.5), y: near ? k.lock + 0.4 : r.y[i] - 2.5, w: near ? 16.5 : 15, h: near ? 14.5 : 14 };
      }
      const h = this.view.hero || { x: 0, y: c.Y.gate };
      return { x: h.x, y: h.y, w: 12, h: 12 };
    }
    timeScale() {
      if (!this.slow) return 1;
      if (this.real >= this.slow.until || this.spent > SLOW_BUDGET) {
        this.slow = null;
        return 1;
      }
      return this.slow.k;
    }
    // 앞서가는 공이 화면 밖에서 달리다 불쑥 나타나지 않게, 샷을 늘려 그 공까지 담는다.
    keep(s) {
      const i = this.lowest();
      if (i < 0) return s;
      const r = this.race;
      const y = r.y[i];
      const ahead = y + Math.min(0, r.vy[i]) * 0.25 - 3; // 곧 가 있을 자리까지 미리 담는다
      let bottom = s.y - s.h / 2, top = s.y + s.h / 2;
      // 특별 샷이 앞쪽 장치를 비추는 동안 뒤따라오는 선두도 담는다.
      if (this.shot && y + 2 > top) top = Math.min(y + 2, bottom + 27);
      if (ahead < bottom) {
        bottom = ahead;
        top = Math.min(top, bottom + Math.max(s.h, 27)); // 너무 멀어지면 위쪽을 버리고 선두를 따라간다
      }
      const side = Math.max(0, s.w / 2 - 1.5);
      return Object.assign({}, s, { x: Math.max(r.x[i] - side, Math.min(r.x[i] + side, s.x)), y: (top + bottom) / 2, h: top - bottom });
    }
    // 공이 통통 튈 때마다 화면이 위아래로 출렁이지 않게, 조금 올라가는 움직임은 따라가지 않는다.
    // 화면은 아래로는 바로 따라 내려가고, 위로는 많이 벗어났을 때만 돌아간다.
    calm(s) {
      const r = this.race;
      if (r.phase !== 'race' || this.shot) {
        this.rising = false;
        return s;
      }
      const up = s.y - this.pos.y;
      if (up > 5) this.rising = true;
      else if (up < 0.5) this.rising = false;
      if (up <= 0 || this.rising) return s;
      return Object.assign({}, s, { y: this.pos.y });
    }
    // 주목하는 공 가운데 가장 앞선 공 번호. 없으면 -1
    lowest() {
      const r = this.race;
      if (r.phase !== 'race') return -1;
      let low = -1;
      for (const i of this.focus) if (r.state[i] === XP.sim.RUN && (low < 0 || r.y[i] < r.y[low])) low = i;
      return low;
    }
    update(dt) {
      this.real += dt;
      if (this.slow) this.spent += dt;
      this.focus = this.pickFocus();
      if (this.shot && this.real >= this.shot.until) this.shot = null;
      let s = this.base();
      if (this.shot) s = this.shot.frame ? this.shot.frame(this.shot.dur > 1e6 ? 0 : this.real - this.shot.until + this.shot.dur) : this.shot;
      s = this.calm(this.keep(s));
      const p = this.pos;
      const k = 1 - Math.exp(-dt * (this.shot ? 6 : 4));
      p.x += (s.x - p.x) * k;
      p.y += (s.y - p.y) * k;
      p.d += (this.view.distance(s.w, s.h) - p.d) * k;
      // 부드럽게 옮기는 사이에도 보이던 공을 놓치지 않게, 화면 끝에 걸리면 바로 붙는다.
      const half = p.d * this.view.half;
      const low = this.lowest();
      if (low >= 0) {
        const y = this.race.y[low];
        p.y = Math.min(p.y, y + half - 1.2);
        if (low === this.held) p.y = Math.max(p.y, y - half + 1.2);
        this.held = y < p.y + half - 1.2 + 1e-6 ? low : -1; // 위쪽에 있는 다음 선두에게는 천천히 올라간다
      }
      if (this.race.phase === 'pocket') p.y = Math.min(p.y, this.c.Y.pocket + half - 0.6);
      this.shake = Math.max(0, this.shake - dt * 1.2);
      const a = this.shake * this.shake * 1.6;
      return { x: p.x, y: p.y, d: p.d, sx: (Math.random() - 0.5) * a, sy: (Math.random() - 0.5) * a };
    }
  }
  XP.Director = Director;
})();
