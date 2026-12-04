#!/usr/bin/env node
/**
 * 변경 화면 캡처 — scenes.json 의 장면마다 클릭 단계를 밟아 그 상태를 만들고,
 * 바뀐 요소에 빨간 상자 + 번호를 그려 JPG 로 찍는다. 실제로 밟은 경로와 도달 URL 을 기록한다.
 *
 * 사용:
 *   node shoot.mjs [--dir .claude/snapshots/PROJ-123/view] [--only id,id]
 *
 * 입력:  <dir>/scenes.json   (형식: view 스킬 references/scenes-format.md)
 * 산출:  <dir>/shots/NN-<id>.jpg   상자·번호가 그려진 캡처
 *        <dir>/shots.json          장면별 도달 URL · 밟은 단계 · 표시 결과 · 경고
 *        <dir>/contact.jpg         전 장면 모아보기 — 검수는 이 한 장으로 한다
 *        stdout                    장면별 판정 (텍스트)
 * 문제(단계 실패·표시 대상 못 찾음·4xx/5xx·로그인으로 튕김)가 있으면 exit 1.
 *
 * 필요:  npm i -D playwright  &&  npx playwright install chromium   (프로젝트에서 실행)
 */
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const DIR = opt('--dir', '.claude/snapshots/current/view');
const ONLY = (opt('--only', '') || '').split(',').filter(Boolean);

