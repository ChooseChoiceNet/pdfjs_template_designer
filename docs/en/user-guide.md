# User guide

**English** | [日本語](../ja/user-guide.md) ・ [Back to README](../../README.en.md)

> The UI is available in English and Japanese: switch with the 日本語 / English toggle at the right of the toolbar (hidden when the app fixes the language with the `locale` prop, see the [API](./api.md)). The labels of the Japanese UI are given in parentheses, e.g. "Preview (プレビュー)".

## Screen layout

| Area | Contents |
| --- | --- |
| Toolbar | New (新規), Sample (サンプル), Open (開く), From PDF (PDF から作成), Save (保存 `.pdfjs`), undo / redo, zoom, grid (方眼), snap interval (吸着), template name (テンプレート名), Dummy data (ダミーデータ), Preview (プレビュー), language toggle (日本語 / English; hidden when the host app fixes the language) |
| Left (toolbox) | Sections, parts and shapes. Drag onto the page or double-click to add |
| Center (canvas) | The paper, where sections and parts are placed |
| Right (panel) | Properties (プロパティ) of the selected part / section, Page settings (ページ設定), Variables (変数) |

Drag the border of the left or right pane, or of the "Edit data" pane of the preview, to change its width.

- Double-click the border to go back to the original width
- With the border focused, the ← → keys also change the width (Home: original width)
- The widths are kept in the browser
- When the designer is narrower than 720px, the three areas are stacked (without borders to drag)

The template name is stored separately from the file name and is used as the PDF title and as the default file name when saving.

## From PDF (PDF から作成)

Reads an existing PDF (an application form, a report, …) and breaks one page down into parts.
The template being edited is replaced (Undo, ⌘ / Ctrl + Z, brings it back).
For a PDF with several pages, you are asked which page to read (the VS Code / Cursor extensions read the first page without asking).

| In the PDF | Becomes |
| --- | --- |
| Cells enclosed by rules on all four sides | Table (a fixed table of header lines only; merged cells, borders and backgrounds are copied) |
| A single enclosed box | Rectangle shape (with the text inside) |
| Other horizontal / vertical / diagonal lines | Line |
| Filled rectangles | Rectangle shape |
| Ellipses, rounded rectangles, diamonds, triangles | Shape (with the text inside) |
| Text | Label (lines continuing from the same position become one label) |
| Anything else (photos and other images, curves, gradients, rotated text, …) | Image |

What cannot become a part is rendered from the PDF, cut out and placed as an image part at the same position.

- Text and what became parts are not rendered, so the images do not duplicate them.
- Transparent areas stay transparent (PNG). Large, fully opaque images become JPEG.

After importing:

- All text becomes fixed labels. Replace what should be filled in with `{{variable}}`.
- Fonts become Gothic / Mincho (bold, italic) and text is black.
- The page margins become 0 and every part goes into one content section.

## Sections

- **Header** (one): top of every page. Choose the pages in the page settings
- **Content** (any number): flowed from top to bottom. When a table grows, the parts below are pushed down, and a new page starts when they do not fit
- **Footer** (one): bottom of every page. Page numbers with `{{_page}}` / `{{_pages}}`

Drag the bottom edge of a section (top edge for the footer) to change its height. The "parts and stacking order" list in the section's properties lets you pick parts from a list.

## Placing and editing parts

- Drag from the toolbox onto a section. Image files can also be dropped directly onto the canvas
- Drag to move; use the right / bottom / bottom-right handles to resize
- Releasing over another section moves the part to that section
- With a table selected, drag a column boundary in its header to change the column width (the following columns move; with Shift the width is traded with the next column and the table keeps its width)
- With a table selected, grips appear above its columns (left of the rows in a vertical table). Drag a grip to move the column (its header / footer cells move with it)
- Click a table cell to set its style, spans and image / shape
- With a cell selected, Shift + click another cell (or Shift + drag) to select a cell range
- "Cell borders" draws borders like Excel: pick a line (thin, medium, thick, dashed, dotted, double) and a color, then press bottom, top, left, right, all, outline, thick outline, inside, inside horizontal, inside vertical, bottom double or no border. "Reset to default" clears the range's own borders so the table's outer / inner settings apply again
  - A cell's image / shape can fill the cell or be given a size and position (width / height, position in the cell, offset) with the text over it or above / below / left / right of it
- Texts can contain `{{name}}` / `{{name|format}}`

### Fit to the section

"Fit to section (セクションに合わせる)" in the properties:

