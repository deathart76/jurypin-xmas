// 그림 에셋(SVG) 생성. 고정 시드 난수를 써서 언제 실행해도 같은 파일이 나온다.
import { writeFileSync } from 'node:fs';

let state = 20261225;
const rnd = () => {
  state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return state / 4294967296;
};
const pick = (list) => list[Math.floor(rnd() * list.length)];
const n = (v) => Math.round(v * 10) / 10;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const circle = (x, y, r, fill, extra = '') => `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${fill}" ${extra}/>`;
const rect = (x, y, w, h, fill, extra = '') => `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}" ${extra}/>`;
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const grad = (id, stops, attr = 'x2="0" y2="1"') => `<linearGradient id="${id}" ${attr}>${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</linearGradient>`;
const radial = (id, stops, attr = '') => `<radialGradient id="${id}" ${attr}>${stops.map(([o, c, a = 1]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join('')}</radialGradient>`;

function flake(x, y, r, color, width, opacity = 1) {
  let d = '';
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 + 0.26;
    const p = (rad, off) => `${n(x + rad * Math.cos(a + off))} ${n(y + rad * Math.sin(a + off))}`;
    d += `M${n(x)} ${n(y)}L${p(r, 0)}M${p(r * 0.55, 0)}L${p(r * 0.82, 0.32)}M${p(r * 0.55, 0)}L${p(r * 0.82, -0.32)}`;
  }
  return `<path d="${d}" stroke="${color}" stroke-width="${width}" stroke-linecap="round" fill="none" opacity="${opacity}"/>`;
}

function pine(x, y, s, dark, snow) {
  let out = rect(x - 5 * s, y - 14 * s, 10 * s, 16 * s, '#5b3a2b');
  for (let k = 0; k < 3; k++) {
    const w = (46 - k * 11) * s, top = y - (52 + k * 26) * s, base = y - (10 + k * 27) * s;
    out += path(`M${n(x)} ${n(top)}Q${n(x + w * 0.42)} ${n(base - 14 * s)} ${n(x + w)} ${n(base)}Q${n(x)} ${n(base + 9 * s)} ${n(x - w)} ${n(base)}Q${n(x - w * 0.42)} ${n(base - 14 * s)} ${n(x)} ${n(top)}Z`, dark);
    out += path(`M${n(x)} ${n(top)}Q${n(x + w * 0.3)} ${n(base - 20 * s)} ${n(x + w * 0.62)} ${n(base - 9 * s)}Q${n(x + w * 0.3)} ${n(base - 12 * s)} ${n(x + w * 0.14)} ${n(base - 5 * s)}Q${n(x - w * 0.2)} ${n(base - 14 * s)} ${n(x - w * 0.6)} ${n(base - 9 * s)}Q${n(x - w * 0.3)} ${n(base - 20 * s)} ${n(x)} ${n(top)}Z`, snow);
  }
  return out;
}

function house(x, y, s, wall, roof) {
  const w = 74 * s, h = 50 * s;
  let out = rect(x + w * 0.62, y - h - 44 * s, 13 * s, 30 * s, '#8a4b3a') + rect(x + w * 0.6, y - h - 48 * s, 17 * s, 7 * s, '#fff', `rx="${3 * s}"`);
  out += rect(x, y - h, w, h, wall);
  out += path(`M${n(x - 9 * s)} ${n(y - h + 3 * s)}L${n(x + w / 2)} ${n(y - h - 40 * s)}L${n(x + w + 9 * s)} ${n(y - h + 3 * s)}Z`, roof);
  out += path(`M${n(x - 12 * s)} ${n(y - h + 5 * s)}L${n(x + w / 2)} ${n(y - h - 46 * s)}L${n(x + w + 12 * s)} ${n(y - h + 5 * s)}Q${n(x + w + 4 * s)} ${n(y - h + 10 * s)} ${n(x + w - 5 * s)} ${n(y - h - 2 * s)}L${n(x + w / 2)} ${n(y - h - 30 * s)}L${n(x + 6 * s)} ${n(y - h - 2 * s)}Q${n(x - 4 * s)} ${n(y - h + 11 * s)} ${n(x - 12 * s)} ${n(y - h + 5 * s)}Z`, '#f8fbff');
  for (const k of [0.16, 0.6]) {
    out += rect(x + w * k, y - h * 0.72, w * 0.24, h * 0.36, '#ffd97a', `rx="${2 * s}"`);
    out += path(`M${n(x + w * (k + 0.12))} ${n(y - h * 0.72)}v${n(h * 0.36)}M${n(x + w * k)} ${n(y - h * 0.54)}h${n(w * 0.24)}`, 'none', `stroke="${roof}" stroke-width="${n(2 * s)}"`);
  }
  out += path(`M${n(x + w * 0.42)} ${n(y)}v${n(-h * 0.3)}q${n(w * 0.08)} ${n(-h * 0.2)} ${n(w * 0.16)} 0v${n(h * 0.3)}Z`, '#7a3b2e');
  return out;
}

