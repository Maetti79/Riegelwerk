const lines = {
  tableView: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9h18M3 14h18M10 4v16"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.6"/><path d="m16 16 4.5 4.5"/>',
  bag: '<path d="M5 8h14l1.2 12H3.8L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/>',
  user: '<circle cx="12" cy="8" r="3.3"/><path d="M4.6 20a7.4 7.4 0 0 1 14.8 0"/>',
  menu: '<path d="M3 7h18M3 12h18M3 17h18"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  chevron: '<path d="m7 10 5 5 5-5"/>',
  sliders: '<path d="M3 7h8m4 0h6M3 17h3m5 0h10"/><circle cx="13" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  edit: '<path d="m4 16 11.6-11.6 4 4L8 20H4Z"/>',
  box: '<path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 5 9-5m-9 5v9"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  file: '<path d="M5 2h9l5 5v15H5Zm9 0v6h6"/>',
  globe: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  light: '<path d="M3 13a9 9 0 0 1 18 0H3Zm9 0v7m-5 1h10"/>',
  table: '<path d="M4 8h13v6a6 6 0 0 1-12 0L4 8Zm13 1h2a3 3 0 0 1 0 6h-2"/>',
  living: '<path d="M3 11h18l-3 7H6Z"/>',
  desk: '<path d="M3 8h18v3H3Zm2 3v9m14-9v9"/>',
  back: '<path d="m14 5-7 7 7 7"/>',
  window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>'
};
export function icon(name) {
  return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (lines[name] || '') + '</svg>';
}
export const glyph = Object.freeze({
  add: "＋",
  close: "×",
  more: "…",
  check: "✓",
  minus: "−"
});
export function brandMark() {
  return '<svg viewBox="0 0 36 36" class="brand-mark" aria-hidden="true" fill="currentColor"><path d="M2 32V4h10v28zm12-28h20L14 17zm0 15h15L14 30z"/></svg>';
}
