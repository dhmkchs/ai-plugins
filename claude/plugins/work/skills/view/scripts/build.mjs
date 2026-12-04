#!/usr/bin/env node
/**
 * 변경 화면 artifact 빌더 — scenes.json(설명) + shots.json(캡처 결과) + git 이력을
 * claude-artifacts 에 올릴 디렉터리(index.html + 캡처 JPG)로 만든다.
 * HTML 은 이 템플릿이 만든다 — 모델이 페이지를 매번 새로 쓰지 않아 토큰이 들지 않고 모양이 일정하다.
 *
 * 사용:
 *   node build.mjs [--dir .claude/snapshots/PROJ-123/view]
 *
 * 산출:
 *   <dir>/site/index.html, <dir>/site/NN-<id>.jpg
 *   stdout 마지막 줄: publish_files 의 files 에 그대로 넘길 JSON 배열 (절대경로)
 *
 * 의존성 없음 (node 18+).
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const args = process.argv.slice(2);
const opt = (f, d) => (args.includes(f) ? args[args.indexOf(f) + 1] : d);
const DIR = opt('--dir', '.claude/snapshots/current/view');
const SITE = path.join(DIR, 'site');

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const spec = readJson(path.join(DIR, 'scenes.json'));
const shots = fs.existsSync(path.join(DIR, 'shots.json')) ? readJson(path.join(DIR, 'shots.json')) : null;
if (!shots) { console.error(`shots.json 이 없다: ${DIR} — 먼저 node shoot.mjs --dir ${DIR}`); process.exit(2); }

const git = (c) => { try { return execSync(`git ${c}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
const branch = git('branch --show-current');
const base = git(`config branch.${branch}.base`) || 'main';
const ticket = spec.ticket || (branch.match(/[A-Z][A-Z0-9]+-\d+/) || [])[0] || '';
const commits = git(`log --format=%h%x09%s ${base}..HEAD`).split('\n').filter(Boolean).map((l) => l.split('\t'));
const d = new Date();
const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const circled = (n) => (n >= 1 && n <= 20 ? String.fromCodePoint(0x2460 + n - 1) : `(${n})`);
const firstSentence = (t) => (String(t).match(/^.+?[.다요。](?=\s|$)/) || [t])[0];

fs.rmSync(SITE, { recursive: true, force: true });
fs.mkdirSync(SITE, { recursive: true });

// 장면 + 캡처 결과 합치기. 캡처가 없거나 표시가 하나도 안 된 장면은 "캡처하지 못한 것"으로 보낸다
const missed = [...(spec.missed ?? [])];
const scenes = [];
for (const sc of spec.scenes) {
  const r = shots.scenes.find((x) => x.id === sc.id);
  const src = r?.file ? path.join(DIR, r.file) : null;
  const okMarks = new Set((r?.marks ?? []).filter((m) => m.ok).map((m) => m.n));
  if (!src || !fs.existsSync(src) || ((sc.marks ?? []).length && !okMarks.size)) {
    missed.push({ title: sc.title, why: (r?.warnings ?? ['캡처 없음']).join(' / ') });
    continue;
  }
  const img = path.basename(r.file);
  fs.copyFileSync(src, path.join(SITE, img));
  // 같은 번호의 설명은 장면 안에서 한 번만
  const marks = [];
  for (const m of sc.marks ?? []) if (okMarks.has(m.n) && !marks.some((x) => x.n === m.n) && m.text) marks.push(m);
  scenes.push({ ...sc, img, marks, url: r.url ?? sc.url, route: [...(sc.path ?? []), ...(r.steps ?? [])], partial: (r.warnings ?? []).length > 0 });
}

const nums = (s) => [...new Set((s.marks ?? []).map((m) => m.n))];
const shortOf = (m) => m.short || firstSentence(m.text);
const urlText = (u) => { try { const x = new URL(u); return x.host + x.pathname + x.search; } catch { return u; } };

const metaBits = [ticket, branch && `브랜치 ${branch}`, spec.pr && `PR ${spec.pr}`, today, spec.env].filter(Boolean);

const sceneHtml = (s) => `
<section class="band shot" id="${esc(s.id)}">
  <h2>${esc(s.title)}</h2>
  <p class="route"><span class="rl">경로</span> ${s.route.length ? s.route.map((x) => `<span class="step">${esc(x)}</span>`).join('<span class="sep" aria-hidden="true">›</span>') : '<span class="step">바로 접속</span>'}
    <a class="url" href="${esc(s.url)}">${esc(urlText(s.url))}</a></p>
  ${s.condition ? `<p class="cond">조건: ${esc(s.condition)}</p>` : ''}
  <figure><button class="zoom" type="button" aria-label="${esc(s.title)} 캡처 크게 보기"><img src="${esc(s.img)}" alt="${esc(s.title)} 캡처 — 빨간 상자가 바뀐 자리" loading="lazy"><span class="hint">클릭해서 크게 보기</span></button></figure>
  <ul>${s.marks.map((m) => `<li><b>${circled(m.n)}</b> ${esc(m.text)}</li>`).join('')}${(s.extra ?? []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
</section>`;

const page = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(spec.pageTitle || `${ticket} 화면 변경`.trim())}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;700&display=swap" rel="stylesheet">
<style>
/* VOICE 차분한 작업 보고서 — 결론 먼저, 화면별로 바뀐 점을 짧게
   IDEA 리뷰어에게 넘기는 화면 검수지 — 캡처 위 빨간 상자가 곧 지적 표시
   PICTURE 실제 앱 캡처, 빨간 상자 번호가 본문 번호와 맞물린다
   COLOUR 흰 바탕 · 먹색 글 · 빨강 #e11d48 은 «바뀐 곳» 표시에만
   TYPE Noto Sans KR
   LAYOUT 머리 요약 → 바뀐 점 표 → 화면별 카드(경로 + 캡처 + 설명) → 캡처 못 한 것 */
