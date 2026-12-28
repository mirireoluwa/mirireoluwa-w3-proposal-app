#!/usr/bin/env node
// Screenshots a rendered page at each width and measures layout problems.
// node inspect.mjs <url or file> [--widths 360,768,1024,1440] [--out .design-review] [--storage state.json] [--big-text]
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const args = process.argv.slice(2);
const val = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
let url = args[0];
if (!url || url.startsWith('--')) { console.error('Usage: inspect.mjs <url or file>'); process.exit(2); }
if (!/^https?:|^file:/.test(url)) url = pathToFileURL(path.resolve(url)).href;
const widths = val('--widths', '360,768,1024,1440').split(',').map(Number);
const out = val('--out', '.design-review');
const storage = val('--storage');
const big = args.includes('--big-text');
function load() {
  const bases = [path.join(process.cwd(), 'x.js')];
  try { bases.push(path.join(execSync('npm root -g', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(), 'x.js')); } catch {}
  for (const b of bases) for (const m of ['playwright', '@playwright/test', 'playwright-core']) try { return createRequire(b)(m).chromium; } catch {}
  console.error('Playwright is missing. Run: npm i -D playwright && npx playwright install chromium');
  process.exit(2);
}
const chromium = load();
let browser;
try { browser = await chromium.launch(); } catch { browser = await chromium.launch({ channel: 'chrome' }); }

function audit(width) {
  const found = [];
  const add = (level, rule, el, detail) => found.push({ level, rule, where: el ? name(el) : 'page', detail });
  const name = el => {
    const id = el.id ? '#' + el.id : '';
    const c = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(x => '.' + x).join('') : '';
    const t = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30);
    return el.tagName.toLowerCase() + id + c + (t ? ` "${t}"` : '');
  };
  const root = document.documentElement;
  const cs = getComputedStyle(root);
  const rem = parseFloat(cs.fontSize);
  const px = v => { const m = /^(-?[\d.]+)(px|rem)?$/.exec(v.trim()); return m ? parseFloat(m[1]) * (m[2] === 'rem' ? rem : 1) : null; };
  const names = new Set();
  const read = rules => { for (const r of rules) { if (r.style) for (const p of r.style) if (p.startsWith('--')) names.add(p); if (r.cssRules) read(r.cssRules); } };
  for (const s of document.styleSheets) try { read(s.cssRules); } catch {}
  // Browsers hide the rules of file: and cross origin stylesheets, so also ask for the standard names
  for (const n of ['0', '025', '050', '075', '100', '150', '200', '250', '300', '400', '500', '600', '800', '1000']) names.add('--space-' + n);
  for (const n of ['xsmall', 'small', 'medium', 'large', 'xlarge', 'xxlarge', 'full']) names.add('--radius-' + n);
  for (const n of ['fine', 'compact', 'body', 'h4', 'h3', 'h2', 'h1', 'h1-large', 'display', 'display-large']) names.add('--font-size-' + n);
  const scale = re => { const a = [...names].filter(x => re.test(x)).map(x => px(cs.getPropertyValue(x))).filter(x => x !== null); return a.length ? [...new Set(a)] : null; };
  const space = scale(/^--space-\d/), radius = scale(/^--radius-/), type = scale(/^--font-size-/);
  if (!space || !radius || !type) add('error', 'tokens-missing', null, 'tokens.css is not loaded on this page');
  const on = (list, v) => !list || list.some(x => Math.abs(x - Math.abs(v)) < 0.6);
  const all = [...document.body.querySelectorAll('*')].filter(el => {
    if (el.closest('svg') && el.tagName !== 'svg') return false;
    const s = getComputedStyle(el), r = el.getBoundingClientRect();
    return s.visibility !== 'hidden' && s.opacity !== '0' && r.width > 1 && r.height > 1 && !/^(SCRIPT|STYLE|BR|OPTION)$/.test(el.tagName) && el.checkVisibility?.() !== false;
  });
  const S = new Map(all.map(e => [e, getComputedStyle(e)]));
  const R = new Map(all.map(e => [e, e.getBoundingClientRect()]));
  const ownText = el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());

  // Sideways scroll
  if (root.scrollWidth > root.clientWidth + 1) {
    add('error', 'sideways-scroll', null, `page is ${root.scrollWidth}px wide in a ${root.clientWidth}px window`);
    const contained = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX)) return true; return false; };
    all.filter(e => R.get(e).right > root.clientWidth + 1 && !contained(e)).slice(-5).forEach(e => add('error', 'past-right-edge', e, `ends at ${Math.round(R.get(e).right)}px`));
  }
  // Off scale values
  const seen = new Set();
  const once = (el, prop, v, rule) => { const k = prop + v + el.tagName + el.className; if (!seen.has(k)) { seen.add(k); add('error', rule, el, `${prop} ${v}`); } };
  for (const el of all) {
    const s = S.get(el);
    for (const p of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap', 'marginTop', 'marginBottom']) {
      // 1px is the browser's own button padding; auto margins and margins on centred flex items resolve to arbitrary used values
      const v = parseFloat(s[p]);
      if (Math.abs(v) <= 1 || Number.isNaN(v) || (p.startsWith('margin') && el.parentElement && /flex|grid/.test(getComputedStyle(el.parentElement).display))) continue;
      if (!on(space, v)) once(el, p, s[p], 'off-scale-space');
    }
    const r = parseFloat(s.borderTopLeftRadius);
    if (r && !s.borderTopLeftRadius.includes('%') && r < 999 && !on(radius, r)) once(el, 'borderRadius', s.borderTopLeftRadius, 'off-scale-radius');
    if (ownText(el) && !el.closest('code,pre,sup,sub') && !on(type, parseFloat(s.fontSize))) once(el, 'fontSize', s.fontSize, 'off-scale-type');
  }
  // Touch targets
  if (width <= 768) for (const el of all.filter(e => e.matches('button,a[href],select,input:not([type=hidden]),textarea,[role=button],[role=tab],summary'))) {
    const s = S.get(el);
    if (el.tagName === 'A' && s.display === 'inline' && el.closest('p,li,td,dd,figcaption') && el.parentElement.innerText.trim() !== el.innerText.trim()) continue;
    let r = R.get(el);
    const lab = /checkbox|radio/.test(el.type || '') && el.labels?.[0];
    if (lab) r = lab.getBoundingClientRect();
    const m = Math.min(r.width, r.height);
    if (m < 23.5) add('error', 'target-too-small', el, `${Math.round(r.width)}x${Math.round(r.height)}, minimum 24`);
    else if (m < 43.5) add('warn', 'target-small', el, `${Math.round(r.width)}x${Math.round(r.height)}, aim for 44 or more`);
  }
  // Text squeezed into a sliver by its neighbours
  for (const el of all.filter(ownText)) {
    const words = el.textContent.trim(), box = el.getBoundingClientRect(), size = parseFloat(S.get(el).fontSize);
    if (words.length >= 4 && box.width > 1 && box.width < size * 2.5 && box.height > size * 4) add('error', 'squashed-text', el, `${Math.round(box.width)}x${Math.round(box.height)} for "${words.slice(0, 30)}"`);
  }
  // Contrast
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const rgba = c => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lum = c => { const [r, g, b] = c.slice(0, 3).map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  let unsure = 0;
  for (const el of all.filter(ownText)) {
    if (el.closest('[disabled],[aria-disabled=true]')) continue;
    const layers = [];
    let skip = false;
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.backgroundImage !== 'none' || (/absolute|fixed/.test(s.position) && rgba(s.backgroundColor)[3] < 1)) { skip = true; break; }
      const c = rgba(s.backgroundColor);
      if (c[3]) layers.push(c);
      if (c[3] === 1) break;
    }
    if (skip) { unsure++; continue; }
    const bg = layers.reverse().reduce((b, c) => over(c, b), [255, 255, 255, 1]);
    const s = S.get(el), a = lum(over(rgba(s.color), bg)), b = lum(bg);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const size = parseFloat(s.fontSize), need = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700) ? 3 : 4.5;
    if (ratio < need - 0.02) add('error', 'low-contrast', el, `${ratio.toFixed(2)}, needs ${need}`);
  }
  if (unsure) add('look', 'contrast-by-eye', null, `${unsure} text elements sit on images or layers, check them in the screenshot`);
  // Alignment: left edges of stacked siblings that nearly match
  for (const el of all) {
    const kids = [...el.children].filter(k => R.has(k) && !/absolute|fixed|sticky/.test(S.get(k).position) && !/^inline/.test(S.get(k).display));
    if (kids.length < 2 || S.get(el).textAlign === 'center' || /center|end/.test(S.get(el).alignItems)) continue;
    for (let i = 1; i < kids.length; i++) {
      const a = R.get(kids[i - 1]), b = R.get(kids[i]);
      const d = Math.abs(a.left - b.left), stacked = b.top >= a.bottom - 1;
      if (stacked && d > 0.6 && d <= 4) add('error', 'edge-near-miss', kids[i], `left edge is ${d.toFixed(1)}px off the item above`);
      const t = Math.abs(a.top - b.top);
      if (!stacked && b.left >= a.right - 1 && t > 0.6 && t <= 4 && !/center|baseline|end/.test(S.get(el).alignItems)) add('error', 'edge-near-miss', kids[i], `top edge is ${t.toFixed(1)}px off the item beside it`);
    }
  }
  // Uneven gaps between matching siblings
  for (const el of all) {
    const kids = [...el.children].filter(k => R.has(k) && !/absolute|fixed/.test(S.get(k).position));
    if (kids.length < 3 || !kids.every(k => k.tagName === kids[0].tagName && k.className === kids[0].className)) continue;
    const col = kids.every((k, i) => !i || R.get(k).top >= R.get(kids[i - 1]).bottom - 1);
    if (!col) continue;
    const g = kids.slice(1).map((k, i) => R.get(k).top - R.get(kids[i]).bottom);
    if (Math.max(...g) - Math.min(...g) > 1.5) add('warn', 'uneven-gaps', el, g.map(x => Math.round(x)).join(', '));
  }
  // Whitespace: headings belong to what follows
  const heads = all.filter(e => /^H[1-6]$/.test(e.tagName));
  for (const h of heads) {
    const p = h.previousElementSibling, q = h.nextElementSibling;
    if (!R.has(p) || !R.has(q)) continue;
    const up = R.get(h).top - R.get(p).bottom, down = R.get(q).top - R.get(h).bottom;
    if (up >= 0 && down > up + 1 && parseFloat(S.get(p).fontSize) >= 16) add('warn', 'heading-floats', h, `${Math.round(up)}px above, ${Math.round(down)}px below`);
  }
  // Hierarchy
  const h1 = heads.filter(h => h.tagName === 'H1');
  if (h1.length !== 1) add('error', 'h1-count', null, `${h1.length} h1 elements, needs 1`);
  heads.forEach((h, i) => { if (i && +h.tagName[1] > +heads[i - 1].tagName[1] + 1) add('warn', 'heading-skip', h, `${heads[i - 1].tagName} then ${h.tagName}`); });
  if (h1[0]) { const m = parseFloat(S.get(h1[0]).fontSize); for (const h of heads) if (h !== h1[0] && parseFloat(S.get(h).fontSize) > m) add('error', 'heading-outranks-h1', h, S.get(h).fontSize + ' against ' + m + 'px'); }
  // Reading and content
  for (const p of all.filter(e => e.matches('p,li,dd') && ownText(e))) {
    const lines = Math.round(R.get(p).height / (parseFloat(S.get(p).lineHeight) || parseFloat(S.get(p).fontSize) * 1.2));
    const range = document.createRange(); range.selectNodeContents(p);
    const c = p.innerText.length / lines;
    if (lines >= 3 && c > 80) add('warn', 'line-too-long', p, `about ${Math.round(c)} characters a line`);
  }
  for (const el of all.filter(ownText)) {
    const s = S.get(el);
    if (/hidden|clip/.test(s.overflowX) && el.scrollWidth > el.clientWidth + 1 && s.textOverflow !== 'ellipsis') add('error', 'text-cut-off', el, `${el.scrollWidth}px of text in ${el.clientWidth}px`);
  }
  for (const i of document.images) {
    if (!i.hasAttribute('alt')) add('error', 'image-no-alt', i, i.currentSrc.slice(-40));
    if (i.complete && !i.naturalWidth && i.currentSrc) add('error', 'image-broken', i, i.currentSrc.slice(-60));
  }
  for (const f of all.filter(e => e.matches('input:not([type=hidden],[type=submit],[type=button]),select,textarea'))) if (!f.labels?.length && !f.getAttribute('aria-label') && !f.getAttribute('aria-labelledby')) add('error', 'field-no-label', f, f.name || f.type);
  // Phone fields under 16px make iOS zoom the page
  if (width <= 768) for (const f of all.filter(e => e.matches('input:not([type=checkbox],[type=radio],[type=range],[type=submit],[type=button],[type=color]),select,textarea'))) if (parseFloat(S.get(f).fontSize) < 16) add('error', 'field-zooms-page', f, `${S.get(f).fontSize}, needs 16px`);
  // Default AI styling. Warnings only: a brief can justify any of these
  const hue = c => { const [r, g, b] = rgba(c).map(v => v / 255), m = Math.max(r, g, b), d = m - Math.min(r, g, b); if (d < 0.25) return null; return ((m === r ? ((g - b) / d) % 6 : m === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360; };
  let caps = 0, purple = 0;
  for (const el of all) {
    const s = S.get(el), bg = s.backgroundImage;
    if (/gradient/.test(bg)) {
      if (/text/.test(s.webkitBackgroundClip || s.backgroundClip)) add('warn', 'generic-gradient-text', el, 'use size, weight or a solid colour');
      const hs = (bg.match(/(?:rgba?|oklch|oklab|hsla?|color)\([^)]*\)/g) || []).map(hue).filter(h => h !== null);
      if (hs.some(h => h > 235 && h < 320) && !purple++) add('warn', 'generic-purple-gradient', el, 'keep only if it is the brand');
    }
    if (ownText(el) && s.textTransform === 'uppercase' && parseFloat(s.letterSpacing) > 0.4 && /^H[1-6]$/.test(el.nextElementSibling?.tagName || '')) caps++;
    if (/^(H[1-6]|BUTTON)$/.test(el.tagName) && /\p{Extended_Pictographic}/u.test(el.innerText)) add('warn', 'generic-emoji', el, 'use the icon set');
  }
  if (caps > 1) add('warn', 'generic-label-above-heading', null, `${caps} spaced capital labels above headings`);
  for (const el of all) {
    const k = [...el.children].filter(c => R.has(c));
    if (k.length < 3 || k.length > 6 || !k.every(c => c.querySelector('svg,img,i') && c.querySelector('h2,h3,h4') && c.innerText.length < 160)) continue;
    const w = k.map(c => R.get(c).width), t = k.map(c => R.get(c).top);
    if (Math.max(...w) - Math.min(...w) < 2 && Math.max(...t) - Math.min(...t) < 2) add('warn', 'generic-icon-cards', el, `${k.length} equal icon, heading and text boxes in a row`);
  }
  return found;
}

