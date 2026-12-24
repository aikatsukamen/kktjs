// audio-unlock-verify.mjs — 通知音の有効化がバナーなしで行われることを検証する。
//   A. iOS で開いても「タップして通知音を有効化」が出ない
//   B. 未操作の間に届いた通知音は、最初の操作時にまとめて鳴らない
//   C. 画面のどこかをタップすると AudioContext が running になり、以後の通知音が鳴る
//   D. 停止(suspended)に戻っても、次のタップで復帰する
//   E. 通知音 OFF ではタップしても有効化しない
// 注意: playwright の evaluate はユーザー操作扱いになるため、操作前の確認は
//       ページ内タイマー + console 出力で行う。
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { join, extname } from 'node:path';

const DOCS = process.argv[2] || '/home/claude/kktjs/docs';
const PORT = 5261;
const EXE = '/opt/pw-browsers/chromium-1243/chrome-linux64/chrome';
const MIME = { '.html':'text/html','.js':'text/javascript','.css':'text/css','.png':'image/png','.mp3':'audio/mpeg','.woff2':'font/woff2' };
const server = createServer((req, res) => {
  let u = decodeURIComponent((req.url || '/').split('?')[0]);
  if (u.endsWith('/')) u += 'index.html';
  const fp = join(DOCS, u);
  if (!fp.startsWith(DOCS) || !existsSync(fp)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': MIME[extname(fp)] || 'application/octet-stream' });
  createReadStream(fp).pipe(res);
});
await new Promise(r => server.listen(PORT, r));

const init = ({ sound }) => {
  class FakeWS { constructor(){ this.readyState=0; } send(){} close(){} addEventListener(){} removeEventListener(){} }
  window.WebSocket = FakeWS;
  // API は送らない。通知音ファイルだけ本物を読む。
  const open = XMLHttpRequest.prototype.open, send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (m, u, ...r) { this.__u = String(u); return open.call(this, m, u, ...r); };
  XMLHttpRequest.prototype.send = function (b) { if (/\.mp3/.test(this.__u)) return send.call(this, b); };
  localStorage.setItem('at', JSON.stringify('T'));
  localStorage.setItem('work_user', JSON.stringify({ id:'1', username:'t', acct:'t', display_name:'T', avatar:'', avatar_static:'', emojis:[], note:'' }));
  localStorage.setItem('conf_std', JSON.stringify({ ver: 999, boop: sound }));
  window.__plays = 0;
  const st = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...a) { window.__plays++; return st.apply(this, a); };
  const report = (tag) => console.log('PROBE ' + JSON.stringify({ tag, state: window.__kktjsAudioContext.state, plays: window.__plays, text: window.app.result_text, ua: window.app.ua }));
  // 未操作のまま通知音を3回要求
  setTimeout(() => { for (let i = 0; i < 3; i++) window.app.playSound('sound'); }, 1500);
  setTimeout(() => report('before'), 1900);
};

const fail = [];
const browser = await chromium.launch({ executablePath: EXE, headless: true,
  args: ['--no-sandbox','--disable-gpu','--autoplay-policy=document-user-activation-required'] });
async function run(sound) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  const probes = {};
  page.on('console', m => { const t = m.text(); if (t.startsWith('PROBE ')) { const o = JSON.parse(t.slice(6)); probes[o.tag] = o; } });
  await page.addInitScript(init, { sound });
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'load' });
  await page.waitForTimeout(2800);
  const state = () => page.evaluate(() => ({ state: window.__kktjsAudioContext.state, plays: window.__plays }));
  await page.touchscreen.tap(200, 500);   // バナーではない場所
  await page.waitForTimeout(400);
  const tapped = await state();
  let played, suspended, resumed;
  if (sound !== 'off') {
    await page.evaluate(() => window.app.playSound('sound')); await page.waitForTimeout(150);
    played = await state();
    await page.evaluate(() => window.__kktjsAudioContext.suspend()); await page.waitForTimeout(150);
    suspended = await state();
    await page.touchscreen.tap(200, 500); await page.waitForTimeout(400);
    resumed = await state();
  }
  await ctx.close();
  return { before: probes.before, tapped, played, suspended, resumed };
}
try {
  const on = await run(''), off = await run('off');
  console.log('ON :', JSON.stringify(on)); console.log('OFF:', JSON.stringify(off));
  if (on.before?.ua !== 'ios' || on.before?.state !== 'suspended') fail.push('前提: iOS・未操作の停止状態を再現できていない');
  if (/タップして/.test(on.before?.text || '')) fail.push('A: バナーが表示された');
  if (on.before?.plays !== 0 || on.tapped.plays !== 0) fail.push('B: 未操作中の通知音が鳴った/溜まった');
  if (on.tapped.state !== 'running') fail.push('C: タップで有効化されない');
  if (on.played?.plays !== 1) fail.push('C: 有効化後に通知音が鳴らない');
  if (on.suspended?.state !== 'suspended' || on.resumed?.state !== 'running') fail.push('D: 停止後に復帰しない');
  if (off.tapped.state === 'running') fail.push('E: OFF なのに有効化された');
} finally { await browser.close(); server.close(); }
if (fail.length) { console.log('RESULT: FAIL'); fail.forEach(f => console.log('  - ' + f)); process.exit(1); }
console.log('RESULT: PASS (no banner; sound unlocks on any tap; nothing queued; OFF respected)');
