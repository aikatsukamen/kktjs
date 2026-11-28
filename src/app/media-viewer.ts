// 画像/動画の拡大表示（メディアビューア）。
//
// 以前の拡大表示は modal_media（表示中の 1 件）しか持たず、同じ投稿の他の添付へ
// 移動する手段がなかった。サムネイルのクリック時に添付一覧ごと受け取り、前後移動を提供する。
//
// 保存ボタンは設けない。files.kirakiratter.com の Access-Control-Allow-Origin が
// https://kirakiratter.com 固定のため、kktjs（aikatsukamen.github.io）からは画像を fetch で
// 取得できず、ボタンからの直接保存は実現できない。保存は拡大表示の画像を長押しで行う
// （.fullimage で -webkit-touch-callout を許可済み）。
//
// 状態（$data）:
//   modal_media       … 表示中のメディア（テンプレートは従来どおりこれを描画する）
//   modal_media_list  … 同じ投稿の添付一覧（前後移動用）
//   modal_media_index … modal_media_list 内での位置
import type { KktjsApp } from '../types/kktjs-app';

type A = any;

/** サムネイルのクリックから拡大表示を開く。list は同じ投稿の添付一覧（v-for の元配列）。 */
export function openMediaViewer(app: KktjsApp, media: any, list?: any[]): void {
  const a = app as A;
  const arr = Array.isArray(list) && list.length > 0 ? list.slice() : [media];
  let idx = arr.indexOf(media);
  if (idx < 0) {
    // Vue の proxy 経由で同一性が崩れた場合に備え、id / url で照合する。
    idx = arr.findIndex(function (m: any) {
      return m && media && ((m.id != null && m.id === media.id) || (m.url && m.url === media.url));
    });
  }
  if (idx < 0) idx = 0;
  a.modal_media_list = arr;
  a.modal_media_index = idx;
  a.modal_media = arr[idx];
  a.showMedia = true;
}

/** 前後の添付へ移動する（delta = -1 / +1）。端では反対側へループする。 */
export function stepMedia(app: KktjsApp, delta: number): void {
  const a = app as A;
  const arr: any[] = a.modal_media_list || [];
  if (arr.length < 2) return;
  const n = arr.length;
  const idx = (((a.modal_media_index || 0) + delta) % n + n) % n;
  a.modal_media_index = idx;
  a.modal_media = arr[idx];
}

/** 拡大表示を閉じて状態を初期化する。 */
export function closeMediaViewer(app: KktjsApp): void {
  const a = app as A;
  a.showMedia = false;
  a.modal_media = '';
  a.modal_media_list = [];
  a.modal_media_index = 0;
}
