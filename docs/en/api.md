# API reference

**English** | [日本語](../ja/api.md) ・ [Back to README](../../README.en.md)

## `PdfTemplateDesigner`

The designer React component.

```tsx
<PdfTemplateDesigner host={host} initialDesign={design} onChange={(d) => save(d)} style={{ height: '100vh' }} />
```

| Prop | Type | Description |
| --- | --- | --- |
| `host` | `DesignerHost` | Required. Environment-specific operations such as file I/O and fonts |
| `initialDesign` | `TemplateDesign` | Initial template. When omitted: the autosave in `host.storage`, then a sample |
| `onChange` | `(design: TemplateDesign) => void` | Called on every change (e.g. to update a document) |
| `locale` | `'ja' \| 'en'` | UI language. When given, the UI stays in it and the language toggle is hidden. Also used for the default texts of new parts and for the sample |
| `defaultLocale` | `'ja' \| 'en'` | First language when `locale` is omitted (the last choice of the toggle, then this, then the browser language) |
| `onLocaleChange` | `(locale) => void` | Called when the user switches the language with the toggle |
| `className` / `style` | | Applied to the root element (`.pjd-root`) |

- To replace the content from outside, remount with a new `key` (`initialDesign` is used only once)
- Give the component a height that fits its parent (e.g. `style={{ height: '100%' }}`)
- The widths of the side panes are kept in the browser (localStorage `pdfjs-template-designer.panes`)
- Without `locale` the toolbar shows a language toggle (日本語 / English). The choice is kept in the browser (localStorage `pdfjs-template-designer.locale`) and can be read with `loadLocaleChoice()`. To fix the language, pass `locale` (to fix it to the browser language, `resolveLocale(navigator.language)`): `resolveLocale(lang)` returns `'en'` for `en`, `en-US`, etc. and `'ja'` otherwise. `LOCALES` lists the supported locales
- UI texts live in `src/messages.en.ts` (keys are the Japanese source texts; passing `tr()` a text without an English entry is a type error)

## `DesignerHost`

Operations the designer delegates to its environment (a browser, a webview, …). Pass an implementation for each environment.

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

| Member | Description |
| --- | --- |
| `loadFonts()` | Bundled fonts (`gothic` / `gothicBold` / `mincho` / `minchoBold`) used for PDF output and on screen (registered as `FontFace`s) |
| `saveFile(name, data, mime)` | Save a template (`.pdfjs`) or a PDF. A download in browsers |
| `openFile(accept)` | Open a file. When undefined, the "open" button is hidden |
| `storage` | Where to autosave. When undefined, there is no autosave |
| `pdfWorkerSrc` | URL of the pdf.js worker (for the preview) |
| `pdfCMapUrl` | URL of the pdf.js CMaps (`pdfjs-dist/cmaps/`), ending with `/`. Required to preview PDFs whose fonts are not embedded |
| `systemFontsAuto` | Load the system font list on startup (for environments that need no permission). By default it is loaded when "load system fonts…" is chosen in the font list |
| `listSystemFonts()` | List the system fonts (`{ family, label? }[]`). When undefined, system fonts are not available |
| `loadSystemFont(family, bold)` | Font file to embed in the PDF. For a TTC, return the face extracted as a standalone font. `null` when there is no bold face (bold is simulated) |

`SystemFont`: `{ family: string; label?: string }`. `family` is stored in the template and used as the CSS `font-family`; `label` is a display name (e.g. a Japanese name).

## `createBrowserHost(options)`

Create the default host for browsers.

| Option | Description |
| --- | --- |
| `fonts` | URLs of the bundled fonts (`{ gothic?, gothicBold?, mincho?, minchoBold? }`) |
| `storageKey` | `localStorage` key. Omit to disable autosave |
| `pdfWorkerSrc` | URL of the pdf.js worker |
| `pdfCMapUrl` | URL of the pdf.js CMaps |

- Saving is a download, opening uses `<input type="file">`, autosave uses `localStorage`
- System fonts use the [Local Font Access API](https://developer.mozilla.org/docs/Web/API/Window/queryLocalFonts) (`queryLocalFonts`, Chrome / Edge), which asks for permission the first time. Other browsers cannot choose system fonts

### `browserSystemFonts()`

Return only the `listSystemFonts` / `loadSystemFont` implementation based on `queryLocalFonts`, for use in your own host.

```ts
const host: DesignerHost = { ...myHost, ...browserSystemFonts() }
```

## Theming (CSS variables)

Colors and more can be changed with CSS variables on `.pjd-root`.

| Variable | Used for |
| --- | --- |
| `--pjd-bg` | Overall background |
| `--pjd-panel` / `--pjd-panel-alt` | Panel backgrounds |
| `--pjd-stage` | Background around the canvas |
| `--pjd-text` / `--pjd-muted` | Text / secondary text |
| `--pjd-border` | Borders |
| `--pjd-accent` / `--pjd-accent-soft` / `--pjd-accent-text` | Accent / light accent / text on the accent |
| `--pjd-danger` | Destructive actions |
| `--pjd-select` | Selection in panels |
| `--pjd-sel` | Selection on the canvas (the paper is white, so do not follow the theme) |
| `--pjd-header` / `--pjd-content` / `--pjd-footer` | Section backgrounds |
| `--pjd-input-bg` / `--pjd-input-text` / `--pjd-input-border` | Background / text / border of input fields |
| `--pjd-input-cell` | Background of the input fields in tables (transparent by default) |
| `--pjd-radius` | Corner radius |
| `--pjd-font` | UI font |

```css
.pjd-root.my-theme {
  --pjd-accent: #0b6bcb;
  --pjd-accent-soft: #e3f0fd;
}
```

## The page's own CSS

CSS of the page that embeds the designer (`aside { width: 240px }`, `#main button { … }`, etc.) does not reach the elements inside.

- The designer first removes what the page set on its elements, then applies its own `designer.css`. This also wins over selectors with one ID
- The exceptions are `!important` and selectors with two or more IDs in the page: keep them away from the designer
- To change the look, use the CSS variables above. Styling `.pjd-btn` etc. directly has no effect
- Only the font family is taken over from the page. Set `--pjd-font` to change it
- The layout follows the width of the designer itself, not of the window. Below 720px the three areas are stacked

## Embedding in VS Code / Cursor and others

The [VS Code extension](https://github.com/ChooseChoiceNet/pdfjs_template_designer_extension) is a working example.

1. On the extension side, register a `CustomTextEditorProvider` for `.pdfjs` and load the designer bundle (React + CSS) in the webview
2. In the webview, implement a `DesignerHost` that forwards to the extension via `postMessage`
   - `saveFile` → `showSaveDialog` + `workspace.fs.writeFile`
   - `openFile` → `showOpenDialog`
   - `loadFonts` → fetch the bundled fonts through `asWebviewUri`
   - `listSystemFonts` / `loadSystemFont` → scan the font folders on the extension side (Node) with `readFontFaces` / `extractFont` / `pickFace`
   - `storage` is not needed (the document itself is the storage)
3. Pass the document's content (`parseDesign(document.getText())`) as `initialDesign`, and apply `onChange` to the document with a `WorkspaceEdit`. When the document changes externally, remount with a new `key`
4. In the webview's CSP, allow `blob:` / `data:` fonts, the pdf.js worker (`blob:`) and fetching CMaps (`connect-src`)
5. Map the `.pjd-root` CSS variables to `--vscode-*` for theming