// 밤하늘 마을: 판 뒤에 깔리는 큰 배경
function backdrop() {
  const W = 1600, H = 1000;
  let s = `<defs>${grad('sky', [[0, '#0b1638'], [0.45, '#1d3468'], [0.78, '#4a5f9d'], [1, '#a9a7d4']])}${radial('moon', [[0, '#fffbe6'], [0.75, '#fdeeb9'], [1, '#f8dd90']])}${radial('halo', [[0, '#fff3c4', 0.5], [1, '#fff3c4', 0]])}
  ${grad('aur', [[0, '#7ff0c8', 0], [0.5, '#7ff0c8', 0.36], [1, '#8bb8ff', 0]])}${grad('hill1', [[0, '#7f93cf'], [1, '#5b6fae']])}${grad('hill2', [[0, '#c9d6f5'], [1, '#8ea4dc']])}${grad('snow', [[0, '#ffffff'], [1, '#c7d6f6']])}</defs>`;
  s += rect(0, 0, W, H, 'url(#sky)');
  for (let i = 0; i < 170; i++) s += circle(rnd() * W, rnd() * 620, 0.7 + rnd() * 1.7, '#fff', `opacity="${n(0.3 + rnd() * 0.7)}"`);
  s += path('M-40 330C260 170 420 420 760 250S1290 120 1660 270V390C1330 250 1130 380 800 400S330 480 -40 450Z', 'url(#aur)');
  s += circle(1290, 190, 190, 'url(#halo)') + circle(1290, 190, 76, 'url(#moon)') + circle(1268, 172, 12, '#f3d486', 'opacity=".6"') + circle(1312, 212, 17, '#f3d486', 'opacity=".5"') + circle(1306, 158, 7, '#f3d486', 'opacity=".5"');
  // 달 앞을 지나는 썰매
  s += '<g fill="#1a2550" stroke="#1a2550" stroke-linecap="round">';
  for (let k = 0; k < 3; k++) {
    const x = 1166 + k * 44, y = 196 - k * 9;
    s += `<ellipse cx="${x}" cy="${y}" rx="14" ry="7"/><path d="M${x + 11} ${y - 3}l9 -12M${x + 20} ${y - 15}l8 2M${x + 19} ${y - 17}l-3 -9M${x + 19} ${y - 17}l5 -8M${x - 8} ${y + 4}l-9 11M${x + 8} ${y + 4}l10 9" stroke-width="3" fill="none"/>`;
  }
  s += '<path d="M1090 202q4 20 22 20h26q12 -2 14 -18l-14 6q-18 2 -24 -14z"/><circle cx="1114" cy="192" r="9"/><path d="M1106 187l12 -16 4 14z"/><path d="M1152 208L1262 176" stroke-width="1.6"/></g>';
  s += path('M0 640Q200 520 420 610T860 580T1250 600T1600 540V1000H0Z', 'url(#hill1)');
  for (let i = 0; i < 26; i++) s += pine(20 + i * 63 + rnd() * 30, 672 + rnd() * 26, 0.62 + rnd() * 0.3, '#35508f', '#93a9de');
  s += path('M0 720Q260 620 560 700T1120 690T1600 660V1000H0Z', 'url(#hill2)');
  const walls = ['#c9574f', '#e3a55b', '#5f8f86', '#b9688c', '#7d74b8'];
  for (let i = 0; i < 9; i++) s += house(40 + i * 178 + rnd() * 30, 792 + rnd() * 34, 1.05 + rnd() * 0.3, walls[i % 5], ['#7a2f3f', '#4a3a6b', '#2f5a57'][i % 3]);
  for (let i = 0; i < 17; i++) s += pine(8 + i * 98 + rnd() * 40, 862 + rnd() * 34, 1.05 + rnd() * 0.55, '#1f6b55', '#eef6ff');
  s += path('M0 880Q300 810 640 876T1240 868T1600 850V1000H0Z', 'url(#snow)');
  return svg(W, H, s);
}