:root{color-scheme:light dark;--bg:light-dark(#ffffff,#111317);--ink:light-dark(#16181d,#e8eaee);--mute:light-dark(#5b6170,#9aa1ae);--line:light-dark(#e4e6eb,#2a2e36);--panel:light-dark(#f6f7f9,#181b21);--red:#e11d48}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
html{scroll-padding-top:16px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 "Noto Sans KR",system-ui,sans-serif;overflow-x:clip}
.band{padding:clamp(28px,4vw,56px) max(5vw,16px);max-width:1240px;margin:0 auto}
h1{font-size:clamp(28px,4vw,42px);line-height:1.15;letter-spacing:-.02em;margin:0 0 12px;text-wrap:balance}
h2{font-size:22px;line-height:1.3;margin:0 0 8px}
p{margin:0 0 10px}
.lead{color:var(--mute);max-width:70ch}
.meta{font-size:14px;color:var(--mute)}
.key{display:inline-block;width:12px;height:12px;border:3px solid var(--red);border-radius:3px;vertical-align:-1px;margin-right:4px}
.toc{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}
.toc a{font-size:14px;color:var(--ink);text-decoration:none;border:1px solid var(--line);border-radius:999px;padding:6px 12px;min-height:36px;display:inline-flex;align-items:center}
.toc a:hover,.toc a:focus-visible{border-color:var(--red);outline:none}
.scroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:15px;margin-top:8px}
th,td{text-align:left;padding:10px 12px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:500;color:var(--mute);font-size:14px}
td.n{white-space:nowrap;font-weight:700;color:var(--red)}
td a{color:inherit}
.shot{border-top:1px solid var(--line)}
.route{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;font-size:14px;margin:4px 0 6px}
.rl{font-weight:700;color:var(--mute);margin-right:4px}
.step{background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:2px 8px}
.sep{color:var(--mute)}
.url{margin-left:8px;color:var(--mute);font-size:13px;overflow-wrap:anywhere}
.cond{font-size:14px;color:var(--mute)}
.shot figure{margin:16px 0 0;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--panel)}
.shot img{display:block;width:100%;height:auto}
.zoom{all:unset;display:block;position:relative;cursor:zoom-in;width:100%}
.zoom:focus-visible{outline:3px solid var(--red);outline-offset:-3px}
.hint{position:absolute;right:10px;bottom:10px;font-size:13px;background:rgba(0,0,0,.66);color:#fff;padding:4px 10px;border-radius:6px;opacity:.85}
.zoom:hover .hint{opacity:1}
#lb{border:0;padding:0;margin:0;width:100vw;height:100dvh;max-width:none;max-height:none;background:rgba(10,11,14,.94);color:#fff}
#lb::backdrop{background:rgba(10,11,14,.94)}
#lb .stage{position:absolute;inset:56px 0 0;overflow:auto;display:grid;place-items:center;cursor:zoom-in}
#lb .stage img{max-width:calc(100vw - 32px);max-height:calc(100dvh - 72px);display:block;background:#fff}
#lb.full .stage{place-items:start;cursor:zoom-out}
#lb.full .stage img{max-width:none;max-height:none}
#lb .bar{position:absolute;inset:0 0 auto;height:56px;display:flex;align-items:center;gap:8px;padding:0 12px}
#lb .bar p{flex:1;margin:0;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lb .bar button{font:inherit;font-size:14px;min-width:44px;min-height:40px;padding:0 12px;border:1px solid rgba(255,255,255,.3);border-radius:8px;background:transparent;color:#fff;cursor:pointer}
#lb .bar button:focus-visible{outline:2px solid var(--red)}
.shot ul{margin:12px 0 0;padding-left:1.2em}
.shot li{margin:4px 0}
.shot li b{color:var(--red)}
.note{background:var(--panel);border-radius:10px;padding:16px 18px}
.note ul{margin:8px 0 0;padding-left:1.2em}
details summary{cursor:pointer;min-height:32px;color:var(--mute);font-size:14px}
.commits td:first-child{font-family:ui-monospace,Menlo,monospace;color:var(--mute);white-space:nowrap}
@media(max-width:600px){table{font-size:13px}.stack thead{display:none}.stack tr{display:grid;padding-block:10px}.stack td{display:flow-root;border:0;padding:3px 0;padding-inline-start:6em;text-align:start}.stack td::before{content:attr(data-l);float:inline-start;width:5.5em;margin-inline-start:-6em;color:var(--mute)}.url{margin-left:0;flex-basis:100%}}
</style></head><body>
<section class="band">
  <p class="meta">${metaBits.map(esc).join(' · ')}</p>
  <h1>${esc(spec.title || `${ticket} 화면 변경`)}</h1>
  ${spec.lead ? `<p class="lead">${esc(spec.lead)}</p>` : ''}
  <p class="lead">캡처의 <span class="key"></span>빨간 상자가 이번 브랜치에서 새로 생기거나 바뀐 자리이고, 상자 옆 번호는 아래 설명 번호와 같습니다. 화면마다 그 화면에 닿는 경로를 함께 적었습니다.</p>
  ${spec.dataNote ? `<p class="meta">${esc(spec.dataNote)}</p>` : ''}
  ${scenes.length > 1 ? `<nav class="toc" aria-label="화면 목록">${scenes.map((s) => `<a href="#${esc(s.id)}">${esc(s.title)}</a>`).join('')}</nav>` : ''}
</section>
${scenes.length ? `<section class="band"><h2>바뀐 점 한눈에</h2><div class="scroll"><table class="stack">
  <thead><tr><th>번호</th><th>화면</th><th>무엇이 바뀌었나</th></tr></thead>
  <tbody>${scenes.map((s) => `<tr><td class="n" data-l="번호">${nums(s).map(circled).join(' ') || '-'}</td><td data-l="화면"><a href="#${esc(s.id)}">${esc(s.title)}</a></td><td data-l="무엇이">${s.marks.map((m) => esc(shortOf(m))).join('<br>') || esc((s.extra ?? [])[0] ?? '')}</td></tr>`).join('')}</tbody>
</table></div></section>` : ''}
${scenes.map(sceneHtml).join('\n')}
${missed.length ? `<section class="band"><div class="note"><h2>이번 캡처에 넣지 못한 것</h2><ul>${missed.map((m) => `<li><b>${esc(m.title)}</b> — ${esc(m.why)}</li>`).join('')}</ul></div></section>` : ''}
${commits.length ? `<section class="band"><details><summary>커밋 ${commits.length}개 (${esc(base)}..${esc(branch)})</summary><div class="scroll"><table class="commits">${commits.map(([h, m]) => `<tr><td>${esc(h)}</td><td>${esc(m)}</td></tr>`).join('')}</table></div></details></section>` : ''}
<dialog id="lb" aria-label="캡처 크게 보기">
  <div class="bar"><p id="lbt"></p><button type="button" id="lbp" aria-label="이전 캡처">←</button><button type="button" id="lbn" aria-label="다음 캡처">→</button><button type="button" id="lbf">원본 크기</button><button type="button" id="lbx" aria-label="닫기">닫기</button></div>
  <div class="stage" id="lbs"><img id="lbi" alt=""></div>
</dialog>
<script>
{
  const lb = document.getElementById('lb');
  const img = document.getElementById('lbi');
  const title = document.getElementById('lbt');
  const full = document.getElementById('lbf');
  const shots = [...document.querySelectorAll('.zoom')];
  let at = 0;
  const setFull = (on) => { lb.classList.toggle('full', on); full.textContent = on ? '화면에 맞춤' : '원본 크기'; };
  const show = (i) => {
    at = (i + shots.length) % shots.length;
    const src = shots[at].querySelector('img');
    img.src = src.src;
    img.alt = src.alt;
    title.textContent = (at + 1) + ' / ' + shots.length + '  ' + (shots[at].closest('section')?.querySelector('h2')?.textContent ?? '');
    setFull(false);
  };
  // 원본 크기 = 앱을 실제로 볼 때의 크기. 배율 ${Number(spec.scale ?? 2)} 로 찍었으니 natural / 배율 (고해상도 화면에서도 선명)
  const sizeFull = () => { img.style.width = lb.classList.contains('full') ? Math.round(img.naturalWidth / ${Number(spec.scale ?? 2)}) + 'px' : ''; };
  shots.forEach((b, i) => b.addEventListener('click', () => { show(i); try { lb.showModal(); } catch { lb.setAttribute('open', ''); } }));
  document.getElementById('lbp').addEventListener('click', () => show(at - 1));
  document.getElementById('lbn').addEventListener('click', () => show(at + 1));
  document.getElementById('lbx').addEventListener('click', () => lb.close());
  full.addEventListener('click', () => { setFull(!lb.classList.contains('full')); sizeFull(); });
  document.getElementById('lbs').addEventListener('click', (e) => {
    if (e.target !== img) { lb.close(); return; }
    const r = img.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    setFull(!lb.classList.contains('full'));
    sizeFull();
    // 누른 지점이 확대 후에도 화면 가운데 오도록
    if (lb.classList.contains('full')) { const st = e.currentTarget; st.scrollLeft = img.offsetWidth * fx - st.clientWidth / 2; st.scrollTop = img.offsetHeight * fy - st.clientHeight / 2; }
  });
  lb.addEventListener('keydown', (e) => { if (e.key === 'ArrowLeft') show(at - 1); if (e.key === 'ArrowRight') show(at + 1); });
  if (shots.length < 2) { document.getElementById('lbp').hidden = true; document.getElementById('lbn').hidden = true; }
}
</script>
</body></html>
`;
fs.writeFileSync(path.join(SITE, 'index.html'), page);

const manifest = fs.readdirSync(SITE).sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)))
  .map((f) => ({ as: f, path: path.resolve(SITE, f) }));
const mb = manifest.reduce((t, f) => t + fs.statSync(f.path).size, 0) / 1048576;
console.log(`화면 ${scenes.length}개 · 못 찍은 것 ${missed.length}개 · 커밋 ${commits.length}개 · ${manifest.length}개 파일 ${mb.toFixed(1)}MB`);
const partial = scenes.filter((s) => s.partial).map((s) => s.id);
if (partial.length) console.warn(`⚠ 경고가 있었던 장면(일부 표시 누락 가능): ${partial.join(', ')}`);
console.log(`제목: ${spec.pageTitle || `${ticket} 화면 변경`.trim()}`);
console.log(JSON.stringify(manifest));
