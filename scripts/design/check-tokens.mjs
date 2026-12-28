#!/usr/bin/env node
// Finds hardcoded design values in source. node check-tokens.mjs <folder or file>...
// Skip a justified line with a comment on it: design-ok: reason
import fs from 'node:fs';
import path from 'node:path';
const EXT = /\.(css|scss|less|jsx?|tsx?|vue|svelte|astro|html?)$/;
const SKIP = /^(node_modules|dist|build|out|coverage|vendor|public|\..+)$/;
const EXEMPT = /(^|[\\/])(tokens?|tailwind-theme|theme|globals\.tokens)\.(css|scss)$|tailwind\.config\.|\.(test|spec|stories)\.|\.min\.|\.d\.ts$|scripts[\\/]design/;
const STEPS = new Set(['0','0.5','1','1.5','2','3','4','5','6','8','10','12','16','20','px','auto','full','reverse']);
const files = [];
const walk = p => {
  const s = fs.statSync(p);
  if (s.isFile()) { if (EXT.test(p) && !EXEMPT.test(p)) files.push(p); return; }
  for (const f of fs.readdirSync(p)) if (!SKIP.test(f)) walk(path.join(p, f));
};
const roots = process.argv.slice(2);
for (const r of roots.length ? roots : ['src']) {
  if (!fs.existsSync(r)) { console.error('No such path: ' + r); process.exit(2); }
  walk(r);
}
const P = '(?:p|px|py|pt|pr|pb|pl|ps|pe|m|mx|my|mt|mr|mb|ml|ms|me|gap|gap-x|gap-y|space-x|space-y)';
const B = '(?<![\\w-])-?';
const rules = [
  ['spacing', new RegExp(B + P + '-\\[(?!var\\()[^\\]]+\\]', 'g')],
  ['radius', new RegExp(B + 'rounded(?:-[a-z]+)?-\\[(?!var\\()[^\\]]+\\]', 'g')],
  ['type', new RegExp(B + '(?:text|leading)-\\[[\\d.]+(?:px|rem|em)\\]', 'g')],
  ['size', new RegExp(B + '(?:h|min-h|size)-\\[[\\d.]+(?:px|rem)\\]', 'g')],
  ['colour', /(?<![\w-])(?:bg|text|border|fill|stroke|ring|from|via|to|shadow)-\[(?:#|rgb|hsl|oklch)[^\]]*\]/g],
];
const stepRe = new RegExp(B + P + '-(\\d+(?:\\.\\d+)?)(?![\\w./%-])', 'g');
const declRe = /(?:^|[;{\s"'`])((?:padding|margin)(?:-[a-z-]+)?|gap|row-gap|column-gap|border(?:-[a-z]+)*-radius|font-size)\s*:\s*([^;}"'`]+)/g;
const jsRe = /\b((?:padding|margin)(?:Top|Right|Bottom|Left|Inline|Block)?|gap|rowGap|columnGap|borderRadius|fontSize)\s*:\s*(?:(-?\d+(?:\.\d+)?)(?![\w.%])|["'`]([^"'`]*\d(?:px|rem)[^"'`]*)["'`])/g;
const colRe = /(?:^|[;{\s"'`(,:])(#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{3,4})(?![\w-])|(?:rgba?|hsla?|oklch)\([^)]*\))/gi;
let n = 0;
const counts = {};
for (const f of files) {
  // Blank comments but keep line numbers and design-ok markers
  const raw = fs.readFileSync(f, 'utf8');
  const src = raw.replace(/\/\*[\s\S]*?\*\/|<!--[\s\S]*?-->/g, c => (c.includes('design-ok') ? c : c.replace(/[^\n]/g, ' ')));
  const css = /\.(css|scss|less)$/.test(f);
  src.split('\n').forEach((line, i) => {
    if (line.includes('design-ok:')) return;
    const hit = (kind, text) => { n++; counts[kind] = (counts[kind] || 0) + 1; console.log(`${f}:${i + 1}  ${kind.padEnd(7)} ${text.trim()}`); };
    if (/transition(?:-property)?\s*:\s*all\b|(?<![\w-])transition-all(?![\w-])/.test(line)) hit('motion', 'transition all: name the properties');
    if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(?:\.0)?(?![\d.])/.test(line)) hit('zoom', 'zoom is disabled');
    if (!css || line.includes('@apply')) {
      for (const [k, re] of rules) for (const m of line.matchAll(re)) hit(k, m[0]);
      for (const m of line.matchAll(stepRe)) if (!STEPS.has(m[1])) hit('spacing', m[0] + ' is off the scale');
      for (const m of line.matchAll(jsRe)) if (m[2] !== '0') hit('inline', m[0]);
    }
    for (const m of line.matchAll(declRe)) {
      const kind = /radius/.test(m[1]) ? 'radius' : /font/.test(m[1]) ? 'type' : 'spacing';
      if (/(?<![\w-])-?(?:\d*\.)?\d+(?:px|rem|em|pt)\b/.test(m[2].replace(/var\([^)]*\)/g, ''))) hit(kind, `${m[1]}: ${m[2]}`);
    }
    if (!/<(?:path|svg|circle|rect|stop|meta|a|use)\b/.test(line)) for (const m of line.replace(/\[[^\]]*\]/g, '').replace(/url\([^)]*\)/g, '').matchAll(colRe)) hit('colour', m[1]);
  });
}
console.log(n ? `\n${n} hardcoded values in ${files.length} files: ${Object.entries(counts).map(([k, v]) => k + ' ' + v).join(', ')}` : `OK: ${files.length} files, tokens only.`);
process.exit(n ? 1 : 0);