const spec = JSON.parse(fs.readFileSync(path.join(DIR, 'scenes.json'), 'utf8'));
const prev = (() => { try { return JSON.parse(fs.readFileSync(path.join(DIR, 'shots.json'), 'utf8')); } catch { return { scenes: [] }; } })();
const SHOTS = path.join(DIR, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const RED = '#e11d48';
const circled = (n) => (n >= 1 && n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : `(${n})`);
const abs = (u) => new URL(u, spec.baseUrl).toString();
// playwright boundingBox 는 {x,y,width,height} — 여기서는 {x,y,w,h} 로 통일한다
const box = (b) => (b ? { x: b.x, y: b.y, w: b.width, h: b.height } : null);
const nameOf = (sel) => (String(sel).match(/name=["']?([^"'\]]+)/) || String(sel).match(/^text=["']?(.+?)["']?$/) || [])[1];

// 단계 → 사람이 읽는 경로 조각. label 이 있으면 그걸 쓴다
function stepLabel(s) {
  if (s.label) return s.label;
  const n = nameOf(s.click ?? s.fill ?? s.select ?? s.check ?? s.hover ?? s.scroll ?? '');
  if (s.click) return n ? `[${n}] 클릭` : '클릭';
  if (s.fill) return `${n ?? '입력칸'}에 «${s.value}» 입력`;
  if (s.select) return `${n ?? '선택칸'}에서 «${s.value}» 선택`;
  if (s.check) return `${n ?? '체크박스'} 체크`;
  if (s.hover) return `${n ?? '요소'}에 마우스 올림`;
  if (s.press) return `${s.press} 키`;
  if (s.goto) return `${s.goto} 이동`;
  return null; // scroll·wait 는 경로에 안 넣는다
}

async function runStep(page, s) {
  const T = { timeout: s.timeout ?? 8000 };
  const loc = (sel) => page.locator(sel).first();
  if (s.goto) return page.goto(abs(s.goto), { waitUntil: 'load' });
  if (s.click) return loc(s.click).click(T);
  if (s.fill) return loc(s.fill).fill(String(s.value ?? ''), T);
  if (s.select) return loc(s.select).selectOption(String(s.value), T);
  if (s.check) return loc(s.check).check(T);
  if (s.hover) return loc(s.hover).hover(T);
  if (s.press) return page.keyboard.press(s.press);
  if (s.scroll) return loc(s.scroll).scrollIntoViewIfNeeded(T);
  if (s.wait) return loc(s.wait).waitFor({ state: 'visible', ...T });
  if (s.waitUrl) return page.waitForURL(new RegExp(s.waitUrl), T);
  throw new Error(`알 수 없는 단계: ${JSON.stringify(s)}`);
}

// 상자·번호를 top layer(popover)에 그린다 — 모달 <dialog> 위에도 보이게
async function drawMarks(page, boxes) {
  await page.evaluate(({ boxes, RED }) => {
    document.getElementById('__view_marks')?.remove();
    const root = document.createElement('div');
    root.id = '__view_marks';
    root.setAttribute('popover', 'manual');
    root.style.cssText = 'all:initial;position:fixed;inset:0;width:100vw;height:100vh;margin:0;padding:0;border:0;background:transparent;pointer-events:none;overflow:visible;z-index:2147483647';
    for (const b of boxes) {
      const r = document.createElement('div');
      r.style.cssText = `position:fixed;left:${b.x - 4}px;top:${b.y - 4}px;width:${b.w + 8}px;height:${b.h + 8}px;border:3px solid ${RED};border-radius:6px;box-sizing:border-box;box-shadow:0 0 0 2px rgba(255,255,255,.85)`;
      root.appendChild(r);
      if (b.label) {
        const t = document.createElement('div');
        const left = b.x + b.w + 8 + 30 < innerWidth ? b.x + b.w - 6 : b.x - 22;
        t.textContent = b.label;
        t.style.cssText = `position:fixed;left:${Math.max(2, left)}px;top:${Math.max(2, b.y - 18)}px;min-width:28px;height:28px;padding:0 6px;border-radius:14px;background:${RED};color:#fff;font:700 17px/28px system-ui,sans-serif;text-align:center;box-shadow:0 1px 4px rgba(0,0,0,.35)`;
        root.appendChild(t);
      }
    }
    document.documentElement.appendChild(root);
    try { root.showPopover(); } catch { /* popover 미지원 — z-index 로 버틴다 */ }
  }, { boxes, RED });
}

const browser = await chromium.launch({ executablePath: process.env.PW_CHROME || undefined });
const vp = spec.mobile ? { width: 390, height: 844 } : { width: spec.viewport?.width ?? 1440, height: spec.viewport?.height ?? 900 };
const context = await browser.newContext({
  viewport: vp, deviceScaleFactor: spec.scale ?? 2, isMobile: !!spec.mobile, hasTouch: !!spec.mobile,
  locale: spec.locale ?? 'ko-KR',
  ...(spec.storage ? { storageState: spec.storage } : {}),
});
await context.addInitScript(() => {
  document.addEventListener('DOMContentLoaded', () => {
    const s = document.createElement('style');
    s.textContent = '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}';
    document.head.appendChild(s);
  });
});

const results = [];

for (const [i, sc] of spec.scenes.entries()) {
  if (ONLY.length && !ONLY.includes(sc.id)) { const p = prev.scenes.find((x) => x.id === sc.id); if (p) results.push(p); continue; }
  const file = `shots/${String(i + 1).padStart(2, '0')}-${sc.id}.jpg`;
  const r = { id: sc.id, file, steps: [], marks: [], warnings: [] };
  const page = await context.newPage();
  try {
    const res = await page.goto(abs(sc.url), { waitUntil: 'load', timeout: 20_000 });
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    r.status = res?.status() ?? null;
    if (r.status >= 400) r.warnings.push(`HTTP ${r.status}`);
    const want = new URL(abs(sc.url)).pathname;
    const got = new URL(page.url()).pathname;
    if (got !== want && /login|signin|auth|sso/i.test(got)) r.warnings.push(`로그인 화면으로 이동됨(${got}) — storage 필요`);

    for (const s of sc.steps ?? []) {
      try {
        await runStep(page, s);
        await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
        const l = stepLabel(s);
        if (l) r.steps.push(l);
      } catch (e) {
        r.warnings.push(`단계 실패: ${stepLabel(s) ?? JSON.stringify(s)} — ${e.message.split('\n')[0]}`);
        break;
      }
    }
    await page.evaluate(() => document.fonts?.ready);

    // 첫 표시 대상을 화면 가운데로 — 가장자리에 걸려 반쪽이 빈 화면으로 찍히지 않게. 모달 안 요소는 그대로 둔다
    const first = sc.marks?.[0]?.target;
    if (first && sc.center !== false) {
      await page.locator(first).first().evaluate((el) => { if (!el.closest('dialog,[role=dialog]')) el.scrollIntoView({ block: 'center', inline: 'nearest' }); }, null, { timeout: 3000 }).catch(() => {});
    }
    const boxes = [];
    const seen = new Set();
    for (const m of sc.marks ?? []) {
      const loc = page.locator(m.target).first();
      const bb = box(await loc.boundingBox().catch(() => null));
      const visible = bb && (await loc.isVisible().catch(() => false));
      if (!visible) { r.marks.push({ n: m.n, ok: false }); r.warnings.push(`${circled(m.n)} 표시 대상 못 찾음: ${m.target}`); continue; }
      const inView = bb.y + bb.h > 0 && bb.y < vp.height && bb.x + bb.w > 0 && bb.x < vp.width;
      if (!inView) r.warnings.push(`${circled(m.n)} 대상이 화면 밖 (y=${Math.round(bb.y)})`);
      // 같은 번호가 한 장면에 여러 번 나오면 번호표는 첫 상자에만
      boxes.push({ ...bb, label: seen.has(m.n) ? '' : circled(m.n) });
      seen.add(m.n);
      r.marks.push({ n: m.n, ok: true, inView });
    }
    await drawMarks(page, boxes);

    // 찍을 영역: viewport(기본) | 대상 요소 | 표시 상자들을 감싼 영역
    let clip = null;
    const pad = sc.pad ?? 32;
    const fit = (b) => {
      const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad - 20);
      return { x, y, width: Math.min(vp.width, b.x + b.w + pad) - x, height: Math.min(vp.height, b.y + b.h + pad) - y };
    };
    if (sc.shot && sc.shot !== 'viewport') {
      const src = sc.shot === 'marks' ? boxes : [box(await page.locator(sc.shot).first().boundingBox().catch(() => null))].filter(Boolean);
      if (src.length) {
        const u = src.reduce((a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), r: Math.max(a.r, b.x + b.w), btm: Math.max(a.btm, b.y + b.h) }), { x: Infinity, y: Infinity, r: -Infinity, btm: -Infinity });
        clip = fit({ x: u.x, y: u.y, w: u.r - u.x, h: u.btm - u.y });
        // 너무 좁으면 맥락이 안 보인다 — 최소 폭 640 으로 넓힌다
        if (clip.width < 640) { const cx = clip.x + clip.width / 2; clip.x = Math.max(0, Math.min(vp.width - 640, cx - 320)); clip.width = Math.min(640, vp.width); }
      } else r.warnings.push(`찍을 영역(${sc.shot})을 못 찾아 viewport 로 찍음`);
    }
    await page.screenshot({ path: path.join(DIR, file), type: 'jpeg', quality: 82, ...(clip ? { clip } : {}), animations: 'disabled', caret: 'hide' });
    r.url = page.url();
  } catch (e) {
    r.warnings.push(`장면 실패: ${e.message.split('\n')[0]}`);
    r.file = null;
  }
  await page.close();

  results.push(r);
  console.log(`${r.warnings.length ? '✗' : '✓'} ${sc.id}  ${r.file ?? '-'}`);
  console.log(`   경로: ${[...(sc.path ?? []), ...r.steps].join(' › ') || '-'}  (${r.url ?? sc.url})`);
  r.warnings.forEach((w) => console.log(`   ⚠ ${w}`));
}

// 모아보기 한 장 — 장면 수만큼 이미지를 따로 열지 않고 이걸로 검수한다
const tiles = results.filter((r) => r.file && fs.existsSync(path.join(DIR, r.file)));
if (tiles.length) {
  const sheet = await browser.newPage({ viewport: { width: 1600, height: 800 }, deviceScaleFactor: 1 });
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  await sheet.setContent(`<body style="margin:0;padding:12px;background:#222;font:14px system-ui;color:#fff;display:grid;grid-template-columns:repeat(${tiles.length > 4 ? 3 : 2},1fr);gap:12px">${tiles.map((t) =>
    `<figure style="margin:0"><figcaption style="margin-bottom:4px">${esc(t.id)}${t.warnings.length ? ' ⚠' : ''}</figcaption><img style="width:100%;display:block;background:#fff" src="data:image/jpeg;base64,${fs.readFileSync(path.join(DIR, t.file)).toString('base64')}"></figure>`).join('')}</body>`);
  await sheet.waitForLoadState('load');
  await sheet.screenshot({ path: path.join(DIR, 'contact.jpg'), type: 'jpeg', quality: 70, fullPage: true });
}
await browser.close();

const bad = results.filter((r) => r.warnings.length).length;
fs.writeFileSync(path.join(DIR, 'shots.json'), JSON.stringify({ shotAt: new Date().toISOString(), viewport: vp, scenes: results }, null, 2));
console.log(`\n장면 ${results.length}개 · 문제 ${bad}개 · 모아보기 ${path.join(DIR, 'contact.jpg')}`);
process.exit(bad ? 1 : 0);
