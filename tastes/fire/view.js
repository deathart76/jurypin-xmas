// three.js 화면. 시뮬레이션 상태를 읽어 그리기만 한다(결과에 영향을 주지 않는다).
(function () {
  'use strict';
  const XP = (window.XP = window.XP || {});
  const T = window.THREE;
  const { PI } = Math;
  const TAU = PI * 2;
  const lerp = (a, b, k) => a + (b - a) * k;
  const rand = (a, b) => a + Math.random() * (b - a); // 연출 전용
  const PEG = [0xff5a6e, 0xffd24a, 0x5fe39b, 0x7cc8ff, 0xff9ad5]; // 플링코 전구
  const GIFT = [['#d62839', '#ffd766'], ['#1b7f4b', '#ffd766'], ['#2f62c9', '#ffffff'], ['#8a3fb0', '#ffd766'], ['#d9760b', '#ffffff'], ['#0f8d99', '#ffd766'], ['#c22f7d', '#ffffff'], ['#5c6b1e', '#ffd766'], ['#7a4a22', '#ffffff'], ['#3b3f8f', '#ffd766']]; // 상품별 상자 색
  const COLOR = { night: 0x14213d, snow: 0xf8f9fa, red: 0xd62839, green: 0x1b7f4b, mint: 0x8fd9c4, gold: 0xf4c430, pink: 0xff8fab, ginger: 0xb5651d, ice: 0x5ec8e5 };
  const BALLOON_Z = 3.4;
  const GINGER_Z = 2.4;
  const GINGER_SIZE = 1;
  const BALLOON = [0xe8354c, 0x2bb673, 0xf7c62f];
  const PARTICLES = 1600;

  /* ── 텍스처 ─────────────────────────────────────────── */
  const textures = {};
  async function loadTextures(maxAniso) {
    await Promise.all(Object.entries(XP.assets.images).map(async ([name, text]) => {
      const img = new Image();
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      c.getContext('2d').drawImage(img, 0, 0);
      const t = new T.CanvasTexture(c);
      t.colorSpace = T.SRGBColorSpace;
      t.wrapS = t.wrapT = T.RepeatWrapping;
      t.anisotropy = maxAniso;
      textures[name] = t;
    }));
  }
  const repeat = (name, x, y) => {
    const t = textures[name].clone();
    t.repeat.set(x, y);
    t.needsUpdate = true;
    return t;
  };

  class View {
    constructor(canvas) {
      this.canvas = canvas;
      const gl = (this.gl = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }));
      gl.outputColorSpace = T.SRGBColorSpace;
      gl.toneMapping = T.ACESFilmicToneMapping;
      gl.toneMappingExposure = 1.12;
      gl.shadowMap.enabled = true;
      gl.shadowMap.type = T.PCFSoftShadowMap;
      this.scene = new T.Scene();
      this.camera = new T.PerspectiveCamera(30, 1, 1, 400);
      this.world = new T.Group();
      this.scene.add(this.world);
      this.scene.add(new T.HemisphereLight(0xdfe8ff, 0x6b5b8a, 1.25));
      const sun = (this.sun = new T.DirectionalLight(0xfff0d8, 2.3));
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      const sc = sun.shadow.camera;
      sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 5; sc.far = 70;
      sun.shadow.bias = -0.0008;
      sun.shadow.normalBias = 0.03;
      this.scene.add(sun, sun.target);
      this.spot = new T.PointLight(0xffd98a, 0, 26, 1.4);
      this.scene.add(this.spot);
      this.makeEnv();
      this.tmp = { m: new T.Matrix4(), q: new T.Quaternion(), v: new T.Vector3(), s: new T.Vector3(), c: new T.Color(), e: new T.Euler() };
      this.time = 0;
      this.pad = { l: 0, r: 0 };
      this.free = 1;
      this.makeParticles();
      this.makeSnow();
    }
    async load() {
      await loadTextures(Math.min(8, this.gl.capabilities.getMaxAnisotropy()));
      this.makeMaterials();
    }
    // 유광 구슬에 비칠 작은 방: 따뜻한 전구와 창문
    makeEnv() {
      const s = new T.Scene();
      s.background = new T.Color(0x31406e);
      const box = (x, y, z, w, h, d, c, k) => {
        const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k) }));
        m.position.set(x, y, z);
        s.add(m);
      };
      box(0, 9, 0, 8, 0.2, 8, 0xffffff, 6);
      box(-9, 2, 4, 0.2, 7, 4, 0xffd9a0, 4);
      box(9, 1, 5, 0.2, 5, 5, 0xa8d4ff, 3);
      box(0, 2, 11, 6, 3, 0.2, 0xffffff, 2.2);
      const gen = new T.PMREMGenerator(this.gl);
      this.scene.environment = gen.fromScene(s, 0.03).texture;
      gen.dispose();
    }
    makeMaterials() {
      const std = (o) => new T.MeshStandardMaterial(Object.assign({ roughness: 0.6, metalness: 0, envMapIntensity: 0.6 }, o));
      this.mat = {
        snow: std({ color: 0xffffff, roughness: 0.85 }),
        candy: std({ map: textures.candy, roughness: 0.3 }),
        mint: std({ map: textures.mint, roughness: 0.3 }),
        goldStripe: std({ map: textures.gold, roughness: 0.35 }),
        gold: std({ color: 0xffc93c, roughness: 0.25, metalness: 0.65, envMapIntensity: 1.2 }),
        red: std({ color: 0xd8283b, roughness: 0.5 }),
        green: std({ color: 0x1f8a55, roughness: 0.6 }),
        leaf: std({ color: 0x22915a, roughness: 0.75 }),
        jelly: std({ color: 0xff4f86, roughness: 0.15, envMapIntensity: 0.9, emissive: 0x6a1030, emissiveIntensity: 0.3 }),
        cookie: std({ color: 0xc17a3f, roughness: 0.85 }),
        cookieFace: std({ map: textures.cookie, roughness: 0.85 }),
        brick: std({ map: repeat('brick', 1, 1), roughness: 0.9 }),
        wood: std({ map: repeat('wood', 1, 1), roughness: 0.8 }),
        skin: std({ color: 0xf6c9a4, roughness: 0.8 }),
        santa: std({ map: textures.santa, roughness: 0.8 }),
        dark: std({ color: 0x2c2230, roughness: 0.7 }),
        ice: std({ color: 0xcdf1ff, roughness: 0.15, transparent: true, opacity: 0.85 }),
        flake: std({ color: 0xdff5ff, roughness: 0.2, emissive: 0x4fb4e8, emissiveIntensity: 0.4 }),
        gifts: [0, 1, 2, 3].map((k) => std({ map: textures[`gift${k}`], roughness: 0.55 })),
        balloon: BALLOON.map((c) => std({ color: c, roughness: 0.18, envMapIntensity: 1.2 })),
      };
    }

    mesh(geo, mat, x, y, z, parent) {
      const m = new T.Mesh(geo, mat);
      m.position.set(x || 0, y || 0, z || 0);
      m.castShadow = m.receiveShadow = true;
      (parent || this.world).add(m);
      return m;
    }
    // 두 점을 잇는 막대
    bar(x1, y1, x2, y2, th, depth, mat, parent, z) {
      const l = Math.hypot(x2 - x1, y2 - y1);
      const g = new T.BoxGeometry(l, th * 2, depth);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (l / 2), uv.getY(i) * 0.5);
      const m = this.mesh(g, mat, (x1 + x2) / 2, (y1 + y2) / 2, z || 0, parent);
      m.rotation.z = Math.atan2(y2 - y1, x2 - x1);
      return m;
    }
    cane(len, r, mat, parent) {
      const g = new T.CapsuleGeometry(r, len, 6, 14);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * (len / 1.6));
      return this.mesh(g, mat, 0, 0, 0, parent);
    }

    /* ── 판 만들기 ───────────────────────────────────────── */
    build(race, people) {
      this.clear();
      this.race = race;
      const c = (this.course = race.course);
      const M = this.mat;
      const D = 2.2; // 벽의 앞뒤 두께
      const w = this.world;

      // 뒷면: 구간마다 색을 달리해 어디쯤인지 색으로 알 수 있다.
      const tint = { mix: 0x3a4f8f, pins: 0x2f6f63, stars: 0x5b4a94, balloon: 0x3f7fb5, santa: 0x2b6273, slope: 0x356f8c, kitchen: 0x8a3b52, gate: 0x7a4b35 };
      const z = c.zones;
      z.forEach((s, i) => {
        const bottom = i + 1 < z.length ? z[i + 1].y : c.Y.gate - 0.4;
        this.back(0, (s.y + bottom) / 2, c.HW * 2 + 0.4, s.y - bottom, tint[s.id]);
        if (s.id === 'kitchen') this.kitchen(s.y, bottom);
      });

      // 벽과 지붕
      for (const s of c.walls) {
        if (s[1] === s[3]) this.bar(s[0], s[1] + 0.3, s[2], s[3] + 0.3, 0.5, D, M.wood);
        else this.bar(s[0], s[1], s[2], s[3], 0.27, D, s[3] <= c.Y.funnel - 0.1 && s[0] !== s[2] ? M.goldStripe : M.candy);
      }
      for (const q of c.roofs) {
        this.bar(q[0], q[1], q[2], q[3], 0.24, D, M.wood);
        const dx = q[2] - q[0], dy = q[3] - q[1];
        // 앞면에 쌓인 눈과 고드름
        const cap = this.bar(q[0], q[1], q[2], q[3], 0.16, 0.3, M.snow, w, D / 2 + 0.1);
        cap.position.y += 0.12;
        for (let k = 1; k < 9; k++) {
          const h = 0.35 + ((k * 7) % 5) * 0.13;
          const i = this.mesh(new T.ConeGeometry(0.11, h, 6), M.ice, q[0] + (dx * k) / 9, q[1] + (dy * k) / 9 - 0.3 - h / 2, D / 2 - 0.1);
          i.rotation.x = PI;
        }
        this.mesh(new T.SphereGeometry(0.42, 16, 12), M.snow, q[2], q[3], 0).scale.z = 2.4;
      }
      for (const l of c.ledges) {
        const shape = new T.Shape([new T.Vector2(0, l.h / 2), new T.Vector2(-l.side * l.w, -l.h / 2), new T.Vector2(0, -l.h / 2)]);
        const m = this.mesh(new T.ExtrudeGeometry(shape, { depth: l.porch ? 0.6 : D, bevelEnabled: false }), M.snow, l.x, l.y, -D / 2);
        m.material.side = T.DoubleSide;
      }
      this.lights();
      this.buildPins(c.pins);

      // 교반 장치: 사탕지팡이 십자
      this.mixers = c.mixers.map((m) => {
        const g = new T.Group();
        for (const k of [0, 1]) this.cane(m.arm * 2 - 0.2, 0.2, M.candy, g).rotation.z = (k * PI) / 2;
        this.mesh(new T.SphereGeometry(0.62, 24, 18), M.gold, 0, 0, 0.1, g);
        g.position.set(m.x, m.y, 0);
        w.add(g);
        return g;
      });
      for (const b of c.bumps) this.mesh(new T.SphereGeometry(b.r, 28, 20), M.jelly, b.x, b.y, 0);
      const star = (s, i) => {
        const shape = new T.Shape();
        for (let k = 0; k < 10; k++) {
          const a = PI / 2 + (k * PI) / 5, r = k % 2 ? s.r * 0.45 : s.r;
          shape[k ? 'lineTo' : 'moveTo'](r * Math.cos(a), r * Math.sin(a));
        }
        const geo = new T.ExtrudeGeometry(shape, { depth: 0.7, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.16, bevelSegments: 2 });
        geo.translate(0, 0, -0.35);
        const g = new T.Group();
        this.mesh(geo, M.gold, 0, 0, 0, g);
        this.mesh(new T.SphereGeometry(0.34, 18, 14), i % 2 ? M.red : M.green, 0, 0, 0.5, g);
        g.position.set(s.x, s.y, 0);
        w.add(g);
        return g;
      };
      this.stars = c.stars.map(star);
      this.plinkoStars = race.plinkoMode ? c.plinko.stars.map(star) : [];
      this.bombs = race.bombs.map((b, k) => {
        const g = new T.Group();
        const skin = this.bauble(k % 4, b.r, g);
        // 남은 횟수
        const stars = Array.from({ length: b.left }, (_, i) => (i - (b.left - 1) / 2) * 0.62).map((a) => {
          const o = new T.Group();
          this.mesh(new T.CircleGeometry(0.29, 24), M.dark, 0, 0, 0, o);
          const shape = new T.Shape();
          for (let i = 0; i < 10; i++) shape[i ? 'lineTo' : 'moveTo'](Math.sin((i * PI) / 5) * (i % 2 ? 0.1 : 0.23), Math.cos((i * PI) / 5) * (i % 2 ? 0.1 : 0.23));
          this.mesh(new T.ShapeGeometry(shape), new T.MeshBasicMaterial({ color: 0xffdf6b }), 0, 0, 0.03, o);
          o.position.set((b.r + 0.12) * Math.sin(a), 0, (b.r + 0.12) * Math.cos(a));
          o.rotation.y = a;
          g.add(o);
          return o;
        });
        this.mesh(new T.CylinderGeometry(0.3, 0.38, 0.32, 16), M.gold, 0, b.r + 0.1, 0, g);
        this.mesh(new T.TorusGeometry(0.19, 0.05, 8, 18), M.gold, 0, b.r + 0.4, 0, g);
        g.position.set(b.x, b.y, 0);
        w.add(g);
        return { g, skin, stars, lives: b.left, size: 1 };
      });
      // 폭탄이 터질 때 퍼지는 고리. 동시에 터져도 모자라지 않게 여러 개를 돌려 쓴다.
      this.waves = c.bombs.length ? Array.from({ length: 6 }, () => {
        const m = this.mesh(new T.RingGeometry(0.86, 1, 64), new T.MeshBasicMaterial({ color: 0xfff0b8, transparent: true, opacity: 0, depthWrite: false }), 0, 0, 1.4);
        m.castShadow = m.receiveShadow = false;
        return { m, age: 9, reach: 5 };
      }) : [];
      this.gingers = new Map();
      this.gingerPool = []; // 다시 쓰는 진저맨
      this.rotor = new T.Group();
      for (let k = 0; k < 3; k++) {
        const arm = this.mesh(new T.BoxGeometry(c.rotor.arm * 2, 0.24, 0.5), M.flake, 0, 0, 0, this.rotor);
        arm.rotation.z = (k * PI) / 3;
        for (const s of [-1, 1]) for (const t of [-1, 1]) {
          const twig = this.mesh(new T.BoxGeometry(0.45, 0.12, 0.4), M.flake, s * c.rotor.arm * 0.66, t * 0.14, 0, arm);
          twig.rotation.z = s * t * 0.8;
        }
      }
      this.rotor.position.set(c.rotor.x, c.rotor.y, 0);
      w.add(this.rotor);
      this.slats = c.slats.map((s) => {
        const g = new T.Group();
        this.mesh(new T.BoxGeometry(s.half * 2 - 0.04, 0.3, D), M.red, 0, 0, 0, g);
        this.mesh(new T.BoxGeometry(s.half * 2 - 0.5, 0.12, 0.1), M.gold, 0, 0, D / 2 + 0.03, g);
        g.position.set(s.x, s.y, 0);
        w.add(g);
        return g;
      });
      this.bigSantas = c.santas.map((s) => this.santa(s.x, s.y, s.side, s.size));
      if (race.cane) {
        this.sweeper = new T.Group();
        this.cane(2.2, 0.24, M.mint, this.sweeper);
        w.add(this.sweeper);
      }

      if (c.mode === 'last') this.buildFinal(race);
      else this.buildGoal();
      if (race.plinkoMode) this.buildPlinko();

      this.buildBalls(race, people);
      this.props = new Map();
      this.prev = null;
      this.snapshot();
      this.snapshot();
    }

    back(x, y, wd, h, color) {
      const g = new T.PlaneGeometry(wd, h);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * wd) / 9, (uv.getY(i) * h) / 9);
      const m = this.mesh(g, new T.MeshStandardMaterial({ map: textures.panel, color, roughness: 0.95, envMapIntensity: 0.25 }), x, y, -1.15);
      m.castShadow = false;
      return m;
    }
    // 부엌 벽: 타일, 걸어 둔 조리 도구, 선반의 병, 불 켜진 오븐. 공이 묻히지 않게 전체를 붉은 톤으로 눌러 둔다.
    kitchen(top, bottom) {
      const wd = this.course.HW * 2 + 0.4, h = top - bottom, U = 60;
      const cv = document.createElement('canvas');
      cv.width = Math.round(wd * U);
      cv.height = Math.round(h * U);
      const g = cv.getContext('2d');
      g.scale(U, U); // 아래 좌표는 모두 판의 단위(왼쪽 위가 0,0)
      const box = (color, x, y, w, t, r) => {
        g.fillStyle = color;
        g.beginPath();
        g.roundRect(x, y, w, t, r || 0);
        g.fill();
      };
      const line = (color, width, ...p) => {
        g.strokeStyle = color;
        g.lineWidth = width;
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
        g.stroke();
      };
      const dot = (color, x, y, rx, ry) => {
        g.fillStyle = color;
        g.beginPath();
        g.ellipse(x, y, rx, ry || rx, 0, 0, PI * 2);
        g.fill();
      };
      const counter = h - 7.2, floor = h - 1.9, mid = wd / 2;
      // 타일 벽과 체크 띠
      box('#8f5058', 0, 0, wd, h);
      for (let r = 0; r * 1.5 < counter; r++) for (let k = 0; k * 1.5 < wd; k++) box((r * 5 + k * 3) % 7 ? '#bd8279' : '#c78f83', k * 1.5 + 0.05, r * 1.5 + 0.05, 1.4, 1.4, 0.1);
      for (let r = 0; r < 2; r++) for (let k = 0; k * 0.75 < wd; k++) box((r + k) % 2 ? '#a8323f' : '#f0dcc4', k * 0.75, counter - 1.5 + r * 0.75, 0.75, 0.75);
      // 도구걸이
      line('#5b3327', 0.22, 0.8, 0.95, wd - 0.8, 0.95);
      const hook = (x) => line('#5b3327', 0.12, x, 0.95, x, 1.5);
      const steel = '#dfe3ea', wood = '#8a5230';
      for (const x of [2.2, 5.6, 9, mid + 3.2, wd - 5.6, wd - 2.2]) hook(x);
      line(wood, 0.34, 2.2, 1.5, 2.2, 3.2); // 뒤집개
      box(steel, 1.4, 3.2, 1.6, 1.9, 0.2);
      for (const k of [-0.4, 0, 0.4]) line('#8d5a5c', 0.14, 2.2 + k, 3.6, 2.2 + k, 4.7);
      line(wood, 0.34, 5.6, 1.5, 5.6, 2.7); // 거품기
      g.strokeStyle = steel;
      g.lineWidth = 0.13;
      for (const k of [0.25, 0.6, 0.95]) {
        g.beginPath();
        g.ellipse(5.6, 4, k, 1.35, 0, 0, PI * 2);
        g.stroke();
      }
      line(steel, 0.26, 9, 1.5, 9, 3.9); // 국자
      dot(steel, 9, 4.4, 0.85, 0.7);
      dot('#a9b0bd', 9, 4.25, 0.6, 0.35);
      line('#3c3f49', 0.36, mid + 3.2, 1.5, mid + 3.2, 3.1); // 프라이팬
      dot('#3c3f49', mid + 3.2, 4.3, 1.4);
      dot('#5a5f6d', mid + 3.2, 4.3, 1.05);
      box(wood, wd - 5.95, 1.5, 0.7, 0.8, 0.3); // 밀대
      box('#d9a066', wd - 6.2, 2.2, 1.2, 2.7, 0.35);
      box(wood, wd - 5.95, 4.8, 0.7, 0.8, 0.3);
      line('#c7364a', 0.4, wd - 2.9, 1.7, wd - 1.5, 1.7); // 오븐 장갑
      box('#c7364a', wd - 3, 1.7, 1.6, 2.6, 0.7);
      dot('#c7364a', wd - 3.2, 3.1, 0.45, 0.7);
      box('#fff3e2', wd - 3, 1.7, 1.6, 0.6, 0.15);
      // 선반과 병
      const shelf = (x, y, w, jars) => {
        jars.forEach(([color, t], i) => {
          const a = x + 0.45 + i * 1.5;
          box('#e8eef2', a, y - t, 1.15, t, 0.22);
          box(color, a + 0.1, y - t * 0.72, 0.95, t * 0.68, 0.16);
          box('#a8323f', a - 0.04, y - t - 0.24, 1.23, 0.34, 0.1);
        });
        box('#6b3d28', x, y, w, 0.32, 0.08);
        for (const k of [x + 0.5, x + w - 0.7]) box('#53301f', k, y + 0.3, 0.2, 0.6);
      };
      shelf(0.5, 9.4, 6.4, [['#f4d9a8', 1.7], ['#7a4526', 2.1], ['#fff7ea', 1.5], ['#e2674f', 1.9]]);
      shelf(wd - 6.9, 9.4, 6.4, [['#e9b84a', 2], ['#fff7ea', 1.6], ['#5f9e6b', 2.1], ['#7a4526', 1.7]]);
      // 창문: 밖은 눈 오는 밤
      box('#f3e2cb', mid - 2.5, 5.9, 5, 4.6, 0.2);
      box('#2c4677', mid - 2.2, 6.2, 4.4, 4, 0.1);
      dot('#f7e9b0', mid + 1.2, 7.2, 0.5);
      for (let i = 0; i < 16; i++) dot('#ffffff', mid - 2 + ((i * 1.37) % 4), 6.4 + ((i * 0.83) % 3.2), 0.09);
      box('#ffffff', mid - 2.2, 9.7, 4.4, 0.5, 0.2);
      box('#f3e2cb', mid - 0.12, 6.2, 0.24, 4);
      box('#f3e2cb', mid - 2.2, 8, 4.4, 0.24);
      // 조리대와 서랍장
      box('#7c4630', 0, counter, wd, floor - counter);
      box('#f0dcc4', 0, counter, wd, 0.5);
      for (const x of [0.4, 4.4, wd - 7.8, wd - 3.8]) {
        box('#9a5b3d', x, counter + 0.8, 3.4, 1.1, 0.12);
        box('#9a5b3d', x, counter + 2.1, 3.4, 2.9, 0.12);
        dot('#f3c44a', x + 1.7, counter + 1.35, 0.17);
        dot('#f3c44a', x + 0.4, counter + 3.4, 0.17);
      }
      // 조리대 위: 반죽 그릇, 쌓아 둔 접시
      dot('#fff3e2', 2.9, counter - 0.95, 1.2, 0.5);
      box('#5a8fb8', 1.6, counter - 1, 2.6, 1, [0, 0, 1.1, 1.1]);
      for (let i = 0; i < 4; i++) box(i % 2 ? '#e8eef2' : '#ffffff', wd - 4.6, counter - 0.3 - i * 0.28, 2.8, 0.24, 0.12);
      // 오븐: 화구와 냄비, 손잡이, 불 켜진 창
      const ox = mid - 3.7;
      box('#4a4f5e', ox, counter - 0.25, 7.4, floor - counter + 0.25, 0.25);
      box('#c7364a', ox + 0.9, counter - 1.75, 2.5, 1.5, 0.25);
      box('#8c2434', ox + 0.7, counter - 1.95, 2.9, 0.32, 0.12);
      dot('#f3c44a', ox + 2.15, counter - 2.1, 0.22);
      for (const k of [0, 1, 2, 3]) dot('#f0dcc4', ox + 1.3 + k * 1.6, counter + 0.4, 0.27);
      line(steel, 0.24, ox + 1, counter + 1.15, ox + 6.4, counter + 1.15);
      box('#ff9a3d', ox + 0.8, counter + 1.5, 5.8, 3, 0.25);
      box('#ffcf6b', ox + 1.2, counter + 1.8, 5, 2.4, 0.2);
      line('#8a4a1c', 0.14, ox + 1, counter + 3.3, ox + 6.4, counter + 3.3);
      for (const k of [0, 1, 2]) {
        const x = ox + 2.1 + k * 1.6;
        dot('#9c5526', x, counter + 2.35, 0.36); // 구워지는 진저맨
        box('#9c5526', x - 0.27, counter + 2.6, 0.54, 0.65, 0.2);
        line('#9c5526', 0.26, x - 0.5, counter + 2.85, x + 0.5, counter + 2.85);
      }
      // 바닥 타일
      for (let k = 0; k * 1.22 < wd; k++) for (const r of [0, 1]) box((k + r) % 2 ? '#a8323f' : '#f0dcc4', k * 1.22, floor + r * 0.95, 1.22, 0.95);
      box('rgba(92, 26, 50, 0.5)', 0, 0, wd, h);
      const map = new T.CanvasTexture(cv);
      map.colorSpace = T.SRGBColorSpace;
      map.anisotropy = 4;
      const m = this.mesh(new T.PlaneGeometry(wd, h), new T.MeshStandardMaterial({ map, roughness: 0.95, envMapIntensity: 0.25 }), 0, (top + bottom) / 2, -1.12);
      m.castShadow = false;
      // 오븐 불빛은 일렁인다.
      this.oven = this.mesh(new T.PlaneGeometry(5.8, 3), new T.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, blending: T.AdditiveBlending, depthWrite: false }), 0, top - counter - 3, -1.1);
      this.oven.castShadow = this.oven.receiveShadow = false;
    }
    // 벽을 따라 반짝이는 전구
    lights() {
      const c = this.course;
      const pts = [];
      for (const s of c.walls) {
        const l = Math.hypot(s[2] - s[0], s[3] - s[1]);
        const k = Math.floor(l / 1.7);
        for (let i = 0; i < k; i++) pts.push([lerp(s[0], s[2], (i + 0.5) / k), lerp(s[1], s[3], (i + 0.5) / k)]);
      }
      const im = new T.InstancedMesh(new T.SphereGeometry(0.17, 10, 8), new T.MeshBasicMaterial({ toneMapped: false }), pts.length);
      const palette = [0xff5a6e, 0xffd24a, 0x5fe39b, 0x7cc8ff].map((h) => new T.Color(h));
      pts.forEach((p, i) => {
        im.setMatrixAt(i, this.tmp.m.makeTranslation(p[0], p[1], 1.25));
        im.setColorAt(i, palette[i % 4]);
      });
      this.bulbs = { im, palette, n: pts.length, tick: -1 };
      this.world.add(im);
    }
    buildPins(pins) {
      const M = this.mat;
      const kinds = {
        jelly: [new T.SphereGeometry(1, 24, 18), M.jelly],
        ornament: [new T.SphereGeometry(1, 24, 18), M.gold],
        cookie: [new T.CylinderGeometry(1, 1, 0.8, 28).rotateX(PI / 2), [M.cookie, M.cookieFace, M.cookie]],
      };
      this.pinAt = pins.map(() => null);
      this.pinMesh = {};
      for (const kind in kinds) {
        const list = pins.map((p, i) => [p, i]).filter(([p]) => p.kind === kind);
        const im = new T.InstancedMesh(kinds[kind][0], kinds[kind][1], list.length);
        im.castShadow = im.receiveShadow = true;
        list.forEach(([p, i], k) => {
          this.pinAt[i] = { im, k, p, kick: 0 };
          this.placePin(this.pinAt[i]);
        });
        this.pinMesh[kind] = im;
        this.world.add(im);
      }
      this.kicked = new Set();
    }
    placePin(o) {
      const s = o.p.r * (1 + o.kick * 0.28);
      this.tmp.m.makeScale(s, s, o.p.kind === 'cookie' ? 1 : s).setPosition(o.p.x, o.p.y, 0);
      o.im.setMatrixAt(o.k, this.tmp.m);
      o.im.instanceMatrix.needsUpdate = true;
    }
    kick(i) {
      const o = this.pinAt[i];
      if (!o) return;
      o.kick = 1;
      this.kicked.add(o);
    }

    // 단순 도형으로 만든 산타. 오른팔을 들어 던진다.
    santa(x, y, side, size) {
      const M = this.mat;
      const g = new T.Group();
      const body = this.mesh(new T.SphereGeometry(0.72, 26, 20), M.red, 0, -0.35, 0, g);
      body.scale.set(1, 1.05, 0.9);
      const belt = this.mesh(new T.TorusGeometry(0.7, 0.09, 8, 30), M.dark, 0, -0.4, 0, g);
      belt.rotation.x = PI / 2;
      this.mesh(new T.BoxGeometry(0.24, 0.2, 0.1), M.gold, 0, -0.4, 0.68, g);
      const head = this.mesh(new T.SphereGeometry(0.47, 26, 20), M.santa, 0, 0.5, 0.12, g);
      head.rotation.y = -PI / 2; // 얼굴 그림이 앞을 보게
      const brim = this.mesh(new T.TorusGeometry(0.38, 0.12, 10, 26), M.snow, 0, 0.78, 0.08, g);
      brim.rotation.x = PI / 2 - 0.15;
      const hat = this.mesh(new T.ConeGeometry(0.4, 0.8, 22), M.red, 0.08, 1.15, 0.05, g);
      hat.rotation.z = -0.28;
      this.mesh(new T.SphereGeometry(0.14, 12, 10), M.snow, 0.24, 1.52, 0.05, g);
      const arm = new T.Group();
      arm.position.set(-side * 0.55, 0.02, 0.25);
      this.mesh(new T.CapsuleGeometry(0.17, 0.5, 6, 12), M.red, 0, 0.32, 0, arm);
      this.mesh(new T.SphereGeometry(0.19, 12, 10), M.snow, 0, 0.72, 0, arm);
      g.add(arm);
      g.position.set(x, y, 0.35);
      g.scale.setScalar(size * 1.15);
      g.rotation.y = -side * 0.5;
      g.userData = { arm, side, swing: 0 };
      this.world.add(g);
      return g;
    }
    // 미친 진저맨: 짝짝이 눈, 삐뚤빼뚤한 이, 커다란 밀대
    gingerMan() {
      const M = this.mat;
      const g = new T.Group();
      const body = new T.Group();
      g.add(body);
      const puff = (geo, mat, x, y, z, sx, sy, sz) => {
        const m = this.mesh(geo, mat, x, y, z, body);
        m.scale.set(sx, sy, sz);
        return m;
      };
      const ball = new T.SphereGeometry(1, 28, 20);
      puff(ball, M.cookie, 0, 1.05, 0, 0.95, 0.9, 0.38);
      puff(ball, M.cookie, 0, -0.25, 0, 0.72, 0.85, 0.36);
      const legs = [-1, 1].map((s) => {
        const p = new T.Group();
        p.position.set(s * 0.36, -0.8, 0);
        this.mesh(new T.CapsuleGeometry(0.29, 0.5, 8, 16), M.cookie, 0, -0.35, 0, p);
        this.mesh(new T.TorusGeometry(0.27, 0.05, 8, 20), M.snow, 0, -0.5, 0, p).rotation.x = PI / 2;
        body.add(p);
        return p;
      });
      const arm = (s) => {
        const p = new T.Group();
        p.position.set(s * 0.6, 0.15, 0.05);
        this.mesh(new T.CapsuleGeometry(0.24, 0.65, 8, 16), M.cookie, s * 0.42, 0, 0, p).rotation.z = PI / 2;
        this.mesh(new T.TorusGeometry(0.23, 0.045, 8, 20), M.snow, s * 0.62, 0, 0, p).rotation.y = PI / 2;
        body.add(p);
        return p;
      };
      const idle = arm(-1), hand = arm(1);
      idle.rotation.z = -0.9;
      // 밀대
      const pin = new T.Group();
      pin.position.set(0.95, 0, 0.35);
      this.mesh(new T.CylinderGeometry(0.27, 0.27, 1.5, 20), M.wood, 0, 0.95, 0, pin);
      for (const y of [0.02, 1.88]) this.mesh(new T.CapsuleGeometry(0.11, 0.28, 6, 12), M.red, 0, y, 0, pin);
      hand.add(pin);
      // 얼굴
      const white = new T.MeshBasicMaterial({ color: 0xffffff }), black = new T.MeshBasicMaterial({ color: 0x1a0d10 }), red = new T.MeshBasicMaterial({ color: 0xe5243f });
      const disc = (r, mat, x, y, z) => this.mesh(new T.CircleGeometry(r, 24), mat, x, y, z, body);
      disc(0.32, white, -0.34, 1.22, 0.42);
      disc(0.2, white, 0.36, 1.24, 0.42);
      const eyes = [disc(0.12, red, -0.34, 1.22, 0.44), disc(0.08, red, 0.36, 1.24, 0.44)];
      this.bar(-0.72, 1.72, -0.1, 1.45, 0.06, 0.06, black, body, 0.46);
      this.bar(0.1, 1.42, 0.66, 1.66, 0.06, 0.06, black, body, 0.46);
      const mouth = new T.Shape([[-0.55, 0.8], [0.55, 0.86], [0.42, 0.5], [-0.4, 0.44]].map(([x, y]) => new T.Vector2(x, y)));
      this.mesh(new T.ShapeGeometry(mouth), black, 0, 0, 0.42, body);
      for (let i = 0; i < 5; i++) {
        const x = -0.42 + i * 0.21;
        const up = new T.Shape([new T.Vector2(x - 0.1, 0.81), new T.Vector2(x + 0.1, 0.83), new T.Vector2(x, 0.64)]);
        this.mesh(new T.ShapeGeometry(up), white, 0, 0, 0.44, body);
      }
      for (const y of [0.1, -0.25, -0.6]) this.mesh(new T.SphereGeometry(0.11, 14, 10), M.jelly, 0, y, 0.36, body);
      // 들고 나가는 공
      const loot = this.mesh(new T.SphereGeometry(1, 20, 14), new T.MeshStandardMaterial({ roughness: 0.3 }), -1.15, 0.1, 0.3, body);
      loot.visible = false;
      g.traverse((q) => (q.castShadow = false)); // 앞에 떠 있어 짙은 그림자가 공을 가린다
      g.userData = { body, legs, hand, idle, eyes, loot, swing: 0 };
      this.world.add(g);
      return g;
    }
    gingerCatch(e) {
      const g = this.gingers.get(e.id);
      if (!g) return;
      const u = g.userData;
      u.swing = 1;
      u.loot.visible = e.carry;
      u.loot.material.color.copy(this.colors[this.race.owner[e.ball]]);
      u.loot.scale.setScalar(Math.max(0.5, (this.race.r / GINGER_SIZE) * 1.15));
    }
    updateGingers(dt) {
      const seen = new Set();
      for (const s of this.race.gingers) {
        seen.add(s.id);
        let g = this.gingers.get(s.id);
        if (!g) {
          g = this.gingerPool.pop() || this.gingerMan();
          g.visible = true;
          g.userData.swing = 0;
          g.userData.loot.visible = false;
          g.userData.at = [s.x, s.y];
          this.gingers.set(s.id, g);
        }
        const u = g.userData;
        const k = 1 - Math.exp(-dt * 22);
        u.at[0] += (s.x - u.at[0]) * k;
        u.at[1] += (s.y - u.at[1]) * k;
        // 풍선처럼 앞쪽에 띄우되 보이는 자리는 판정과 같게 한다. 벽 밖으로 나가면서 작아진다.
        const near = GINGER_Z / this.camera.position.z;
        g.position.set(u.at[0], u.at[1], 0).lerp(this.camera.position, near);
        const size = GINGER_SIZE * Math.max(0.01, Math.min(1, (this.course.HW + 1.8 - Math.abs(u.at[0])) / 1.6));
        g.scale.setScalar(size * (1 - near));
        const t = this.time * 17 + s.id;
        const happy = s.got >= 0;
        u.swing = Math.max(0, u.swing - dt * 3);
        u.body.scale.x = s.dir;
        u.legs.forEach((p, i) => (p.rotation.z = Math.sin(t + i * PI) * 0.75));
        u.body.position.y = Math.abs(Math.sin(happy ? t * 0.5 : t)) * (happy ? 0.55 : 0.18); // 잡고 나면 신나서 껑충거린다
        u.body.rotation.z = Math.sin(this.time * 9 + s.id) * 0.1;
        u.idle.rotation.z = u.loot.visible ? 0 : -0.9 + Math.sin(t) * 0.5;
        u.hand.rotation.z = u.swing > 0 ? 0.9 - Math.sin(u.swing * PI) * 2.3 : 0.75 + Math.sin(this.time * 11) * 0.15;
        u.eyes.forEach((e, i) => (e.position.x = (i ? 0.36 : -0.34) + Math.sin(this.time * (i ? 13 : 7)) * (i ? 0.07 : 0.12)));
      }
      for (const [id, g] of this.gingers) {
        if (seen.has(id)) continue;
        g.visible = false;
        this.gingers.delete(id);
        this.gingerPool.push(g);
      }
    }
    miniSanta(dir) {
      const g = new T.Group();
      const s = this.santa(0, 0.2, dir, 0.55);
      s.removeFromParent();
      s.rotation.y = dir * 0.7;
      g.add(s);
      const M = this.mat;
      this.mesh(new T.BoxGeometry(1.7, 0.4, 0.9), M.green, 0, -0.32, 0.1, g);
      for (const z of [-0.35, 0.55]) this.bar(-0.95, -0.62, 0.95, -0.62, 0.05, 0.1, M.gold, g, z);
      const curl = this.mesh(new T.TorusGeometry(0.28, 0.06, 8, 16, PI), M.gold, dir * 0.95, -0.35, 0.55, g);
      curl.rotation.z = -dir * (PI / 2);
      // 앞에서 끄는 루돌프
      const deer = new T.Group();
      deer.position.set(dir * 1.75, -0.1, 0.1);
      this.mesh(new T.SphereGeometry(0.34, 18, 14), M.cookie, 0, -0.12, 0, deer).scale.set(1.25, 0.9, 0.9);
      this.mesh(new T.SphereGeometry(0.25, 18, 14), M.cookie, dir * 0.32, 0.28, 0.1, deer);
      this.mesh(new T.SphereGeometry(0.1, 12, 10), M.jelly, dir * 0.56, 0.26, 0.16, deer);
      for (const z of [-0.12, 0.2]) {
        this.bar(dir * 0.24, 0.45, dir * 0.1, 0.8, 0.035, 0.07, M.wood, deer, z);
        this.bar(dir * 0.17, 0.62, dir * 0.4, 0.78, 0.03, 0.06, M.wood, deer, z);
      }
      for (const x of [-0.22, 0.22]) this.bar(x, -0.35, x, -0.68, 0.05, 0.1, M.cookie, deer, 0.1);
      g.add(deer);
      this.bar(dir * 0.85, -0.2, dir * 1.45, -0.15, 0.03, 0.06, M.gold, g, 0.4);
      // 충돌 크기(course.sled)와 눈에 보이는 길이를 맞춘다.
      const all = new T.Group();
      g.position.set(-dir * 0.62, 0.05, 0);
      all.add(g);
      all.scale.setScalar(1.12);
      return all;
    }

    buildFinal(race) {
      const c = this.course;
      const M = this.mat;
      const p = c.pocket;
      // 굴뚝 방
      this.pocket = new T.Group();
      this.world.add(this.pocket);
      const wall = this.back(0, (p.top + p.bottom) / 2, p.hw * 2 + 0.2, p.top - p.bottom, 0xb06a4c);
      this.pocket.add(wall);
      for (const s of [-1, 1]) {
        this.bar(s * p.hw, p.top + 0.2, s * p.hw, p.bottom, 0.35, 2.2, M.brick, this.pocket);
        this.bar(s * c.chimney, p.top + 0.2, s * p.hw, p.top + 0.2, 0.3, 2.3, M.snow, this.pocket);
      }
      this.floor = new T.Group();
      this.bar(-p.hw, p.bottom, 0, p.bottom, 0.22, 2.2, M.wood, this.floor);
      this.bar(0, p.bottom, p.hw, p.bottom, 0.22, 2.2, M.wood, this.floor);
      this.pocket.add(this.floor);
      // 선물 상자 뚜껑
      this.lid = new T.Group();
      this.bar(-c.chimney - 0.3, 0, c.chimney + 0.3, 0, 0.3, 2.5, M.red, this.lid);
      this.mesh(new T.BoxGeometry(0.5, 0.64, 2.56), M.gold, 0, 0, 0, this.lid);
      for (const s of [-1, 1]) {
        const loop = this.mesh(new T.TorusGeometry(0.42, 0.14, 10, 20), M.gold, s * 0.42, 0.6, 0.4, this.lid);
        loop.rotation.z = s * 0.5;
      }
      this.lid.position.set(9, p.top, 0);
      this.lid.visible = false;
      this.world.add(this.lid);

      this.device = new T.Group();
      this.device.position.set(race.finalType === 'ship' ? c.ship.x : c.wheel.x, race.finalType === 'ship' ? c.ship.y : c.wheel.y, 0);
      this.world.add(this.device);
      this.rails = [];
      this.rim = [];
      this.paddles = [];
      if (race.finalType === 'ship') this.buildShip(c.ship);
      else this.buildWheel(c.wheel);
      this.back(0, (p.bottom + c.Y.water - 6) / 2, c.HW * 2 + 0.4, p.bottom - c.Y.water + 6, 0x35508f).position.z = -3.2;
      for (const s of [-1, 1]) this.bar(s * c.HW, c.Y.gate - 3, s * c.HW, c.Y.water - 6, 0.27, 2.2, M.mint);

      // 얼음 물
      this.water = [0, 1].map((k) => {
        const g = new T.PlaneGeometry(c.HW * 2, 7, 60, 1);
        const m = this.mesh(g, new T.MeshStandardMaterial({ color: k ? 0x49b6de : 0x2f8fc4, roughness: 0.15, transparent: true, opacity: k ? 0.72 : 0.95, envMapIntensity: 1 }), 0, c.Y.water - 3.1, k ? 1.6 : -1.6);
        m.castShadow = false;
        m.userData.base = Float32Array.from(g.attributes.position.array);
        return m;
      });
      for (let k = 0; k < 6; k++) this.mesh(new T.DodecahedronGeometry(0.5 + (k % 3) * 0.2, 0), M.ice, -10 + k * 4 + (k % 2), c.Y.water + 0.25, -0.8 - (k % 2)).scale.y = 0.6;
    }
    // 놀이공원 바이킹: 나무 선체, 방패 줄, 줄무늬 돛, 산타 모자를 쓴 용머리와 말린 꼬리
    buildShip(s) {
      const M = this.mat;
      const g = this.device;
      const deckY = (x) => -s.depth + s.arc - Math.sqrt(s.arc * s.arc - x * x);
      const top = deckY(s.half);
      const low = deckY(0);
      const N = 24;
      // 갑판을 따라가는 선. drop 만큼 아래로, z 앞면에 붙인다.
      const along = (drop, z, half) => Array.from({ length: N + 1 }, (_, i) => {
        const x = -half + (half * 2 * i) / N;
        return new T.Vector3(x, deckY(clampAbs(x, s.half)) - drop, z);
      });
      const tube = (points, r, mat, seg) => this.mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points), seg || 48, r, 10), mat, 0, 0, 0, g);

      const shape = new T.Shape();
      along(-0.12, 0, s.half + 0.2).forEach((p, i) => shape[i ? 'lineTo' : 'moveTo'](p.x, p.y));
      shape.quadraticCurveTo(s.half + 0.9, top + 0.4, s.half + 1.2, top + 1.5);
      shape.bezierCurveTo(s.half + 1.3, low + 0.6, s.half - 1.4, low - 1.75, 0, low - 1.8);
      shape.bezierCurveTo(-s.half + 1.4, low - 1.75, -s.half - 1.3, low + 0.6, -s.half - 1.2, top + 1.5);
      shape.quadraticCurveTo(-s.half - 0.9, top + 0.4, -s.half - 0.2, top + 0.12);
      const hull = new T.ExtrudeGeometry(shape, { depth: 2, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.1, bevelSegments: 2 });
      hull.translate(0, 0, -1);
      this.mesh(hull, M.wood, 0, 0, 0, g);
      tube(along(0.16, 1.13, s.half + 0.3), 0.17, M.red);
      tube(along(1.28, 1.08, s.half - 1), 0.06, M.gold);

      // 뱃전에 건 둥근 방패
      const shields = [M.red, M.snow, M.green, M.gold];
      for (let k = -4; k <= 4; k++) {
        const x = k * 1.32;
        const y = deckY(x) - 0.72;
        const face = shields[(k + 8) % 4];
        this.mesh(new T.CylinderGeometry(0.56, 0.56, 0.16, 26).rotateX(PI / 2), face, x, y, 1.24, g);
        this.mesh(new T.TorusGeometry(0.55, 0.07, 8, 26), face === M.gold ? M.red : M.gold, x, y, 1.32, g);
        this.mesh(new T.SphereGeometry(0.17, 14, 10), face === M.gold ? M.red : M.gold, x, y, 1.34, g);
      }

      // 돛은 공 뒤에 있어 공을 가리지 않는다.
      this.bar(0, low, 0, 1.9, 0.14, 0.28, M.wood, g, -1.5);
      this.bar(-3.1, 1.2, 3.1, 1.2, 0.12, 0.24, M.wood, g, -1.45);
      const sail = new T.MeshStandardMaterial({ color: 0xf4e6d2, roughness: 0.9, side: T.DoubleSide });
      const stripe = new T.MeshStandardMaterial({ color: 0xb3273a, roughness: 0.9, side: T.DoubleSide });
      for (let k = 0; k < 6; k++) {
        const x1 = -2.9 + (k * 5.8) / 6, x2 = x1 + 5.8 / 6;
        const belly = (x) => -2.7 - 0.5 * Math.cos((x / 2.9) * (PI / 2));
        const cloth = new T.Shape([new T.Vector2(x1, 1.1), new T.Vector2(x2, 1.1), new T.Vector2(x2 * 1.12, belly(x2)), new T.Vector2(x1 * 1.12, belly(x1))]);
        this.mesh(new T.ShapeGeometry(cloth), k % 2 ? sail : stripe, 0, 0, -1.3, g);
      }

      // 용머리(오른쪽). 튕겨 나가는 공이 앞을 지나가도록 살짝 뒤에 둔다.
      const X = s.half, z = -0.55;
      tube([[X + 0.5, top - 0.3], [X + 1.35, top + 1], [X + 1.5, top + 2.1], [X + 1.05, top + 3.1], [X + 1.2, top + 3.7]].map((p) => new T.Vector3(p[0], p[1], z)), 0.42, M.green, 30);
      const head = new T.Group();
      head.position.set(X + 1.35, top + 3.95, z);
      head.rotation.z = -0.12;
      g.add(head);
      const ball = (r, mat, x, y, dz, sx, sy) => this.mesh(new T.SphereGeometry(r, 22, 16), mat, x, y, dz, head).scale.set(sx || 1, sy || 1, 1);
      ball(0.72, M.green, 0, 0, 0, 1.05, 0.92);
      ball(0.5, M.green, 0.82, -0.14, 0, 1.35, 0.72);
      ball(0.2, M.red, 1.48, 0.08, 0.12); // 루돌프 코
      ball(0.2, M.snow, 0.3, 0.3, 0.6);
      ball(0.1, M.dark, 0.38, 0.31, 0.77);
      for (const t of [0.7, 1, 1.3]) this.mesh(new T.ConeGeometry(0.08, 0.22, 8).rotateX(PI), M.snow, t, -0.42, 0.34, head);
      for (let k = 0; k < 4; k++) {
        const spike = this.mesh(new T.ConeGeometry(0.2, 0.5, 8), M.gold, X + [0.62, 0.95, 0.98, 0.55][k], top + [3.5, 2.3, 1.5, 0.6][k], z, g);
        spike.rotation.z = [1.1, 1.5, 1.7, 1.2][k];
      }
      const hat = this.mesh(new T.ConeGeometry(0.52, 1.1, 22), M.red, -0.2, 0.98, 0, head);
      hat.rotation.z = 0.35;
      const brim = this.mesh(new T.TorusGeometry(0.48, 0.15, 10, 24).rotateX(PI / 2), M.snow, -0.03, 0.55, 0, head);
      brim.rotation.z = 0.35;
      ball(0.2, M.snow, -0.42, 1.55, 0);

      // 말린 꼬리(왼쪽)
      const tail = [[-X - 0.5, top - 0.3], [-X - 1.35, top + 1], [-X - 1.6, top + 2.2]];
      for (let k = 0; k <= 9; k++) {
        const a = PI - (k / 9) * TAU * 0.95, r = 0.95 - k * 0.07;
        tail.push([-X - 0.7 + r * Math.cos(a), top + 2.7 + r * Math.sin(a)]);
      }
      tube(tail.map((p) => new T.Vector3(p[0], p[1], z)), 0.3, M.green, 60);
      this.mesh(new T.SphereGeometry(0.34, 16, 12), M.gold, tail[12][0], tail[12][1], z, g);

      // 축과 버팀대는 공 뒤로 지나간다.
      for (const x of [-4.6, 4.6]) this.bar(0, 0, x, deckY(x), 0.15, 0.25, M.goldStripe, g, -1.25);
      this.mesh(new T.CylinderGeometry(0.75, 0.75, 0.6, 28).rotateX(PI / 2), M.gold, 0, 0, -1.2, g);
      this.rails = [6, 1.1, 0.5].map((h, level) => [-1, 1].map((side) => this.bar(side * s.half, top - 0.1, side * (s.half + 0.12 * h), top + h, 0.12, level ? 2 : 0.6, level ? M.candy : M.ice, g)));
      // 받침 기둥
      for (const side of [-1, 1]) this.bar(0, s.y, side * 7.4, this.course.Y.water - 3, 0.34, 0.4, M.wood, this.world, -2.1);
    }
    buildWheel(c) {
      const M = this.mat;
      const g = this.device;
      for (let i = 0; i < c.segs; i++) {
        const a = ((i + 0.5) / c.segs) * TAU;
        const seg = new T.Group();
        this.mesh(new T.BoxGeometry(0.42, (c.r * TAU) / c.segs + 0.06, 1.9), M.leaf, 0, 0, 0, seg);
        const leaf = this.mesh(new T.ConeGeometry(0.3, 0.75, 5), M.green, 0.32, 0, 0.5, seg);
        leaf.rotation.z = -PI / 2 + (i % 2 ? 0.6 : -0.6);
        if (i % 3 === 0) this.mesh(new T.SphereGeometry(0.22, 12, 10), i % 2 ? M.red : M.gold, 0.1, 0, 1, seg);
        seg.position.set(c.r * Math.cos(a), c.r * Math.sin(a), 0);
        seg.rotation.z = a;
        g.add(seg);
        this.rim.push(seg);
      }
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * TAU + 0.2;
        this.paddles.push(this.bar(c.r * Math.cos(a), c.r * Math.sin(a), (c.r - 1.3) * Math.cos(a), (c.r - 1.3) * Math.sin(a), 0.13, 1.4, M.candy, g));
        this.bar(0, 0, c.r * Math.cos(a + 0.5), c.r * Math.sin(a + 0.5), 0.09, 0.18, M.goldStripe, g, -1.2);
      }
      this.mesh(new T.CylinderGeometry(0.6, 0.6, 0.4, 26).rotateX(PI / 2), M.gold, 0, 0, -1.2, g);
      for (const side of [-1, 1]) this.bar(0, c.y, side * 7, this.course.Y.water - 3, 0.3, 0.4, M.wood, this.world, -2);
    }
    // 결승선: 체크무늬 띠와 커다란 양말
    buildGoal() {
      const c = this.course;
      const M = this.mat;
      const y = c.Y.gate;
      const w = c.chimney;
      for (let i = 0; i < 8; i++) for (const r of [0, 1]) this.mesh(new T.BoxGeometry((w * 2) / 8, 0.26, 0.2), (i + r) % 2 ? M.dark : M.snow, -w + ((i + 0.5) * w * 2) / 8, y - r * 0.26, 1.25);
      const s = new T.Shape();
      const k = w + 0.7;
      s.moveTo(-k, 0);
      s.lineTo(k, 0);
      s.lineTo(k, -4);
      s.bezierCurveTo(k, -6.4, k + 3.4, -5.6, k + 3.4, -7.4);
      s.bezierCurveTo(k + 3.4, -9.2, k, -9, 0, -8.6);
      s.bezierCurveTo(-k, -8.4, -k, -7, -k, -5);
      const sock = new T.ExtrudeGeometry(s, { depth: 1.8, bevelEnabled: true, bevelSize: 0.2, bevelThickness: 0.3, bevelSegments: 3 });
      sock.translate(0, 0, -0.9);
      this.sock = new T.Group();
      this.mesh(sock, M.red, 0, 0, 0, this.sock);
      this.mesh(new T.BoxGeometry(k * 2 + 0.9, 1.4, 2.8), M.snow, 0, 0, 0, this.sock);
      this.sock.position.set(0, y - 1.7, 0);
      this.world.add(this.sock);
    }
    // 산타의 선물 공장: 간판, 흐르는 전구, 썰매, 도는 톱니, 상품 칸
    buildPlinko() {
      const k = this.course.plinko;
      const M = this.mat;
      const high = k.top + 4;
      const mid = (a, b) => (a + b) / 2;
      this.back(0, mid(high, k.top - 6.8), k.hw * 2, high - k.top + 6.8, 0x5a3f9c);
      this.back(0, mid(k.top - 6.8, k.top - 13.4), k.hw * 2, 6.6, 0x8a3560);
      this.back(0, mid(k.top - 13.4, k.bottom), k.hw * 2, k.top - 13.4 - k.bottom, 0x27647f);
      for (const s of [-1, 1]) this.bar(s * k.hw, high, s * k.hw, k.bottom, 0.25, 2.2, M.candy);
      this.bar(-k.hw - 0.4, high + 0.2, k.hw + 0.4, high + 0.2, 0.35, 2.4, M.snow).castShadow = false; // 썰매가 그늘에 묻히지 않게
      this.bar(-k.hw - 0.4, k.bottom - 0.3, k.hw + 0.4, k.bottom - 0.3, 0.55, 2.6, M.wood);

      // 핀: 맞으면 켜지고 커진다
      const make = (kind, geo, mat) => {
        const list = k.pins.map((p, i) => [p, i]).filter(([p]) => p.kind === kind);
        const im = new T.InstancedMesh(geo, mat, list.length);
        im.castShadow = true;
        list.forEach(([p, i], n) => {
          this.pegAt[i] = { im, k: n, p, kick: 0 };
          im.setColorAt(n, this.tmp.c.set(kind === 'jelly' ? 0xffffff : PEG[(n + Math.round(-p.y)) % PEG.length]));
          this.placePin(this.pegAt[i]);
        });
        this.world.add(im);
      };
      this.pegAt = [];
      make('ornament', new T.SphereGeometry(1, 20, 16), new T.MeshStandardMaterial({ roughness: 0.3, metalness: 0.1, envMapIntensity: 0.5 }));
      make('jelly', new T.SphereGeometry(1, 26, 20), M.jelly);
      this.pegGlow = k.pins.map((p) => {
        const halo = this.mesh(new T.RingGeometry(1, 1.4, 28), new T.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), p.x, p.y, 0.3);
        halo.scale.setScalar(p.r);
        halo.castShadow = false;
        return halo;
      });

      // 테두리를 따라 흐르는 전구
      const spots = [];
      const rows = 22;
      for (let i = 0; i <= rows; i++) spots.push([-k.hw, lerp(k.bottom, high, i / rows)]);
      for (let i = 1; i < 14; i++) spots.push([lerp(-k.hw, k.hw, i / 14), high + 0.2]);
      for (let i = rows; i >= 0; i--) spots.push([k.hw, lerp(k.bottom, high, i / rows)]);
      this.chase = new T.InstancedMesh(new T.SphereGeometry(0.24, 12, 10), new T.MeshBasicMaterial({ toneMapped: false }), spots.length);
      spots.forEach((p, i) => this.chase.setMatrixAt(i, this.tmp.m.makeTranslation(p[0], p[1], 1.35)));
      this.chase.userData = { n: spots.length, tick: -1 };
      this.world.add(this.chase);

      // 간판
      const cv = document.createElement('canvas');
      cv.width = 1024;
      cv.height = 200;
      const g = cv.getContext('2d');
      g.fillStyle = '#d62839';
      g.beginPath();
      g.roundRect(6, 6, 1012, 188, 60);
      g.fill();
      g.lineWidth = 12;
      g.strokeStyle = '#ffd766';
      g.stroke();
      g.fillStyle = '#fffaf2';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '900 116px "Apple SD Gothic Neo","Malgun Gothic",sans-serif';
      g.fillText('산타의 선물 공장', 512, 106);
      const tex = new T.CanvasTexture(cv);
      tex.colorSpace = T.SRGBColorSpace;
      this.mesh(new T.PlaneGeometry(9.6, 1.875), new T.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false }), 0, high + 1.1, 1.4).castShadow = false;

      // 공장 톱니
      this.gears = [[-10.1, k.top - 3, 1.7, 1], [10.2, k.top - 9, 2, -1], [-10.4, k.top - 15, 2, -1], [10, k.top - 17.5, 1.5, 1]].map(([x, y, r, dir], n) => {
        const o = new T.Group();
        const mat = n % 2 ? M.gold : M.red;
        this.mesh(new T.CylinderGeometry(r, r, 0.6, 36).rotateX(PI / 2), mat, 0, 0, 0, o);
        for (let i = 0; i < 10; i++) {
          const tooth = this.mesh(new T.BoxGeometry(0.55, 0.5, 0.6), mat, (r + 0.18) * Math.cos((i / 10) * TAU), (r + 0.18) * Math.sin((i / 10) * TAU), 0, o);
          tooth.rotation.z = (i / 10) * TAU;
        }
        this.mesh(new T.CylinderGeometry(r * 0.45, r * 0.45, 0.7, 24).rotateX(PI / 2), M.snow, 0, 0, 0, o);
        o.position.set(x, y, -0.8);
        o.userData.spin = dir * (1.6 / r);
        this.world.add(o);
        return o;
      });

      // 공을 싣고 오가는 썰매
      const sl = (this.sleigh = new T.Group());
      this.mesh(new T.BoxGeometry(3.2, 0.6, 1.3), M.green, 0, 0, 0, sl);
      for (const z of [-0.6, 0.6]) this.bar(-1.8, -0.5, 1.8, -0.5, 0.07, 0.14, M.gold, sl, z);
      const rider = this.santa(0, 1, 1, 1);
      rider.removeFromParent();
      sl.add(rider);
      sl.position.set(0, k.sleighY, 0);
      this.world.add(sl);

      for (const x of k.dividers) {
        this.mesh(new T.CapsuleGeometry(0.1, k.lock - k.bottom - 0.2, 6, 10), M.snow, x, (k.lock + k.bottom) / 2, 0);
        this.mesh(new T.SphereGeometry(0.2, 14, 12), M.gold, x, k.lock, 0);
      }
      // 당첨된 칸을 덮는 문
      this.doors = Array.from({ length: k.slots }, (_, i) => {
        const o = new T.Group();
        this.bar(-k.slotW / 2 + 0.12, 0, k.slotW / 2 - 0.12, 0, 0.17, 1.9, M.candy, o);
        this.mesh(new T.SphereGeometry(0.26, 16, 12), M.gold, 0, 0.12, 0.95, o);
        o.position.set(-k.hw + (i + 0.5) * k.slotW, k.lock - 0.05, 0);
        o.userData = { shut: 0, hit: 0 };
        o.visible = false;
        this.world.add(o);
        return o;
      });
      this.slots = Array.from({ length: k.slots }, (_, i) => {
        const canvas = document.createElement('canvas');
        canvas.width = 256;
        canvas.height = 320;
        const map = new T.CanvasTexture(canvas);
        map.colorSpace = T.SRGBColorSpace;
        const box = this.mesh(new T.PlaneGeometry(k.slotW - 0.2, (k.slotW - 0.2) * 1.25), new T.MeshBasicMaterial({ map, toneMapped: false }), -k.hw + (i + 0.5) * k.slotW, (k.lock + k.bottom) / 2 - 0.1, -0.95);
        box.castShadow = false;
        return { cv: canvas, tex: map, box, text: null, flash: 0, won: null, bump: 0 };
      });
    }
    // 폭탄볼 네 가지: 금테 두른 볼, 사탕 소용돌이 볼, 골이 파인 볼, 각진 거울 볼
    bauble(k, r, g) {
      const M = this.mat;
      const make = (o) => new T.MeshStandardMaterial(Object.assign({ roughness: 0.18, metalness: 0.2, envMapIntensity: 1.1, emissive: 0xff3a1a, emissiveIntensity: 0 }, o));
      const band = (t, th) => { this.mesh(new T.TorusGeometry(r * Math.cos(t) + 0.02, th, 8, 48), M.gold, 0, r * Math.sin(t), 0, g).rotation.x = PI / 2; };
      if (k === 1) {
        const cv = document.createElement('canvas');
        cv.width = 512;
        cv.height = 256;
        const q = cv.getContext('2d');
        q.fillStyle = '#fff6ee';
        q.fillRect(0, 0, 512, 256);
        q.fillStyle = '#d9223f';
        for (let i = -4; i < 8; i++) {
          q.beginPath();
          q.moveTo(i * 64, 0);
          q.lineTo(i * 64 + 32, 0);
          q.lineTo(i * 64 + 32 + 128, 256);
          q.lineTo(i * 64 + 128, 256);
          q.fill();
        }
        const map = new T.CanvasTexture(cv);
        map.colorSpace = T.SRGBColorSpace;
        map.wrapS = T.RepeatWrapping;
        const skin = make({ map, metalness: 0 });
        this.mesh(new T.SphereGeometry(r, 40, 28), skin, 0, 0, 0, g);
        return skin;
      }
      if (k === 2) {
        const geo = new T.SphereGeometry(r, 72, 36);
        const p = geo.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const s = 0.93 + 0.07 * Math.abs(Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 5));
          p.setXYZ(i, p.getX(i) * s, p.getY(i), p.getZ(i) * s);
        }
        geo.computeVertexNormals();
        const skin = make({ color: 0x128a54 });
        this.mesh(geo, skin, 0, 0, 0, g);
        this.mesh(new T.ConeGeometry(0.22, 0.6, 14), M.gold, 0, -r - 0.2, 0, g).rotation.x = PI;
        this.mesh(new T.SphereGeometry(0.17, 14, 10), M.gold, 0, -r - 0.05, 0, g);
        return skin;
      }
      if (k === 3) {
        const skin = make({ color: 0x4a7dff, metalness: 0.55, roughness: 0.12, flatShading: true });
        this.mesh(new T.IcosahedronGeometry(r, 3), skin, 0, 0, 0, g);
        band(0.75, 0.05);
        band(-0.75, 0.05);
        return skin;
      }
      const skin = make({ color: 0xd9223f });
      this.mesh(new T.SphereGeometry(r, 36, 26), skin, 0, 0, 0, g);
      for (const t of [-0.36, 0.36]) band(t, 0.07);
      for (let i = 0; i < 12; i++) for (const t of [-0.72, 0.72]) this.mesh(new T.SphereGeometry(0.08, 8, 6), M.snow, r * Math.cos(t) * Math.sin((i * PI) / 6), r * Math.sin(t), r * Math.cos(t) * Math.cos((i * PI) / 6), g);
      return skin;
    }
    blast(k, x, y) {
      const w = this.waves.reduce((a, b) => (b.age > a.age ? b : a));
      w.age = 0;
      w.reach = k < 0 ? 3.2 : 5;
      w.m.position.set(x, y, 1.4);
      if (k >= 0) this.bombs[k].size = 0;
    }
    updateBombs(dt) {
      this.bombs.forEach((o, k) => {
        const b = this.race.bombs[k];
        const on = b.left > 0 && b.push <= 0 && b.rest < 0.5; // 닿을 수 있게 되기 직전에 부푼다
        o.size = on ? Math.min(1, o.size + dt * 3) : 0;
        o.g.visible = o.size > 0;
        o.g.scale.setScalar(Math.max(0.01, o.size * (1 + Math.sin(this.time * (4 + (o.lives - b.left) * 4)) * 0.02 * (o.lives + 1 - b.left))));
        o.g.rotation.z = Math.sin(this.time * 1.7 + k) * 0.08;
        o.skin.emissiveIntensity = (o.lives - b.left) * 0.28; // 남은 횟수가 적을수록 달아오른다
        o.stars.forEach((s, i) => { s.visible = i < b.left; });
      });
      for (const o of this.waves) {
        o.age += dt;
        const p = Math.min(1, o.age / 0.6);
        o.m.visible = p < 1;
        o.m.scale.setScalar(1.2 + o.reach * (1 - (1 - p) ** 2));
        o.m.material.opacity = 0.9 * (1 - p);
      }
    }
    kickPeg(i) {
      const o = this.pegAt && this.pegAt[i];
      if (!o) return;
      o.kick = 1;
      this.kicked.add(o);
      this.pegGlow[i].material.opacity = o.p.kind === 'jelly' ? 0.6 : 1;
    }
    updatePlinko(dt, sleigh) {
      const r = this.race;
      const k = this.course.plinko;
      const p = r.plinko;
      const live = r.phase === 'plinko' ? p.live : [];
      const deep = live.reduce((d, i) => Math.max(d, (k.top - r.y[i]) / (k.top - k.lock)), 0);
      this.pegGlow.forEach((m, i) => {
        if (!m.material.opacity) return;
        m.material.opacity = Math.max(0, m.material.opacity - dt * 2.6);
        m.scale.setScalar(k.pins[i].r * (1 + (1 - m.material.opacity) * 0.9));
      });
      for (const g of this.gears) g.rotation.z += g.userData.spin * dt * (1 + deep * 2);
      // 공이 내려올수록 전구가 빨리 흐르고, 당첨되면 한꺼번에 번쩍인다.
      const flash = this.slots.some((s) => s.flash > 0);
      this.chaseT = (this.chaseT || 0) + dt * (flash ? 16 : 6 + deep * 12);
      const u = this.chase.userData;
      const tick = Math.floor(this.chaseT);
      if (u.tick !== tick) {
        u.tick = tick;
        for (let i = 0; i < u.n; i++) {
          const on = flash ? tick % 2 === 0 : (i + tick) % 5 < 2;
          this.chase.setColorAt(i, this.tmp.c.set(PEG[(flash ? i + tick : i) % PEG.length]).multiplyScalar(on ? 1.5 : 0.35));
        }
        this.chase.instanceColor.needsUpdate = true;
      }
      this.sleigh.position.x = sleigh;
      this.sleigh.rotation.z = Math.sin(this.time * 3) * 0.05;
      this.doors.forEach((o, i) => {
        const u = o.userData;
        u.shut = Math.max(0, Math.min(1, u.shut + (p.closed.includes(i) ? dt : -dt) * 6));
        u.hit = Math.max(0, u.hit - dt * 4);
        o.visible = u.shut > 0;
        o.scale.x = Math.max(0.01, u.shut);
        o.position.y = k.lock - 0.05 + Math.sin(u.hit * PI) * 0.35;
      });
      // 지금 공 아래에 있는 칸을 밝힌다.
      const under = new Set(live.map((i) => Math.floor((r.x[i] + k.hw) / k.slotW)));
      this.slots.forEach((s, i) => {
        s.flash = Math.max(0, s.flash - dt);
        const text = p.labels[i] || ((p.closed.includes(i) || !p.left.length) && s.won) || ''; // 다 나간 뒤에는 당첨된 칸만 남긴다
        if (text !== s.text) s.bump = 1;
        s.bump = Math.max(0, s.bump - dt * 5);
        this.paintSlot(s, text, s.flash > 0 ? 2 : p.closed.includes(i) ? 3 : under.has(i) ? 1 : 0);
        s.box.scale.setScalar(1 + (s.flash > 0 ? Math.sin(s.flash * 14) * 0.07 + 0.07 : 0) - s.bump * 0.12);
      });
    }
    paintSlot(s, text, won) {
      if (s.text === text && s.wonText === won) return;
      s.text = text;
      s.wonText = won;
      const g = s.cv.getContext('2d');
      // 상품마다 포장지가 다르다. won: 0 평소, 1 공이 위에 있음, 2 결과가 나온 칸
      const miss = text === '꽝';
      const n = Math.max(0, this.race.prizes.findIndex((q) => q.name === text)) % GIFT.length;
      const [paper, ribbon] = miss ? ['#4b5a86', '#c9d8f5'] : text ? GIFT[n] : ['#39406e', '#39406e'];
      const disc = (x, y, r) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
      g.fillStyle = paper;
      g.fillRect(0, 0, 256, 320);
      g.fillStyle = 'rgba(255,255,255,0.17)';
      if (miss) for (let k = 0; k < 14; k++) disc((k * 83) % 256, 90 + ((k * 57) % 220), 4 + (k % 3) * 3);
      else if (n % 3 === 0) for (let k = -6; k < 6; k++) { g.beginPath(); g.moveTo(k * 56, 320); g.lineTo(k * 56 + 26, 320); g.lineTo(k * 56 + 346, 0); g.lineTo(k * 56 + 320, 0); g.fill(); }
      else if (n % 3 === 1) for (let y = 0; y < 7; y++) for (let x = 0; x < 5; x++) disc(x * 58 + (y % 2 ? 40 : 12), y * 48 + 22, 12);
      else for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { g.save(); g.translate(x * 74 + (y % 2 ? 50 : 16), y * 84 + 40); g.beginPath(); for (let k = 0; k < 10; k++) g.lineTo((k % 2 ? 8 : 19) * Math.sin((k * PI) / 5), -(k % 2 ? 8 : 19) * Math.cos((k * PI) / 5)); g.fill(); g.restore(); }
      const shade = g.createLinearGradient(0, 0, 0, 320);
      shade.addColorStop(0, 'rgba(255,255,255,0.22)');
      shade.addColorStop(0.5, 'rgba(0,0,0,0)');
      shade.addColorStop(1, 'rgba(0,0,0,0.38)');
      g.fillStyle = shade;
      g.fillRect(0, 0, 256, 320);
      if (text) {
        // 뚜껑과 리본. 꽝은 리본 대신 눈이 쌓여 있다.
        g.fillStyle = ribbon;
        if (miss) for (let x = 0; x <= 256; x += 32) disc(x, 14, 30);
        else {
          g.fillRect(0, 62, 256, 14);
          for (const side of [-1, 1]) { g.beginPath(); g.ellipse(128 + side * 36, 32, 36, 19, side * -0.35, 0, 7); g.fill(); }
          disc(128, 38, 15);
        }
      }
      if (won === 1 || won === 2) {
        g.lineWidth = 20;
        g.strokeStyle = won === 2 && !miss ? '#ffffff' : '#ffd766';
        g.strokeRect(10, 10, 236, 300);
      }
      g.fillStyle = miss ? '#dfe9ff' : '#ffffff';
      g.strokeStyle = 'rgba(20,10,40,0.75)';
      g.lineJoin = 'round';
      // 띄어쓰기에서 줄을 바꾸고, 한 줄보다 긴 낱말만 자른다.
      const words = (text || '').split(' ').filter(Boolean);
      const per = Math.max(4, Math.min(7, ...[Math.max(0, ...words.map((v) => [...v].length))]));
      const lines = [];
      for (const word of words) {
        const chars = [...word];
        const prev = lines[lines.length - 1];
        if (prev !== undefined && [...prev].length + 1 + chars.length <= per) lines[lines.length - 1] += ` ${word}`;
        else while (chars.length) lines.push(chars.splice(0, per).join(''));
      }
      if (lines.length > 4) lines[3] = `${lines[3].slice(0, -1)}…`;
      lines.length = Math.min(lines.length, 4);
      const size = miss ? 104 : Math.min(66, 226 / per, 192 / lines.length);
      g.font = `800 ${size}px "Apple SD Gothic Neo","Malgun Gothic",sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 11;
      lines.forEach((l, i) => {
        const y = 196 + (i - (lines.length - 1) / 2) * size * 1.12;
        g.strokeText(l, 128, y);
        g.fillText(l, 128, y);
      });
      if (won === 3) {
        // 막힌 칸은 어둡게 죽이고 띠를 둘러 끝난 칸임을 알린다.
        g.fillStyle = 'rgba(12,16,40,0.6)';
        g.fillRect(0, 0, 256, 320);
        g.fillStyle = '#ffd766';
        g.fillRect(0, 8, 256, 74);
        g.fillStyle = '#5a1020';
        g.font = '900 58px "Apple SD Gothic Neo","Malgun Gothic",sans-serif';
        g.fillText('당첨', 128, 47);
      }
      s.tex.needsUpdate = true;
    }

    /* ── 공 ──────────────────────────────────────────────── */
    buildBalls(race, people) {
      const mat = new T.MeshStandardMaterial({ roughness: 0.22, metalness: 0.12, envMapIntensity: 1.1 });
      const im = (this.balls = new T.InstancedMesh(new T.SphereGeometry(1, 20, 14), mat, race.n));
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      this.colors = people.map((p) => new T.Color(p.color));
      for (let i = 0; i < race.n; i++) im.setColorAt(i, this.colors[race.owner[i]]);
      this.world.add(im);
      this.shown = new Uint8Array(race.n).fill(9);
      // 결선권 공을 감싸는 금색 고리
      this.rings = new T.InstancedMesh(new T.TorusGeometry(1.32, 0.13, 8, 28), new T.MeshBasicMaterial({ color: 0xffdf5e, toneMapped: false }), 24);
      this.rings.frustumCulled = false;
      this.rings.count = 0;
      this.world.add(this.rings);
      this.scaleOf = new Float32Array(race.n).fill(1);
    }

    // 매 스텝 직전에 불러 이전 자세를 남긴다. 슬로모션에서도 화면이 끊기지 않게 두 자세 사이를 보간한다.
    snapshot() {
      const r = this.race;
      if (!this.prev) this.prev = { x: new Float64Array(r.n), y: new Float64Array(r.n), dev: [] };
      this.prev.x.set(r.x);
      this.prev.y.set(r.y);
      this.prev.dev = this.poses();
      this.prevProps = new Map([...r.balloons, ...r.gifts, ...r.runners].map((o) => [o.id, [o.x, o.y, o.a || 0]]));
    }
    poses() {
      const r = this.race;
      return [...r.mixers.map((m) => m.angle), ...r.stars.map((s) => s.angle), r.rotor.angle, ...r.slats.map((s) => s.angle), r.final.angle, r.cane ? r.cane.x : 0, ...r.plinkoStars.map((q) => q.angle), r.plinko.sleigh];
    }
    syncDevices(k) {
      const r = this.race;
      const now = this.poses();
      const was = this.prev.dev;
      let i = 0;
      const next = () => {
        const v = lerp(was[i], now[i], k);
        i++;
        return v;
      };
      for (const m of this.mixers) m.rotation.z = next();
      for (const s of this.stars) s.rotation.z = next();
      this.rotor.rotation.z = next();
      for (const s of this.slats) s.rotation.z = next();
      const dev = next();
      const cane = next();
      for (const m of this.plinkoStars) m.rotation.z = next();
      this.sleighX = lerp(was[was.length - 1], now[now.length - 1], k);
      if (this.device) {
        this.device.rotation.z = dev;
        this.rails.forEach((pair, level) => pair.forEach((m) => (m.visible = r.final.rail === level && r.finalType === 'ship')));
        this.rim.forEach((m, j) => (m.visible = !r.final.holes[j]));
        this.paddles.forEach((m, j) => (m.visible = r.paddles[j].isEnabled()));
      }
      if (this.sweeper) this.sweeper.position.set(cane, this.course.Y.funnel - 1, 0);
    }
    syncProps(k, dt) {
      const r = this.race;
      const seen = new Set();
      const put = (o, make, z) => {
        seen.add(o.id);
        let m = this.props.get(o.id);
        if (!m) {
          m = make();
          this.world.add(m);
          this.props.set(o.id, m);
        }
        const p = this.prevProps.get(o.id) || [o.x, o.y, o.a || 0];
        m.position.set(lerp(p[0], o.x, k), lerp(p[1], o.y, k), z);
        return [m, lerp(p[2], o.a || 0, k)];
      };
      for (const b of r.balloons) {
        const [m] = put(b, () => {
          const g = new T.Group();
          this.mesh(new T.SphereGeometry(b.r, 24, 18), this.mat.balloon[b.hue], 0, 0, 0, g).scale.y = 1.14;
          this.mesh(new T.ConeGeometry(0.16, 0.22, 10), this.mat.balloon[b.hue], 0, -b.r * 1.14 - 0.06, 0, g);
          this.mesh(new T.CylinderGeometry(0.025, 0.025, 1.3, 5), this.mat.snow, 0, -b.r * 1.14 - 0.8, 0, g);
          g.children.forEach((q) => (q.castShadow = false)); // 앞에 떠 있어 짙은 그림자가 공을 가린다
          return g;
        }, 0);
        // 다른 기믹보다 앞에 띄우되, 화면에서 보이는 자리와 크기는 판정과 같게 카메라 쪽으로 당긴다.
        const near = BALLOON_Z / this.camera.position.z;
        m.position.lerp(this.camera.position, near);
        m.scale.setScalar(1 - near);
        m.rotation.z = Math.sin(this.time * 2 + b.id) * 0.12;
      }
      for (const g of r.gifts) {
        const [m, a] = put(g, () => {
          if (g.bomb) {
            const b = new T.Group();
            b.userData.skin = this.bauble(0, g.size, b);
            this.mesh(new T.CylinderGeometry(0.16, 0.2, 0.2, 12), this.mat.gold, 0, g.size + 0.06, 0, b);
            return b;
          }
          const q = this.mesh(new T.BoxGeometry(g.size * 2, g.size * 2, g.size * 2), this.mat.gifts[g.hue]);
          return q;
        }, 0);
        m.rotation.z = a;
        if (g.bomb) m.userData.skin.emissiveIntensity = 0.45 + 0.35 * Math.sin(this.time * 16); // 곧 터진다는 깜빡임
      }
      for (const s of r.runners) put(s, () => this.miniSanta(Math.sign(s.v)), 0);
      for (const [id, m] of this.props) {
        if (seen.has(id)) continue;
        this.dispose(m);
        this.props.delete(id);
      }
      this.bigSantas.forEach((s, n) => {
        const u = s.userData;
        u.swing = Math.max(0, u.swing - dt * 2.6);
        u.arm.rotation.z = u.side * (0.5 + Math.sin(u.swing * PI) * 1.5);
        s.position.y = this.course.santas[n].y + Math.abs(Math.sin(this.time * 2.4 + n)) * 0.12;
      });
    }
    throwArm(k) {
      const s = this.bigSantas[k];
      if (s) s.userData.swing = 1;
    }
    ballPos(i, k) {
      const r = this.race;
      // 순간 이동(구제)한 공은 보간하지 않는다.
      const far = Math.abs(r.x[i] - this.prev.x[i]) + Math.abs(r.y[i] - this.prev.y[i]) > 3;
      return far ? [r.x[i], r.y[i]] : [lerp(this.prev.x[i], r.x[i], k), lerp(this.prev.y[i], r.y[i], k)];
    }
    syncBalls(k, focus) {
      const r = this.race;
      const S = XP.sim;
      const { m, q, v, s, c, e } = this.tmp;
      const base = r.r;
      for (let i = 0; i < r.n; i++) {
        const st = r.state[i];
        const gone = st === S.OUT || (st === S.GOAL && !(r.phase === 'done' && this.showGoal && this.showGoal.has(i)));
        const target = gone ? 0 : st === S.POCKET || st === S.GOAL ? r.ballR || base : base;
        this.scaleOf[i] = target;
        const [x, y] = this.ballPos(i, k);
        m.compose(v.set(x, y, 0), q.setFromEuler(e.set(0.3, 0.4, r.a[i])), s.setScalar(target || 1e-4));
        this.balls.setMatrixAt(i, m);
        if (this.shown[i] !== st) {
          this.shown[i] = st;
          c.copy(this.colors[r.owner[i]]);
          if (st === S.GHOST) c.lerp(new T.Color(0x9fb0cc), 0.75);
          this.balls.setColorAt(i, c);
          this.balls.instanceColor.needsUpdate = true;
        }
      }
      this.balls.instanceMatrix.needsUpdate = true;
      let n = 0;
      for (const i of focus) {
        if (n >= 24 || !this.scaleOf[i]) continue;
        const [x, y] = this.ballPos(i, k);
        const f = this.scaleOf[i] * (1 + Math.sin(this.time * 7) * 0.05);
        this.rings.setMatrixAt(n++, m.makeScale(f, f, f).setPosition(x, y, 0.1));
      }
      this.rings.count = n;
      this.rings.instanceMatrix.needsUpdate = true;
    }

    /* ── 눈가루·색종이 ───────────────────────────────────── */
    makeParticles() {
      const g = new T.BufferGeometry();
      this.pt = { x: new Float32Array(PARTICLES * 3), v: new Float32Array(PARTICLES * 3), c: new Float32Array(PARTICLES * 3), s: new Float32Array(PARTICLES), life: new Float32Array(PARTICLES), max: new Float32Array(PARTICLES), g: new Float32Array(PARTICLES), at: 0 };
      g.setAttribute('position', new T.BufferAttribute(this.pt.x, 3));
      g.setAttribute('color', new T.BufferAttribute(this.pt.c, 3));
      g.setAttribute('size', new T.BufferAttribute(this.pt.s, 1));
      const mat = new T.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { px: { value: 1 } },
        vertexShader: 'attribute float size; attribute vec3 color; varying vec3 vc; uniform float px; void main(){ vc=color; vec4 p=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*p; gl_PointSize=size*px/-p.z; }',
        fragmentShader: 'varying vec3 vc; void main(){ float d=length(gl_PointCoord-.5); if(d>.5) discard; gl_FragColor=vec4(vc, smoothstep(.5,.32,d)); }',
      });
      this.ptMesh = new T.Points(g, mat);
      this.ptMesh.frustumCulled = false;
      this.scene.add(this.ptMesh);
    }
    spark(x, y, color, o) {
      const p = this.pt;
      const i = p.at;
      p.at = (p.at + 1) % PARTICLES;
      const a = rand(0, TAU), v = rand(0.3, 1) * (o.speed || 5);
      p.x.set([x, y, rand(0.3, 1.6)], i * 3);
      p.v.set([Math.cos(a) * v + (o.vx || 0), Math.sin(a) * v + (o.vy || 0), rand(0, 2)], i * 3);
      this.tmp.c.set(color);
      p.c.set([this.tmp.c.r, this.tmp.c.g, this.tmp.c.b], i * 3);
      p.max[i] = p.life[i] = rand(0.5, 1) * (o.life || 0.8);
      p.s[i] = (o.size || 0.22) * rand(0.6, 1.3);
      p.g[i] = o.gravity === undefined ? 8 : o.gravity;
    }
    burst(x, y, colors, count, o) {
      for (let i = 0; i < count; i++) this.spark(x, y, colors[i % colors.length], o || {});
    }
    confetti(x, y, spread) {
      for (let i = 0; i < 5; i++) this.spark(x + rand(-spread, spread), y + rand(0, 2), [0xff4d62, 0xffd24a, 0x4fdc93, 0x6cc4ff, 0xffffff][i % 5], { speed: 2, life: 2.6, size: 0.3, gravity: 3 });
    }
    updateParticles(dt) {
      const p = this.pt;
      const g = this.ptMesh.geometry;
      for (let i = 0; i < PARTICLES; i++) {
        if (p.life[i] <= 0) {
          p.s[i] = 0;
          continue;
        }
        p.life[i] -= dt;
        p.v[i * 3 + 1] -= p.g[i] * dt;
        for (let k = 0; k < 3; k++) p.x[i * 3 + k] += p.v[i * 3 + k] * dt;
        if (p.life[i] < 0.25) p.s[i] *= 0.88;
      }
      g.attributes.position.needsUpdate = g.attributes.color.needsUpdate = g.attributes.size.needsUpdate = true;
    }
    // 카메라를 따라다니며 내리는 눈
    makeSnow() {
      const N = 260;
      const g = new T.BufferGeometry();
      this.snowSeed = Array.from({ length: N }, () => [rand(-30, 30), rand(0, 50), rand(-0.6, 9), rand(0.9, 2.2), rand(0, 6)]);
      g.setAttribute('position', new T.BufferAttribute(new Float32Array(N * 3), 3));
      this.snow = new T.Points(g, new T.PointsMaterial({ color: 0xffffff, size: 0.24, transparent: true, opacity: 0.75, depthWrite: false }));
      this.snow.frustumCulled = false;
      this.scene.add(this.snow);
    }
    updateSnow() {
      const a = this.snow.geometry.attributes.position;
      const cy = this.camera.position.y;
      this.snowSeed.forEach((s, i) => {
        const y = ((((s[1] - this.time * s[3] - cy) % 50) + 50) % 50) + cy - 25;
        a.setXYZ(i, s[0] + Math.sin(this.time * 0.7 + s[4]) * 0.8, y, s[2]);
      });
      a.needsUpdate = true;
    }

    /* ── 그리기 ──────────────────────────────────────────── */
    resize(w, h) {
      this.w = w;
      this.h = h;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.gl.setPixelRatio(dpr);
      this.gl.setSize(w, h, false);
      this.camera.aspect = w / h;
      // 미니맵과 명단이 가리는 만큼 판을 옆으로 옮겨, 남은 자리 한가운데에 둔다.
      const { l, r } = this.pad;
      this.free = Math.max(0.3, (w - l - r) / w);
      this.camera.setViewOffset(w, h, (r - l) / 2, 0, w, h);
      this.camera.updateProjectionMatrix();
      this.ptMesh.material.uniforms.px.value = (h * dpr) / (2 * Math.tan((this.camera.fov * PI) / 360));
    }
    // 가로 w, 세로 h 월드 크기가 다 들어오는 카메라 거리
    // 거리 1 에서 보이는 세로 절반
    get half() {
      return Math.tan((this.camera.fov * PI) / 360);
    }
    distance(w, h) {
      const t = Math.tan((this.camera.fov * PI) / 360);
      return Math.max(h / 2 / t, w / 2 / (t * this.camera.aspect * this.free));
    }
    frame(dt, k, look, focus) {
      this.time += dt;
      this.syncDevices(k);
      this.syncProps(k, dt);
      this.syncBalls(k, focus);
      for (const o of this.kicked) {
        o.kick = Math.max(0, o.kick - dt * 6);
        this.placePin(o);
        if (!o.kick) this.kicked.delete(o);
      }
      this.oven.material.opacity = 0.28 + Math.sin(this.time * 5) * 0.08 + Math.sin(this.time * 13) * 0.05;
      const tick = Math.floor(this.time * 2.5);
      if (this.bulbs.tick !== tick) {
        this.bulbs.tick = tick;
        for (let i = 0; i < this.bulbs.n; i++) this.bulbs.im.setColorAt(i, this.tmp.c.copy(this.bulbs.palette[i % 4]).multiplyScalar((i + tick) % 4 ? 0.75 : 1.5));
        this.bulbs.im.instanceColor.needsUpdate = true;
      }
      if (this.water) {
        this.water.forEach((m, j) => {
          const a = m.geometry.attributes.position;
          for (let i = 0; i <= 60; i++) a.setY(i, m.userData.base[i * 3 + 1] + Math.sin(this.time * 1.8 + i * 0.35 + j * 2) * 0.16);
          a.needsUpdate = true;
        });
      }
      if (this.pocketOpen !== undefined && this.floor) {
        this.pocketOpen = Math.min(1, this.pocketOpen + dt * 2);
        this.floor.children[0].position.x = -this.course.pocket.hw * (0.5 + this.pocketOpen);
        this.floor.children[1].position.x = this.course.pocket.hw * (0.5 + this.pocketOpen);
        this.floor.children.forEach((m) => (m.visible = this.pocketOpen < 1));
      }
      if (this.lid && this.lid.visible) this.lid.position.x *= Math.exp(-dt * 14);
      if (this.bombs && this.race) this.updateBombs(dt);
      if (this.gingers && this.race) this.updateGingers(dt);
      if (this.slots) this.updatePlinko(dt, this.sleighX || 0);
      if (this.hero) {
        const h = this.hero;
        h.t += dt;
        const p = Math.min(1, h.t / 1.1);
        const grow = 1 - (1 - p) ** 3;
        h.g.scale.setScalar(lerp(h.from, 1.55, grow) * (1 + Math.sin(h.t * 5) * 0.025));
        h.rays.rotation.z = h.t * 0.25;
        h.rays.material.opacity = 0.32 * p;
        h.crown.scale.setScalar(Math.max(0.001, Math.min(1, (h.t - 0.5) * 2.5)));
        h.g.children[0].rotation.y = h.t;
      }
      this.updateParticles(dt);
      this.updateSnow();
      const cam = this.camera;
      cam.position.set(look.x + look.sx, look.y + 1.2 + look.d * 0.05 + look.sy, look.d);
      cam.lookAt(look.x + look.sx, look.y + look.sy, 0);
      cam.updateMatrixWorld();
      this.sun.position.set(look.x - 9, look.y + 22, 30);
      this.sun.target.position.set(look.x, look.y, 0);
      this.gl.render(this.scene, cam);
    }
    // 우승 공: 왕관을 쓰고 빛줄기와 함께 커진다.
    setHero(x, y, color, from) {
      const g = new T.Group();
      this.mesh(new T.SphereGeometry(1, 40, 30), new T.MeshStandardMaterial({ color: new T.Color(color), roughness: 0.16, metalness: 0.15, envMapIntensity: 1.3 }), 0, 0, 0, g);
      const crown = new T.Group();
      this.mesh(new T.CylinderGeometry(0.62, 0.56, 0.3, 28), this.mat.gold, 0, 0, 0, crown);
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * TAU;
        this.mesh(new T.ConeGeometry(0.17, 0.5, 10), this.mat.gold, 0.55 * Math.cos(a), 0.36, 0.55 * Math.sin(a), crown);
        this.mesh(new T.SphereGeometry(0.09, 10, 8), this.mat.red, 0.55 * Math.cos(a), 0.64, 0.55 * Math.sin(a), crown);
      }
      crown.position.set(0, 1.02, 0);
      crown.rotation.x = 0.25;
      g.add(crown);
      const ray = new T.Shape();
      for (let k = 0; k < 32; k++) {
        const a = (k / 32) * TAU, r = k % 2 ? 14 : 1.2;
        ray[k ? 'lineTo' : 'moveTo'](r * Math.cos(a), r * Math.sin(a));
      }
      const rays = new T.Mesh(new T.ShapeGeometry(ray), new T.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.32, depthWrite: false }));
      rays.position.z = -0.7;
      g.add(rays);
      g.position.set(x, y, 3);
      this.world.add(g);
      this.hero = { g, rays, crown, x, y, from, t: 0 };
      this.spot.position.set(x, y + 3, 7);
      this.spot.intensity = 60;
    }
    // 월드 좌표 → 화면 픽셀
    project(x, y) {
      const v = this.tmp.v.set(x, y, 0).project(this.camera);
      return [((v.x + 1) / 2) * this.w, ((1 - v.y) / 2) * this.h];
    }
    dispose(o) {
      o.traverse((m) => {
        if (m.geometry) m.geometry.dispose();
        if (m.isInstancedMesh) m.dispose();
      });
      o.removeFromParent();
    }
    clear() {
      for (const o of [...this.world.children]) this.dispose(o);
      this.pt.life.fill(0);
      this.device = this.water = this.lid = this.floor = this.sweeper = this.slots = this.doors = this.pegAt = this.sock = this.pocket = this.showGoal = undefined;
      this.pocketOpen = undefined;
      this.hero = null;
      this.spot.intensity = 0;
    }
  }
  const clampAbs = (x, a) => Math.max(-a, Math.min(a, x));

  XP.View = View;
  XP.COLOR = COLOR;
  XP.BALLOON = BALLOON;
})();