| Button | Effect |
| --- | --- |
| Full width (幅いっぱい) | Move to the left edge and stretch to the section width (tables scale their columns, keeping their ratio; lines are stretched horizontally) |
| Center horizontally / vertically (左右中央 / 上下中央) | Center in the section. With several parts, the group moves as a whole and keeps its arrangement |

### Stacking order

Parts added later are drawn on top. Change the order with the "Stacking order (重なり順)" buttons or ⌘ / Ctrl + `]` `[` (with Shift: to front / to back). The PDF uses the same order.

## Snapping

- **Grid**: choose the interval (none / 0.5 / 1 / 2 / 5 mm) in "Snap (吸着)" on the toolbar. The grid is anchored at the page's top-left and drawn at the snap interval
- **Parts**: while dragging or resizing, edges stick to nearby parts
  - Both adjacent (left edge ↔ right edge) and aligned (left edge ↔ left edge)
  - When one part is near on both axes, the corners meet
  - Section edges are snap targets too
  - Pink guide lines appear while snapped
- **Disable**: hold **⌘** on Mac or **Alt** on Windows while dragging (only the grid applies)

## Multi-selection

| Action | How |
| --- | --- |
| Add / remove | Shift + click (Ctrl + click also works on Windows) |
| Marquee | Drag from an empty spot of a section (with Shift to add) |
| Select all | ⌘ / Ctrl + A (in the current section) |

Properties of a multi-selection:

- **Align (揃える)**: left / center / right and top / middle / bottom (to the selection's edges / center), distribute horizontally / vertically (3 or more parts)
- **Size (大きさ)**: match width / height / both. The reference is the last clicked part (dashed outline). Tables and lines keep their size
- **Shared properties**: only the properties all parts have are shown. Fields whose values differ are empty; entering a value sets it on every part
- Moving, arrow keys, delete and duplicate apply to all selected parts

## Lines

- When selected, a ○ appears at each end. Drag a ○ to change the direction freely (Shift for 15° steps)
- Bring an end near a corner, edge midpoint or center of another part to show the connection points and attach (the ○ becomes filled). The end follows when that part moves
  - Hold ⌘ on Mac or Alt on Windows to avoid attaching
  - Moving the line itself detaches it from parts that do not move with it
- Properties:
  - Start / end positions, length / angle (keeps the start and the length while changing the direction; right = 0°, up = 90°)
  - Horizontal, vertical and 45° buttons, reverse
  - Start / end shape: none, filled arrow, open arrow, circle, square, diamond
  - Width, style (solid, dashed, dotted, double) and color

## Fonts

Choose in "Family (ファミリー)" of the style.

- **Gothic / Mincho (ゴシック / 明朝)**: the bundled fonts (BIZ UDPGothic / BIZ UDPMincho)
- **System fonts**: choose "Load system fonts… (システムのフォントを読み込む…)". Browsers ask for permission the first time (Chrome / Edge). In VS Code / Cursor the list is loaded on startup

## Variables and data

- The "Variables (変数)" tab lists the variables used by the template. You can set their kind (string, number, date) and display name
- **Dummy data (ダミーデータ)**: values for previews. Open it with the toolbar button
- **Values (設定値)**: values used for PDF output (stored in the template)
- Enter values with a form (table data supports adding / reordering rows and fields) or as JSON

## Preview and download

- "Preview (プレビュー)" renders the PDF with PDF.js. Choose the data: dummy / values / values with dummy fallback
- "✎ Edit data (データを編集)" shows the input fields alongside; changes are reflected immediately
- "⤓ Download PDF (PDF をダウンロード)" opens the settings
  - **PDF version**: 1.3–2.0 (default 1.7)
  - **Font embedding**: per font in use. Not embedding makes the PDF smaller, but another font is used where the font is not installed
  - The settings are stored in the template (the PDF version can also be changed in the page settings)

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| Delete / Backspace | Delete the selected parts |
| ⌘ / Ctrl + D | Duplicate |
| ⌘ / Ctrl + A | Select all parts in the section |
| Arrow keys | Move (by the snap interval; 5 mm with Shift) |
| ⌘ / Ctrl + Z | Undo |
| ⌘ / Ctrl + Shift + Z, ⌘ / Ctrl + Y | Redo |
| ⌘ / Ctrl + `]` / `[` | Bring forward / send backward (with Shift: to front / to back) |
| Escape | Clear the selection |

| Mouse | Action |
| --- | --- |
| Shift (also Ctrl on Windows) + click | Add to / remove from the selection |
| Drag from an empty spot | Marquee selection |
| ⌘ (Mac) / Alt (Windows) + drag | Do not snap to parts / do not attach line ends |
| Shift + drag a line end | 15° steps |
| Shift + click / drag a table cell | Select a cell range |