// 판 뒷면 무늬: 니트처럼 반복되는 눈꽃
function panel() {
  const S = 512;
  let s = `<defs>${grad('p', [[0, '#ffffff'], [1, '#e9eefc']])}</defs>` + rect(0, 0, S, S, 'url(#p)').replace('url(#p)', '#f1f4ff');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) s += path(`M${x * 64} ${y * 64 + 32}l32 -26l32 26l-32 26z`, (x + y) % 2 ? '#dfe6fb' : '#e8edfd');
  for (const [x, y, r] of [[128, 128, 56], [384, 384, 56], [384, 128, 26], [128, 384, 26]]) s += flake(x, y, r, '#b9c7ee', r > 40 ? 6 : 4);
  return svg(S, S, s);
}
const stripes = (a, b) => svg(128, 128, rect(0, 0, 128, 128, a) + [-128, -64, 0, 64, 128].map((x) => path(`M${x} 128L${x + 128} 0h32L${x + 32} 128Z`, b)).join(''));
function brick() {
  let s = rect(0, 0, 256, 256, '#d9c3b8');
  for (let y = 0; y < 8; y++) for (let x = -1; x < 4; x++) s += rect(x * 64 + (y % 2) * 32 + 2, y * 32 + 2, 60, 28, pick(['#b9503f', '#c65b46', '#a94738', '#c9664f']), 'rx="5"');
  return svg(256, 256, s);
}
function wood() {
  let s = rect(0, 0, 256, 128, '#a5552f');
  for (let y = 0; y < 4; y++) {
    s += rect(0, y * 32 + 1, 256, 30, pick(['#b8633a', '#ad5b34', '#c06c41']));
    for (let k = 0; k < 3; k++) s += path(`M${n(rnd() * 180)} ${n(y * 32 + 6 + rnd() * 20)}q30 ${n(rnd() * 6 - 3)} 70 0`, 'none', 'stroke="#8f4726" stroke-width="2" opacity=".5"');
  }
  return svg(256, 128, s);
}
// 진저쿠키 핀의 앞면: 웃는 얼굴
function cookie() {
  const wave = Array.from({ length: 25 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2, r = 104 + (i % 2 ? 7 : -5);
    return `${i ? 'L' : 'M'}${n(128 + r * Math.cos(a))} ${n(128 + r * Math.sin(a))}`;
  }).join('');
  return svg(256, 256, rect(0, 0, 256, 256, '#c17a3f') + circle(128, 128, 122, '#cd8748') + path(wave, 'none', 'stroke="#fff6ea" stroke-width="9" stroke-linejoin="round"') + circle(88, 112, 13, '#4a2814') + circle(168, 112, 13, '#4a2814') + circle(92, 107, 4, '#fff') + circle(172, 107, 4, '#fff')
    + path('M84 150Q128 196 172 150', 'none', 'stroke="#fff6ea" stroke-width="10" stroke-linecap="round"') + circle(64, 146, 12, '#ff9aa8', 'opacity=".75"') + circle(192, 146, 12, '#ff9aa8', 'opacity=".75"'));
}
// 선물 상자 한 면
const gift = (base, dot, ribbon) => svg(128, 128, rect(0, 0, 128, 128, base) + [[24, 24], [104, 24], [24, 104], [104, 104], [40, 48], [88, 84]].map(([x, y]) => circle(x, y, 7, dot)).join('') + rect(52, 0, 24, 128, ribbon) + rect(0, 52, 128, 24, ribbon) + rect(56, 0, 4, 128, '#fff', 'opacity=".5"') + rect(0, 56, 128, 4, '#fff', 'opacity=".5"'));
// 산타 얼굴
const santa = () => svg(256, 256, rect(0, 0, 256, 256, '#f6c9a4') + path('M0 128Q128 96 256 128V256H0Z', '#ffffff') + path('M10 140Q60 120 128 150Q196 120 246 140Q240 200 128 244Q16 200 10 140Z', '#f4f7ff') + circle(88, 104, 11, '#33231c') + circle(168, 104, 11, '#33231c') + circle(91, 100, 3.6, '#fff') + circle(171, 100, 3.6, '#fff')
  + path('M70 82Q88 70 104 82M152 82Q168 70 186 82', 'none', 'stroke="#fff" stroke-width="10" stroke-linecap="round"') + circle(128, 128, 17, '#e98a72') + circle(60, 132, 17, '#f59a90', 'opacity=".8"') + circle(196, 132, 17, '#f59a90', 'opacity=".8"') + path('M66 152Q100 136 128 156Q156 136 190 152Q160 180 128 164Q96 180 66 152Z', '#ffffff') + path('M112 176Q128 190 144 176Z', '#b8433b'));

