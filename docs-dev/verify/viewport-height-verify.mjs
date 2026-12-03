// viewport-height-verify.mjs — タブ切り替えから戻ったとき、画面高さ(--vh)が実際の表示領域に戻るか検証する。
//
// 実機症状: 別タブへ行って戻ると、アプリの高さが縮んだまま下に余白が出る（リロードで直る）。
// 原因: 切り替え途中の小さい innerHeight で --vh が px 固定され、復帰時に resize が来ないと残る。
//
//   A. dvh 対応ブラウザ: --vh が 1dvh になり、ビューポートが変わると resize イベントなしでも
//      アプリの高さ（.column 等）が追従する
//   B. dvh 非対応ブラウザ（CSS.supports を偽装）:
//      B1. 小さい高さで --vh が固定された状態から、resize を出さずに実寸を戻し、
//          visibilitychange(visible) を送ると --vh が実寸に戻る
//      B2. 非表示中に発火した resize の小さい値は採用しない
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { join, extname } from 'node:path';

const DOCS = process.argv[2] || '/home/claude/kktjs/docs';
const PORT = 5260;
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

function commonInit(noDvh) {
  return ({ noDvh }) => {
    class FakeWS { constructor(){ this.readyState=0; setTimeout(()=>{this.readyState=1; this.onopen&&this.onopen({});},0);} send(){} close(){this.readyState=3;} addEventListener(){} removeEventListener(){} }
    FakeWS.OPEN=1; window.WebSocket = FakeWS;
    const OX = window.XMLHttpRequest;
    window.XMLHttpRequest = function () { const x = new OX(); x.send = function () {}; return x; };
    window.XMLHttpRequest.DONE = 4;
    window.fetch = () => Promise.resolve(new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } }));
    localStorage.setItem('at', JSON.stringify({ access_token: 'T', token_type: 'Bearer' }));
    localStorage.setItem('work_user', JSON.stringify({ id:'1', username:'t', acct:'t', display_name:'T', avatar:'', avatar_static:'', emojis:[], note:'', bot:false, locked:false, domain:'', created_at:'2020-01-01T00:00:00Z' }));
    localStorage.setItem('conf_std', JSON.stringify({ ver: 999 }));
    if (noDvh) {
      const orig = CSS.supports.bind(CSS);
      CSS.supports = function (a, b) { if (String(b || a).indexOf('dvh') >= 0) return false; return orig(a, b); };
    }
    // resize の抑止（実機で「復帰時に resize が来ない」状況を再現する）
    window.__blockResize = false;
    const block = (e) => { if (window.__blockResize) e.stopImmediatePropagation(); };
    window.addEventListener('resize', block, true);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', block, true);
    // document.hidden を制御可能にする
    window.__hidden = false;
    Object.defineProperty(document, 'hidden', { get: () => window.__hidden, configurable: true });
    Object.defineProperty(document, 'visibilityState', { get: () => (window.__hidden ? 'hidden' : 'visible'), configurable: true });
  };
}

const vhOf = (page) => page.evaluate(() => document.documentElement.style.getPropertyValue('--vh').trim());
const hOf = (page) => page.evaluate(() => {
  // --vh*100 が実際に何 px になるかを測る
  const p = document.createElement('div');
  p.style.cssText = 'position:absolute;visibility:hidden;height:calc(var(--vh, 1vh) * 100)';
  document.body.appendChild(p);
  const h = p.getBoundingClientRect().height;
  p.remove();
  return Math.round(h);
});

const fail = [];
let browser;
const out = {};
try {
  browser = await chromium.launch({ executablePath: EXE, headless: true,
    args: ['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--disable-gpu'] });

  // ---------- A: dvh 対応 ----------
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await page.addInitScript(commonInit(), { noDvh: false });
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.waitForTimeout(700);
    out.A_vh = await vhOf(page);
    await page.evaluate(() => { window.__blockResize = true; });
    await page.setViewportSize({ width: 390, height: 500 });
    await page.waitForTimeout(200);
    out.A_h500 = await hOf(page);
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(200);
    out.A_h800 = await hOf(page);
    await page.close();
  }

  // ---------- B: dvh 非対応 ----------
  {
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await page.addInitScript(commonInit(), { noDvh: true });
    await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
    await page.waitForTimeout(700);
    out.B_vhInit = await vhOf(page);

    // B1: 切り替え途中の小さい高さで固定された状態を作る（表示中に resize が来て 500 で固定）
    await page.setViewportSize({ width: 390, height: 500 });
    await page.waitForTimeout(250);
    out.B1_stale = await vhOf(page);
    // 実寸は 800 に戻るが resize は来ない（実機の状況）
    await page.evaluate(() => { window.__blockResize = true; });
    await page.setViewportSize({ width: 390, height: 800 });
    await page.waitForTimeout(250);
    out.B1_beforeReturn = await vhOf(page);
    // タブ復帰
    await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
    await page.waitForTimeout(1300);
    out.B1_afterReturn = await vhOf(page);

    // B2: 非表示中の resize は無視
    await page.evaluate(() => { window.__blockResize = false; window.__hidden = true; });
    await page.setViewportSize({ width: 390, height: 300 });
    await page.waitForTimeout(250);
    out.B2_whileHidden = await vhOf(page);
    await page.close();
  }

  console.log('=== viewport height after tab switch ===\n');
  console.log('A. dvh 対応: --vh =', out.A_vh, '(expect 1dvh)');
  console.log('   resize 無しでビューポート 500 → 高さ', out.A_h500, '/ 800 → 高さ', out.A_h800, '(expect 500 / 800)');
  console.log('B. dvh 非対応: 初期 --vh =', out.B_vhInit, '(expect 8px)');
  console.log('   B1. 小さい値で固定:', out.B1_stale, '→ 実寸 800 に戻っても resize 無し:', out.B1_beforeReturn, '→ タブ復帰後:', out.B1_afterReturn, '(expect 8px)');
  console.log('   B2. 非表示中に 300 へ resize:', out.B2_whileHidden, '(expect 8px のまま)');

  if (out.A_vh !== '1dvh') fail.push('A: --vh is not 1dvh on dvh-capable browser');
  if (out.A_h500 !== 500 || out.A_h800 !== 800) fail.push('A: app height did not follow viewport without resize');
  if (out.B_vhInit !== '8px') fail.push('B: initial --vh wrong');
  if (out.B1_stale !== '5px') fail.push('B1: setup failed (stale value not reproduced)');
  if (out.B1_afterReturn !== '8px') fail.push('B1: --vh not restored on returning to the tab (the reported bug)');
  if (out.B2_whileHidden !== '8px') fail.push('B2: resize while hidden overwrote --vh');
} finally {
  if (browser) await browser.close();
  server.close();
}
console.log('\n========================================');
if (fail.length) { console.log('RESULT: FAIL'); fail.forEach(f=>console.log('  - '+f)); process.exit(1); }
else { console.log('RESULT: PASS (--vh follows the real viewport after returning to the tab)'); }
