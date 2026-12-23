// 모든 에셋을 다시 만든다: node tools/gen-assets/generate.mjs
import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { generateArt } from './art.mjs';
import { generateAudio } from './audio.mjs';

const dir = new URL('../../assets/', import.meta.url);
mkdirSync(dir, { recursive: true });
const art = generateArt(dir);
const fx = generateAudio(dir);

// 파일로 직접 열면(file://) 브라우저가 그림과 음원 읽기를 막으므로, 스크립트 하나로도 묶어 둔다.
// 화면에서 그대로 쓰는 배경·로고·배너와 배경음은 파일을 바로 참조하므로 묶지 않는다.
const direct = ['backdrop', 'logo', 'winner'];
const images = Object.entries(art).filter(([k]) => !direct.includes(k));
const lines = [
  '// 자동 생성 파일. 고치려면 tools/gen-assets/ 를 고친 뒤 다시 실행한다.',
  '(self.XP = self.XP || {}).assets = {',
  '  images: {',
  ...images.map(([k, v]) => `    ${k}: ${JSON.stringify(v)},`),
  '  },',
  '  sounds: {',
  ...Object.entries(fx).map(([k, v]) => `    ${k}: '${v.toString('base64')}',`),
  '  },',
  '};',
];
writeFileSync(new URL('bundle.js', dir), `${lines.join('\n')}\n`);
const total = readdirSync(dir).reduce((sum, name) => sum + statSync(new URL(name, dir)).size, 0);
if (total > 3 * 1024 * 1024) throw new Error(`에셋 합계가 3MB를 넘었습니다: ${total}`);
console.log(`에셋 ${readdirSync(dir).length}개 생성 · 합계 ${(total / 1024 / 1024).toFixed(2)}MB`);
