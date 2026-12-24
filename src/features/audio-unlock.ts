// 通知音の有効化（AudioContext のアンロック）。
//
// ブラウザ（特に iOS Safari）は、ページを開いてから一度もユーザー操作がないと音を鳴らせない。
// この許可はページ読み込みごとにリセットされ、設定として保存することはできない。
// 以前は毎回「タップして通知音を有効化」という通知を出して押してもらっていたが、
// 必要なのは「どこかを操作すること」だけなので、普段の操作に相乗りして裏で有効化する。
//
// iOS では別アプリや通話で AudioContext が interrupted / suspended に戻ることがあるため、
// 一度きりではなく監視を続け、止まっていれば次の操作で復帰させる。
// 通知音の設定が OFF のときは何もしない。

// ユーザー操作として認められるイベント（touchstart は iOS で認められないため使わない）。
const GESTURE_EVENTS = ['touchend', 'pointerup', 'click', 'keydown'];

function unlock(): void {
  const w = window as any;
  const context = w.__kktjsAudioContext as AudioContext | undefined;
  if (!context || context.state === 'running' || context.state === 'closed') return;
  if (!w.app || w.app.optThemeSound === 'off') return;
  // 操作として認められなかった場合は失敗するか保留になる。次の操作でまた試すので無視してよい。
  context.resume().catch(function () { /* noop */ });
}

export function initAudioUnlock(): void {
  GESTURE_EVENTS.forEach(function (name) {
    // 途中で stopPropagation されても届くよう capture で受ける。
    window.addEventListener(name, unlock, { capture: true, passive: true });
  });
}
