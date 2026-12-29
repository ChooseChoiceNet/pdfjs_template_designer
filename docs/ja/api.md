# API リファレンス

[English](../en/api.md) | **日本語** ・ [README に戻る](../../README.md)

## `PdfTemplateDesigner`

デザイナー本体の React コンポーネントです。

```tsx
<PdfTemplateDesigner host={host} initialDesign={design} onChange={(d) => save(d)} style={{ height: '100vh' }} />
```

| props | 型 | 説明 |
| --- | --- | --- |
| `host` | `DesignerHost` | 必須。ファイル入出力・フォントなどの環境依存の処理 |
| `initialDesign` | `TemplateDesign` | 初期テンプレート。省略時は `host.storage` の自動保存 → サンプルの順 |
| `onChange` | `(design: TemplateDesign) => void` | 変更のたびに呼ばれる（文書の更新など） |
| `locale` | `'ja' \| 'en'` | 画面の言語。指定するとその言語で表示し、言語の切り替えトグルは出さない。新しいパーツの既定の文字・サンプルの言語にも使う |
| `defaultLocale` | `'ja' \| 'en'` | `locale` を省略したときの最初の言語（トグルで最後に選んだ言語 → これ → ブラウザの言語の順） |
| `onLocaleChange` | `(locale) => void` | トグルで言語を切り替えたときに呼ばれる |
| `className` / `style` | | ルート要素（`.pjd-root`）に付ける |

- 外から内容を差し替えるときは、`key` を変えて再マウントしてください（`initialDesign` は初回だけ使います）
- 高さは親要素に合わせて指定してください（`style={{ height: '100%' }}` など）
- 左右の欄の幅はブラウザ（localStorage の `pdfjs-template-designer.panes`）に記憶します
- `locale` を省略するとツールバーに言語の切り替えトグル（日本語 / English）が出ます。選んだ言語はブラウザ（localStorage の `pdfjs-template-designer.locale`）に記憶し、`loadLocaleChoice()` で読めます。言語を固定するときは `locale` を渡してください（ブラウザの言語に合わせて固定するなら `resolveLocale(navigator.language)`）。`resolveLocale(lang)` は `en` / `en-US` などなら `'en'`、それ以外は `'ja'` を返します。対応言語の一覧は `LOCALES`
- 画面の文言は `src/messages.en.ts` にあります（キーは日本語の原文。`tr()` に英訳の無い文言を渡すと型エラーになります）

## `DesignerHost`

デザイナーが外部（ブラウザ / Webview など）に頼る処理です。実行環境ごとに実装を渡します。

```ts
interface DesignerHost {
  loadFonts(): Promise<FontSet>
  saveFile(fileName: string, data: string | Uint8Array, mime: string): Promise<void>
  openFile?(accept: string): Promise<{ name: string; text: string } | null>
  storage?: { load(): string | null; save(text: string): void }
  pdfWorkerSrc?: string
  pdfCMapUrl?: string
  systemFontsAuto?: boolean
  listSystemFonts?(): Promise<SystemFont[]>
  loadSystemFont?(family: string, bold: boolean): Promise<Uint8Array | null>
}
```

| メンバー | 説明 |
| --- | --- |
| `loadFonts()` | PDF 生成と画面表示に使う同梱フォント（`gothic` / `gothicBold` / `mincho` / `minchoBold`）。画面には `FontFace` として登録される |
| `saveFile(name, data, mime)` | テンプレート（`.pdfjs`）や PDF を保存する。ブラウザではダウンロード |
| `openFile(accept)` | ファイルを開く。未定義なら「開く」ボタンを出さない |
| `storage` | 自動保存の保存先。未定義なら自動保存しない |
| `pdfWorkerSrc` | pdf.js のワーカー URL（プレビュー用） |
| `pdfCMapUrl` | pdf.js の CMap（`pdfjs-dist/cmaps/`）の URL。末尾は `/`。フォントを埋め込まない PDF をプレビューするのに必要 |
| `systemFontsAuto` | 起動時にシステムフォントの一覧を読み込む（許可が要らない環境向け）。既定では、フォントの選択肢で「システムのフォントを読み込む…」を選んだときに読み込む |
| `listSystemFonts()` | システムのフォント一覧（`{ family, label? }[]`）。未定義ならシステムフォントを選べない |
| `loadSystemFont(family, bold)` | PDF に埋め込むフォントファイル。TTC は 1 書体を取り出した単体フォントを返す。太字が無ければ `null`（重ね描きで太らせる） |

`SystemFont`: `{ family: string; label?: string }`。`family` はテンプレートに保存され、CSS の `font-family` にも使われます。`label` は表示名（日本語名など）です。

