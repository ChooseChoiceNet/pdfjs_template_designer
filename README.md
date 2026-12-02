# @pdfjs-template/designer

[English](./README.en.md) | **日本語**

PDF テンプレート（`.pdfjs`）を GUI で作る React コンポーネントです。
PDF の生成は [`@pdfjs-template/core`](https://github.com/ChooseChoiceNet/pdfjs_template_core)、プレビューは [PDF.js（pdfjs-dist）](https://github.com/mozilla/pdf.js) を使います。
UI ライブラリには依存せず、スタイルは同梱の CSS（`.pjd-` 接頭辞）だけで完結します。ブラウザのほか、VS Code / Cursor の Webview でも動きます（[拡張](https://github.com/ChooseChoiceNet/pdfjs_template_designer_extension)）。

> 画面は日本語と英語に対応しています。`locale` を渡すとその言語で表示し、渡さなければツールバーの切り替えトグルで選べます。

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

## 関連プロジェクト

| リポジトリ | パッケージ | 役割 |
| --- | --- | --- |
| [pdfjs_template_core](https://github.com/ChooseChoiceNet/pdfjs_template_core) | `@pdfjs-template/core` | テンプレート（`.pdfjs`）の読み書きと PDF の生成。UI を持たないライブラリ |
| **pdfjs_template_designer** （このリポジトリ） | `@pdfjs-template/designer` | テンプレートを GUI で作る React コンポーネント。PDF の生成とプレビューに core を使う |
| [pdfjs_template_designer_extension](https://github.com/ChooseChoiceNet/pdfjs_template_designer_extension) | VS Code / Cursor 拡張 | `.pdfjs` をエディターで開くとデザイナー（designer）が起動する。PDF の出力には core を使う |

依存の向き: `core` ← `designer` ← 拡張（拡張は designer と core を同梱してビルドします）。

## インストール

npm には公開していないため、GitHub から入れます（`#v0.1.0` はタグ。`#main` で最新）。

```bash
npm install github:ChooseChoiceNet/pdfjs_template_designer#v0.1.0 pdfjs-dist react react-dom pdf-lib @pdf-lib/fontkit
```

[Releases](https://github.com/ChooseChoiceNet/pdfjs_template_designer/releases) に置いたパッケージ（`.tgz`）から入れることもできます。

```bash
npm install https://github.com/ChooseChoiceNet/pdfjs_template_designer/releases/download/v0.1.0/pdfjs-template-designer-0.1.0.tgz pdfjs-dist react react-dom pdf-lib @pdf-lib/fontkit
```

- パッケージ名は `@pdfjs-template/designer` です
- [`@pdfjs-template/core`](https://github.com/ChooseChoiceNet/pdfjs_template_core) は依存関係として GitHub から自動で入ります
- `pdfjs-dist`（プレビュー）・`react` / `react-dom`（18 以降）・`pdf-lib` / `@pdf-lib/fontkit`（PDF 生成）は peerDependencies なので一緒に入れてください
- TypeScript のソース（`src/index.ts`）と CSS をそのまま公開しています。Vite などのバンドラーで使ってください
- 日本語フォント（例: [BIZ UDPGothic / BIZ UDPMincho](https://fonts.google.com/?query=BIZ+UDP)、SIL OFL 1.1）のファイルをアプリから配信し、`createBrowserHost` の `fonts` に URL を指定します（下の例）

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

画面の言語: `locale` に `'ja'` か `'en'` を指定すると、その言語で表示し、言語の切り替えトグルは出しません。省略するとツールバーにトグル（日本語 / English）が出ます（最初は前回選んだ言語、なければブラウザの言語）。新しいパーツの既定の文字とサンプルのテンプレートの言語も切り替わります。ブラウザの言語に固定するときは `resolveLocale` を使います（`en*` なら英語、それ以外は日本語）。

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
