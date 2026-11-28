// media-viewer-verify.mjs — 拡大表示の前後アイコンを検証する。
//   A. 3枚の投稿のサムネイルをクリック → 前後アイコン（Font Awesome）が表示される
//   B. 次/前アイコンで表示画像が切り替わる（端ではループ）。クリックしてもモーダルは閉じない
//   C. 1枚だけの投稿では前後アイコンが出ない
//   D. ダウンロードボタンは無い（CORS のため直接保存不可。保存は長押しで行う）
//   E. 閉じると状態が初期化される
//   F. 拡大画像は長押し保存できる（-webkit-touch-callout: default）
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { join, extname } from 'node:path';

const DOCS = process.argv[2] || '/home/claude/kktjs/docs';
const PORT = 5258;
const EXE = '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
const MIME = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.json':'application/json','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.mp3':'audio/mpeg','.ico':'image/x-icon','.map':'application/json','.wasm':'application/wasm' };
const server = createServer((req, res) => {
  let u = decodeURIComponent((req.url || '/').split('?')[0]);
  if (u.endsWith('/')) u += 'index.html';
  const fp = join(DOCS, u);
  if (!fp.startsWith(DOCS) || !existsSync(fp)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[extname(fp)] || 'application/octet-stream' });
  createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

const fail = [];
let browser;
try {
  browser = await chromium.launch({ executablePath: EXE, headless: true,
    args: ['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 420, height: 800 } });
  await page.addInitScript(() => {
    class FakeWS { constructor(){ this.readyState=0; setTimeout(()=>{this.readyState=1; this.onopen&&this.onopen({});},0);} send(){} close(){this.readyState=3;} addEventListener(){} removeEventListener(){} }
    FakeWS.OPEN=1; window.WebSocket = FakeWS;
    const OX = window.XMLHttpRequest;
    window.XMLHttpRequest = function () { const x = new OX(); x.send = function () {}; return x; };
    window.XMLHttpRequest.DONE = 4;
    window.fetch = () => Promise.resolve(new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }));
    localStorage.setItem('at', JSON.stringify({ access_token: 'T', token_type: 'Bearer' }));
    localStorage.setItem('work_user', JSON.stringify({ id:'1', username:'t', acct:'t', display_name:'T', avatar:'', avatar_static:'', emojis:[], note:'', bot:false, locked:false, domain:'', created_at:'2020-01-01T00:00:00Z' }));
    localStorage.setItem('conf_std', JSON.stringify({ ver: 999 }));
  });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  await page.waitForTimeout(900);

  // 3枚の投稿と1枚の投稿を Home に入れる
  await page.evaluate(async () => {
    const app = window.app;
    const PX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNgAAIAAAUAAeImBZsAAAAASUVORK5CYII=';
    const acct = { id:'9', username:'u', acct:'u', display_name:'u', avatar:PX, avatar_static:PX, header:'', header_static:'', emojis:[], note:'', bot:false, locked:false, domain:'', url:'', created_at:'2020-01-01T00:00:00Z' };
    const m = (id) => ({ id: 'm' + id, type: 'image', url: 'https://example.test/media/orig_' + id + '.png', preview_url: PX, remote_url: null, description: 'img' + id });
    const st = (id, media) => ({ id: String(id), uri:'u', url:'', created_at:'2024-01-01T00:00:00Z', content:'<p>P' + id + '</p>', spoiler_text:'', visibility:'public', sensitive:false, account: acct, media_attachments: media, emojis:[], mentions:[], tags:[], reblogs_count:0, favourites_count:0, replies_count:0, favourited:false, reblogged:false, bookmarked:false, pinned:false, reblog:null, poll:null, card:null, application:{name:'kktjs'}, content_opened:true, media_opened:true, loading_avatar:false, loading_media:false, req_favourite:false, req_reblog:false, req_vote:false, caught_katsufilter:false });
    app.homes = [ st(2, [m(1), m(2), m(3)]), st(1, [m(9)]) ];
    app.$data.showHome = true;
    await app.$nextTick();
  });
  await page.waitForTimeout(300);

  const state = () => page.evaluate(() => {
    const vis = (sel) => { const el = document.querySelector(sel); return !!(el && getComputedStyle(el).display !== 'none'); };
    const img = document.querySelector('.fullimage');
    return {
      show: window.app.showMedia,
      idx: window.app.modal_media_index,
      listLen: (window.app.modal_media_list || []).length,
      src: img ? img.getAttribute('src') : null,
      prev: vis('.media-prev-btn'), next: vis('.media-next-btn'),
      prevIcon: !!document.querySelector('.media-prev-btn i.fa-chevron-left'),
      nextIcon: !!document.querySelector('.media-next-btn i.fa-chevron-right'),
      dlBtn: !!document.querySelector('.media-download-btn, .fullimage-wrap ~ * .fa-download, .modalbutton .fa-download'),
    };
  });

  // --- A: 3枚投稿の2枚目をクリック ---
  const thumbs = await page.$$('#home .media-wrapper a');
  await thumbs[1].click();
  await page.waitForTimeout(250);
  const a = await state();

  // --- B: 次 → 次（ループで1枚目へ）→ 前（3枚目へ）---
  await page.click('.media-next-btn');      await page.waitForTimeout(150);
  const b1 = await state();
  await page.click('.media-next-btn');      await page.waitForTimeout(150);
  const b2 = await state();
  await page.click('.media-prev-btn');      await page.waitForTimeout(150);
  const b3 = await state();

  // --- E: 閉じる ---
  await page.click('.media-close-btn');     await page.waitForTimeout(250);
  const e = await state();

  // --- C: 1枚投稿 ---
  const thumbs2 = await page.$$('#home .media-wrapper a');
  await thumbs2[3].click();
  await page.waitForTimeout(250);
  const c = await state();

  // --- F: 長押し保存の CSS（Chromium は touch-callout 未実装のため CSS ソースで確認）---
  const css = readFileSync(join(DOCS, 'css/style.css'), 'utf-8');
  const fullimageRule = (css.match(/\.fullimage\{[\s\S]*?\}/) || [''])[0];
  const calloutOk = /-webkit-touch-callout:\s*default/.test(fullimageRule);

  console.log('=== media viewer ===\n');
  console.log('A. 3枚投稿の2枚目を開く:', JSON.stringify(a));
  console.log('B. 次 →', b1.idx, (b1.src || '').split('/').pop(), '/ 次 →', b2.idx, '/ 前 →', b3.idx, '/ 表示継続', b3.show);
  console.log('C. 1枚投稿:', JSON.stringify(c));
  console.log('D. ダウンロードボタン有無:', a.dlBtn || c.dlBtn, '(expect false)');
  console.log('E. 閉じた後:', JSON.stringify({ show: e.show, listLen: e.listLen, idx: e.idx }));
  console.log('F. .fullimage の長押し保存許可:', calloutOk);

  if (!(a.show && a.idx === 1 && a.listLen === 3)) fail.push('A: viewer did not open on 2nd of 3');
  if (!/orig_2/.test(a.src || '')) fail.push('A: wrong image shown');
  if (!(a.prev && a.next)) fail.push('A: prev/next not visible for multi-image post');
  if (!(a.prevIcon && a.nextIcon)) fail.push('A: prev/next are not Font Awesome icons');
  if (!(b1.idx === 2 && /orig_3/.test(b1.src || ''))) fail.push('B: next did not move to 3rd');
  if (b2.idx !== 0) fail.push('B: next at end did not loop to first');
  if (b3.idx !== 2) fail.push('B: prev at start did not loop to last');
  if (!b3.show) fail.push('B: clicking arrows closed the viewer');
  if (!(c.show && c.listLen === 1)) fail.push('C: single-image viewer did not open');
  if (c.prev || c.next) fail.push('C: prev/next shown for single image');
  if (a.dlBtn || c.dlBtn) fail.push('D: download button should not exist');
  if (!(e.show === false && e.listLen === 0 && e.idx === 0)) fail.push('E: state not reset on close');
  if (!calloutOk) fail.push('F: long-press save not enabled on .fullimage');

  await page.close();
} finally {
  if (browser) await browser.close();
  server.close();
}
console.log('\n========================================');
if (fail.length) { console.log('RESULT: FAIL'); fail.forEach(f=>console.log('  - '+f)); process.exit(1); }
else { console.log('RESULT: PASS (prev/next only for multi-image posts; no download button; long-press save enabled)'); }
