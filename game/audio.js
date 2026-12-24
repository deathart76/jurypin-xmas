// 효과음은 묶음(bundle.js)에서 풀어 쓰고, 배경음은 파일을 바로 재생한다.
(function () {
  'use strict';
  const XP = (window.XP = window.XP || {});
  const GAP = { pin: 0.045, bump: 0.08, pop: 0.06, boom: 0.12, throw: 0.15, splash: 0.1, enter: 0.05, hoho: 2 };
  const KEY = 'jurypin-christmas:mute';
  let ctx = null;
  let master = null;
  let music = null;
  const buffers = {};
  const last = {};
  let muted = false;
  try {
    muted = localStorage.getItem(KEY) === '1';
  } catch (error) {
    // 저장소를 못 쓰는 환경에서는 소리를 켠 채 시작한다.
  }

  // 브라우저는 사용자가 누른 뒤에만 소리를 허용한다.
  async function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    ctx = new Ctx();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(ctx.destination);
    await Promise.all(Object.entries(XP.assets.sounds).map(async ([name, text]) => {
      const raw = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
      buffers[name] = await ctx.decodeAudioData(raw.buffer);
    }));
  }
  function play(name, vol, rate) {
    if (!ctx || muted || !buffers[name]) return;
    const now = ctx.currentTime;
    if (last[name] !== undefined && now - last[name] < (GAP[name] || 0.03)) return;
    last[name] = now;
    const s = ctx.createBufferSource();
    const g = ctx.createGain();
    s.buffer = buffers[name];
    s.playbackRate.value = rate || 1;
    g.gain.value = vol === undefined ? 0.6 : vol;
    s.connect(g).connect(master);
    s.start();
  }
  function startMusic() {
    if (!music) {
      music = new Audio('assets/music.wav');
      music.loop = true;
      music.preservesPitch = true;
    }
    music.volume = 0.3;
    music.playbackRate = 1;
    music.muted = muted;
    music.currentTime = 0;
    music.play().catch(() => {}); // 자동 재생이 막혀도 게임은 그대로 진행한다
  }
  const mood = (rate, vol) => {
    if (!music) return;
    music.playbackRate = rate;
    music.volume = vol;
  };
  const stopMusic = () => music && music.pause();
  function setMuted(v) {
    muted = v;
    if (master) master.gain.value = v ? 0 : 0.8;
    if (music) music.muted = v;
    try {
      localStorage.setItem(KEY, v ? '1' : '0');
    } catch (error) {
      // 저장하지 못해도 이번 화면에서는 적용된다.
    }
  }
  XP.audio = { unlock, play, startMusic, mood, stopMusic, setMuted, isMuted: () => muted };
})();