## `createBrowserHost(options)`

ブラウザ用の標準ホストを作ります。

| オプション | 説明 |
| --- | --- |
| `fonts` | 同梱フォントの URL（`{ gothic?, gothicBold?, mincho?, minchoBold? }`） |
| `storageKey` | `localStorage` のキー。省略すると自動保存しない |
| `pdfWorkerSrc` | pdf.js のワーカー URL |
| `pdfCMapUrl` | pdf.js の CMap の URL |

- 保存はダウンロード、開くは `<input type="file">`、自動保存は `localStorage` です
- システムフォントは [Local Font Access API](https://developer.mozilla.org/docs/Web/API/Window/queryLocalFonts)（`queryLocalFonts`。Chrome / Edge）を使います。初回は許可を求められます。対応していないブラウザでは選べません

### `browserSystemFonts()`

`queryLocalFonts` を使う `listSystemFonts` / `loadSystemFont` の実装だけを返します。独自のホストに組み込むときに使います。

```ts
const host: DesignerHost = { ...myHost, ...browserSystemFonts() }
```

## テーマ（CSS 変数）

色などは `.pjd-root` の CSS 変数で変えられます。

| 変数 | 用途 |
| --- | --- |
| `--pjd-bg` | 全体の背景 |
| `--pjd-panel` / `--pjd-panel-alt` | パネルの背景 |
| `--pjd-stage` | キャンバスの周りの背景 |
| `--pjd-text` / `--pjd-muted` | 文字色 / 補足の文字色 |
| `--pjd-border` | 枠線 |
| `--pjd-accent` / `--pjd-accent-soft` / `--pjd-accent-text` | 強調色 / 薄い強調色 / 強調色の上の文字 |
| `--pjd-danger` | 削除などの警告色 |
| `--pjd-select` | パネル内の選択色 |
| `--pjd-sel` | キャンバス上の選択色（用紙は白いので、テーマに合わせないことを推奨） |
| `--pjd-header` / `--pjd-content` / `--pjd-footer` | セクションの背景 |
| `--pjd-input-bg` / `--pjd-input-text` / `--pjd-input-border` | 入力欄の背景 / 文字 / 枠線 |
| `--pjd-input-cell` | 表形式の入力欄の背景（既定は透明） |
| `--pjd-radius` | 角丸 |
| `--pjd-font` | UI のフォント |

```css
.pjd-root.my-theme {
  --pjd-accent: #0b6bcb;
  --pjd-accent-soft: #e3f0fd;
}
```

## 組み込み先の CSS との関係

組み込み先のページの CSS（`aside { width: 240px }` や `#main button { … }` など）は、デザイナーの中には効きません。

- デザイナーの中の要素は、ページの指定をいったん打ち消してから、同梱の `designer.css` の指定を当てます。ID を1つ使った指定にも負けません
- 例外は、ページ側の `!important` と、ID を2つ以上重ねた指定です。デザイナーの中に当たらないようにしてください
- 見た目を変えるときは、上の CSS 変数を使ってください。`.pjd-btn` などを直接指定しても効きません
- 文字の書体だけは、ページのものを引き継ぎます。変えるときは `--pjd-font` を指定してください
- 並べ方は、画面ではなくデザイナー自身の幅で決まります。720px より狭いと、3つの欄を縦に並べます

## VS Code / Cursor などに組み込む

[VS Code 拡張](https://github.com/ChooseChoiceNet/pdfjs_template_designer_extension) が実装例です。

1. 拡張側で `.pdfjs` 用の `CustomTextEditorProvider` を登録し、Webview にこのデザイナーのバンドル（React + CSS）を読み込む
2. Webview 内では、`postMessage` で拡張側に処理を委譲する `DesignerHost` を実装する
   - `saveFile` → `showSaveDialog` + `workspace.fs.writeFile`
   - `openFile` → `showOpenDialog`
   - `loadFonts` → 拡張に同梱したフォントを `asWebviewUri` で fetch
   - `listSystemFonts` / `loadSystemFont` → 拡張側（Node）でフォントフォルダーを走査（`readFontFaces` / `extractFont` / `pickFace`）
   - `storage` は不要（文書そのものが保存先）
3. `initialDesign` に文書の内容（`parseDesign(document.getText())`）を渡し、`onChange` の内容を `WorkspaceEdit` で文書に反映する。文書が外部で変わったら `key` を変えて再マウントする
4. Webview の CSP で、フォントの `blob:` / `data:`、pdf.js のワーカー（`blob:`）、CMap の取得（`connect-src`）を許可する
5. テーマは `.pjd-root` の CSS 変数を `--vscode-*` に割り当てる
