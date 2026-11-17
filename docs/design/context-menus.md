# Context menu style

All right-click menus share one component, one look and one vocabulary. This follows the
sibling app IWAE, whose menus the owner reviewed side by side.

## Structure

- One data-driven menu component. Entries are `item {key, icon, label, onSelect, shortcut?, danger?, disabled?, current?}`,
  `{separator: true}` or `{note: string}` (a small help line). No hand-built JSX per place.
- Groups of 2-5 items separated by lines. Show only what applies to the clicked object (hide, don't disable);
  `disabled` only when the item is relevant but not possible right now. Empty groups are skipped.
  A typical menu has 6-10 visible rows; a flat 13-item list is not acceptable.
- No submenus (depth 1). Large option sets open a window: the label ends with "…".
- No header row naming the target; the menu opens at the cursor next to the target. Put the target in
  `aria-label` (`{name} 작업`).
- Group order for a selected object: edit (이름 바꾸기, 복제) → type-specific actions → arrange
  (위로 옮기기, 아래로 옮기기) → copy/export → danger (지우기) last, in its own group.
- Empty canvas: add actions, view actions (맞춤 보기 …) and a hint line about mouse gestures.
- Inline controls (e.g. a colour swatch row) are allowed sparingly and must be labelled.

## Look

- Box: width max-content, min 200px, max 280px, labels ellipsize; padding 5px, gap 1px, radius 8px;
  background `--paper`, border 1px `--divider`, shadow `0 12px 32px rgb(0 0 0 / .32)`; small scale/fade in.
- Row: min-height 30px, padding 0 9px, gap 9px, radius 6px, 12.5px text; hover and focus-visible use
  `--chrome-hover`. A mouse-opened menu does not pre-highlight the first item; ↓ starts at the first item.
- Every item has a Phosphor icon (15px in a fixed 16px column).
- Shortcut hint: `<kbd>` on the right, 11.5px weight 600, only where a real shortcut exists.
- Separator: 1px `--divider`, margin 4px 6px. Note line: 11.5px, line-height 1.45, padding 4px 9px 6px.
- Danger: `--danger` text, no red background. Current choice: accent 18% tint + accent text, `aria-checked`.
  Disabled: opacity .45, no hover.
- Keyboard: ↑↓ Home End move, Enter selects, Tab and Esc close, focus returns to the opener.
  Keep the menu inside the window using offsetWidth/offsetHeight (not the animated rect); scroll if taller.

## Wording

- Verb-led plain phrases: 이름 바꾸기, 경로 복사, 탐색기에서 보기.
- "…" = a window or confirmation follows; no "…" = acts at once.
- One name per action across every menu. Name the object when the action is on an object
  ("화살표 지우기", not just "지우기").
- Toggles flip their label (개요 보이기 / 개요 숨기기).
- No explanation tails; a parenthesis only to remove ambiguity.

## Review

Open every menu in the app and screenshot it at 2x in light and dark, including hover and keyboard
focus states, and compare them side by side before calling menu work done.