// 사탕지팡이 글자: 굵은 선을 흰색으로 긋고 같은 길에 빨간 줄무늬를 얹는다.
const LETTERS = {
  J: ['M46 8V56Q46 80 24 80Q6 80 4 62', 52], U: ['M6 8V54Q6 80 30 80Q54 80 54 54V8', 60], R: ['M6 80V8H32Q52 8 52 27Q52 46 32 46H8M32 46L54 80', 60], Y: ['M4 8L30 44L56 8M30 44V80', 60], P: ['M6 80V8H32Q54 8 54 30Q54 52 32 52H8', 60],
  I: ['M6 8V80', 12], N: ['M6 80V8L52 80V8', 58], C: ['M54 22Q46 8 30 8Q6 8 6 44Q6 80 30 80Q46 80 54 66', 58], H: ['M6 8V80M52 8V80M6 44H52', 58], S: ['M48 20Q42 8 27 8Q7 8 7 25Q7 40 28 44Q50 48 50 63Q50 80 28 80Q10 80 4 66', 54], T: ['M2 8H54M28 8V80', 56], M: ['M6 80V8L34 52L62 8V80', 68], A: ['M4 80L30 8L56 80M14 54H46', 60], W: ['M4 8L20 80L36 28L52 80L68 8', 72], E: ['M48 8H6V80H48M6 44H40', 52], '!': ['M6 8V54M6 78V80', 12],
};
function word(text, x, y, scale, style) {
  let out = '';
  let at = 0;
  const parts = [...text].map((ch) => {
    const [d, w] = LETTERS[ch];
    const g = { d, x: at };
    at += w + style.gap;
    return g;
  });
  const width = at - style.gap;
  const layer = (stroke, w, extra = '') => `<g fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}>${parts.map((p, i) => `<path transform="translate(${n(p.x)} ${n(style.wave ? Math.sin(i * 1.1) * 4 : 0)})" d="${p.d}"/>`).join('')}</g>`;
  for (const [stroke, w, extra] of style.layers) out += layer(stroke, w, extra);
  return `<g transform="translate(${n(x - (width * scale) / 2)} ${n(y)}) scale(${scale})">${out}</g>`;
}
const CANDY = { gap: 27, wave: true, layers: [['#0a1433', 34, 'opacity=".35" transform="translate(3 7)"'], ['#8f1226', 30], ['#fffaf2', 22], ['#e02c44', 22, 'stroke-dasharray="11 13" style="stroke-linecap:butt"'], ['#ffffff', 4, 'opacity=".75" transform="translate(-5 -5)"']] };
const GOLD = { gap: 24, wave: false, layers: [['#0a1433', 28, 'opacity=".35" transform="translate(2 5)"'], ['#8a5410', 24], ['#f7c62f', 16], ['#fff3b8', 5, 'transform="translate(-3 -3)"']] };
const holly = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0Q-14 -22 -36 -18Q-32 -8 -44 0Q-32 6 -34 18Q-14 18 0 0Z" fill="#1f9a5a" stroke="#0e5a34" stroke-width="2"/><path d="M0 0Q14 -22 36 -18Q32 -8 44 0Q32 6 34 18Q14 18 0 0Z" fill="#28ad68" stroke="#0e5a34" stroke-width="2"/>${circle(-8, 4, 8, '#e02c44')}${circle(8, 5, 8, '#c91d36')}${circle(0, -7, 8, '#f04a5f')}${circle(-2, -10, 2.4, '#fff')}</g>`;
const logo = () => svg(720, 270, word('JURYPIN', 360, 28, 1.25, CANDY) + word('CHRISTMAS', 360, 172, 0.72, GOLD) + holly(74, 206, 0.9) + holly(646, 206, 0.9));
function winner() {
  let s = `<defs>${grad('rib', [[0, '#e8354c'], [1, '#b3142f']])}</defs>`;
  s += path('M20 96L120 78V196L20 214L58 152Z', '#8f1226') + path('M780 96L680 78V196L780 214L742 152Z', '#8f1226');
  s += path('M84 62Q400 20 716 62V184Q400 142 84 184Z', 'url(#rib)', 'stroke="#ffd766" stroke-width="6"');
  s += word('WINNER!', 400, 62, 0.92, GOLD);
  for (const [x, y, r] of [[130, 40, 14], [670, 40, 14], [250, 18, 9], [550, 18, 9]]) s += path(`M${x} ${y - r}L${x + r * 0.3} ${y - r * 0.3}L${x + r} ${y}L${x + r * 0.3} ${y + r * 0.3}L${x} ${y + r}L${x - r * 0.3} ${y + r * 0.3}L${x - r} ${y}L${x - r * 0.3} ${y - r * 0.3}Z`, '#fff3b8');
  return svg(800, 232, s + holly(400, 200, 1.1));
}

export function generateArt(dir) {
  const files = {
    backdrop: backdrop(), panel: panel(), candy: stripes('#fffaf2', '#e02c44'), mint: stripes('#fffaf2', '#37b98a'), gold: stripes('#ffd95a', '#f3b52a'), brick: brick(), wood: wood(), cookie: cookie(), santa: santa(),
    gift0: gift('#e23b4e', '#ffd1d6', '#ffd95a'), gift1: gift('#1f9a5a', '#bdf0d3', '#fff3e0'), gift2: gift('#f4b63a', '#fff0c2', '#d62839'), gift3: gift('#4aa7dc', '#d6f0ff', '#ffffff'), logo: logo(), winner: winner(),
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(new URL(`${name}.svg`, dir), `${text}\n`);
  return files;
}
