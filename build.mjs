// Concatenate the sources in src/ into self-contained pages (three.js r160 comes from a CDN at run time).
//   node build.mjs          -> index.html (the Serpent Arena game) and snake-player.html (the model viewer)
//   node build.mjs game     -> index.html only          node build.mjs viewer -> snake-player.html only
// The two pages share the snake model, its physics and the hand locomotion; 90_main.js is the viewer, 95_game.js the game.
import { readFileSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const dir = new URL('.', import.meta.url).pathname;
const TARGETS = { viewer: { skip: ['95_game.js'], page: 'page.html', out: 'snake-player.html' }, game: { skip: ['90_main.js'], page: 'game.html', out: 'index.html' } };
for (const target of process.argv[2] ? [process.argv[2]] : ['game', 'viewer']) {
  const T = TARGETS[target]; if (!T) { console.error('unknown target', target); process.exit(1); }
  // recorded sound effects (CC0, see tools/mksounds.py) ride along in the game page as base64 MP3
  const sounds = target === 'game' ? 'const SOUNDS = ' + readFileSync(dir + 'sounds.json', 'utf8') + ';\n' : '';
  const js = sounds + readdirSync(dir + 'src').filter(f => f.endsWith('.js') && !T.skip.includes(f)).sort().map(f => readFileSync(dir + 'src/' + f, 'utf8')).join('\n');
  const check = dir + '.check.mjs'; writeFileSync(check, js);
  try { execFileSync('node', ['--check', check], { stdio: 'pipe' }); } catch (e) { console.error(String(e.stderr)); process.exit(1); } finally { unlinkSync(check); }
  const page = readFileSync(dir + 'src/' + T.page, 'utf8');
  const importmap = `<script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}</script>`;
  writeFileSync(dir + T.out, `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n</head>\n<body>\n${page}\n${importmap}\n<script type="module">\n${js}\n</script>\n</body>\n</html>\n`);
  console.log('built', T.out);
}
