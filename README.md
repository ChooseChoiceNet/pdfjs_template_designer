# @pdfjs-template/designer

[English](./README.en.md) | **日本語**

PDF テンプレート（`.pdfjs`）を GUI で作る React コンポーネントです。
PDF の生成は [`@pdfjs-template/core`](../pdfjs-template)、プレビューは [PDF.js（pdfjs-dist）](https://github.com/mozilla/pdf.js) を使います。
UI ライブラリには依存せず、スタイルは同梱の CSS（`.pjd-` 接頭辞）だけで完結します。ブラウザのほか、VS Code / Cursor の Webview でも動きます（[拡張](../pdfjs-template-vscode)）。

> 画面は日本語（既定）と英語に対応しています。英語にするときは `locale="en"` を渡してください。

## 主な機能

- ヘッダー / コンテンツ / フッターのセクションと、ラベル・日時・タイトル・住所・電話番号・宛先・表・線・画像・図形のパーツをドラッグ＆ドロップで配置
- 移動・リサイズ・複製・削除、元に戻す / やり直し、方眼への吸着、近くのパーツの辺・角への吸着（Mac は ⌘、Windows は Alt で解除）
- 複数選択して、左・中央・右 / 上・中央・下揃え、等間隔、幅・高さ揃え、セクションの幅いっぱい・中央へ。共通のプロパティだけをまとめて変更
- 線は端をドラッグして自由な向きに。図形などの角・辺の中央に接続すると、相手を動かしても付いてくる。端の形（矢印・丸・四角・ひし形）
- 表: 複数行の見出し / フッター、結合、セルごとの書式・画像・図形、縦方向の表
- 重なり順の変更、画像（JPEG / PNG / BMP / SVG）の読み込み
- フォントは同梱のゴシック / 明朝とシステムのフォントから選択。ダウンロード時にフォントごとの埋め込みと PDF バージョン（1.3〜2.0）を選択
- 変数の一覧、ダミーデータ・設定値の入力（フォーム / JSON）、PDF.js でのプレビュー、PDF のダウンロード
- ページ設定（用紙・向き・余白・ヘッダー / フッターを出すページ）、テンプレート名、自動保存

## インストール

```bash
npm install @pdfjs-template/designer @pdfjs-template/core pdfjs-dist react react-dom pdf-lib @pdf-lib/fontkit
```

## 使い方

```tsx
import { createBrowserHost, PdfTemplateDesigner } from '@pdfjs-template/designer'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

const host = createBrowserHost({
  fonts: {
    gothic: '/fonts/BIZUDPGothic-Regular.ttf',
    gothicBold: '/fonts/BIZUDPGothic-Bold.ttf',
    mincho: '/fonts/BIZUDPMincho-Regular.ttf',
  },
  storageKey: 'my-app.pdfTemplate', // 自動保存（省略可）
  pdfWorkerSrc: workerUrl,
  pdfCMapUrl: '/pdfjs/cmaps/', // pdfjs-dist/cmaps を配信した URL（埋め込まないフォントのプレビュー用）
})

export function App() {
  return <PdfTemplateDesigner host={host} style={{ height: '100vh' }} />
}
```

画面の言語: `locale` に `'ja'`（既定）か `'en'` を指定します。新しいパーツの既定の文字とサンプルのテンプレートの言語も切り替わります。ブラウザの言語に合わせるときは `resolveLocale` を使います（`en*` なら英語、それ以外は日本語）。

```tsx
import { resolveLocale } from '@pdfjs-template/designer'

<PdfTemplateDesigner host={host} locale={resolveLocale(navigator.language)} />
```

スタイル（`designer.css`）はコンポーネントから読み込まれます。CSS を扱えるバンドラー（Vite など）で使ってください。

## ドキュメント

| ドキュメント | 内容 |
| --- | --- |
| [API リファレンス](./docs/ja/api.md) | `PdfTemplateDesigner` の props、`DesignerHost`、`createBrowserHost`、テーマ（CSS 変数）、VS Code などへの組み込み |
| [操作ガイド](./docs/ja/user-guide.md) | 画面の構成、パーツの配置・編集、複数選択・揃える、線の接続、吸着、フォント、プレビューとダウンロード、ショートカット |

## ライセンス

[Apache License 2.0](./LICENSE)