fs.mkdirSync(out, { recursive: true });
const slug = (new URL(url).pathname.replace(/\.html?$/, '').split('/').filter(Boolean).slice(url.startsWith('file:') ? -1 : 0).join('-') || 'home').replace(/[^\w-]+/g, '-');
const report = { url, results: [] };
let errors = 0;
for (const width of [...new Set([320, ...widths])]) {
  const mobile = width <= 768;
  const ctx = await browser.newContext({ viewport: { width, height: mobile ? 800 : 900 }, hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce', ...(storage ? { storageState: storage } : {}) });
  const page = await ctx.newPage();
  const res = await page.goto(url, { waitUntil: 'load', timeout: 45000 }).catch(e => { console.error('Could not open ' + url + ': ' + e.message.split('\n')[0]); process.exit(2); });
  if (res && res.status() >= 400) { console.error(`${url} returned ${res.status()}`); process.exit(2); }
  await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
  await page.evaluate(async () => { // wake lazy images and scroll reveals
    await document.fonts.ready;
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); }
    scrollTo(0, 0); await new Promise(r => setTimeout(r, 150));
  });
  if (big) { await page.addStyleTag({ content: 'html{font-size:200%!important}' }); await page.waitForTimeout(150); }
  let found = await page.evaluate(audit, width);
  if (big) found = found.filter(f => /sideways|past-right|cut-off/.test(f.rule));
  if (width === 320 && !widths.includes(320)) found = found.filter(f => /sideways|past-right|cut-off/.test(f.rule));
  const shot = path.join(out, `${slug}-${width}${big ? '-big-text' : ''}.png`);
  if (width !== 320 || widths.includes(320) || found.length) await page.screenshot({ path: shot, fullPage: true });
  report.results.push({ width, screenshot: fs.existsSync(shot) ? shot : null, found });
  const e = found.filter(f => f.level === 'error').length;
  errors += e;
  console.log(`\n${width}px  ${e} errors, ${found.filter(f => f.level === 'warn').length} warnings${width === 320 && !widths.includes(320) ? '  (overflow only)' : '  ' + shot}`);
  for (const f of found.slice(0, 40)) console.log(`  ${f.level.padEnd(5)} ${f.rule.padEnd(20)} ${f.where}  ${f.detail}`);
  if (found.length > 40) console.log(`  and ${found.length - 40} more in the json report`);
  await ctx.close();
}
await browser.close();
fs.writeFileSync(path.join(out, slug + (big ? '-big-text' : '') + '.json'), JSON.stringify(report, null, 2));
console.log(`\n${errors ? errors + ' errors to fix.' : 'No measured errors.'} Now open the screenshots and judge them by eye.`);
process.exit(errors ? 1 : 0);
