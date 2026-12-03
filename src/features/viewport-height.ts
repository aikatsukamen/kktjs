// iOS ビューポート高さ補正。
// iOS Safari では 100vh がアドレスバーを隠した最大ビューポート基準で計算されるため、
// 表示中の実高さを CSS 変数 --vh（= 高さの 1%）として与え、
// CSS 側で calc(var(--vh) * 100) として使う。
//
// 以前は window.innerHeight を測って px の固定値で書き込んでいたが、
// 別タブへ切り替える途中（タブ一覧のアニメーションやツールバー展開中）に resize が
// 発火し、その瞬間の小さい高さで固定されることがあった。タブへ戻ったときは
// pageshow（bfcache 復帰時のみ）も resize も来ないことがあり、画面の下に余白が
// 残ったままになる（リロードで直る）。
//
// 対策:
//   1. dvh 対応ブラウザ（iOS Safari 15.4+ / Chrome 108+）では --vh に 1dvh を設定する。
//      ブラウザが常に現在の表示領域へ追従するため、JS の計測タイミングに依存しない。
//   2. 非対応ブラウザは innerHeight 計測を続けるが、非表示中の計測は無視し、
//      タブ復帰時（visibilitychange / focus）に遅延を挟んで数回測り直す。

const REMEASURE_DELAYS = [100, 400, 1000];

function supportsDvh(): boolean {
  try {
    return typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('height', '100dvh');
  } catch {
    return false;
  }
}

function setVH(): void {
  // 非表示中（タブ切り替え中など）の高さは信用できないので書き込まない。
  if (document.hidden) return;
  const h = window.innerHeight;
  if (!h) return;
  document.documentElement.style.setProperty('--vh', h * 0.01 + 'px');
  document.documentElement.style.setProperty('--app-height', h + 'px');
}

function remeasureSoon(): void {
  setVH();
  REMEASURE_DELAYS.forEach(function (ms) { setTimeout(setVH, ms); });
}

export function initViewportHeight(): void {
  if (supportsDvh()) {
    document.documentElement.style.setProperty('--vh', '1dvh');
    document.documentElement.style.setProperty('--app-height', '100dvh');
    return;
  }

  setVH();
  window.addEventListener('resize', setVH);
  window.addEventListener('orientationchange', function () {
    // iOS ではアドレスバーのリサイズが orientationchange より遅れることがあるため再計測。
    setVH();
    setTimeout(setVH, 300);
  });
  // bfcache 復帰など resize が来ないケースの保険。
  window.addEventListener('pageshow', remeasureSoon);
  // タブ/アプリ切り替えからの復帰。resize が来ないことがあるので必ず測り直す。
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') remeasureSoon();
  });
  window.addEventListener('focus', remeasureSoon);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', setVH);
  }
}
