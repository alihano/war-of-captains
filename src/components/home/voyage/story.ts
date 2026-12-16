/**
 * Where the visitor is in the #home story: 0 while the hero is centred, 1 at the first chapter… (fractions between).
 * Each chapter has an anchor, the scroll position at which it sits in the middle of the screen. On wide screens (xl) the
 * three chapter cards stand side by side in a row pinned to the bottom of the screen; they share
 * the row's pinned stretch instead — the first card at its start, the last at its end.
 */
export function storyPosition(chapters: HTMLElement[], row: HTMLElement | null) {
  const vh = window.innerHeight;
  const y = window.scrollY;
  const anchors = chapters.map((el) => {
    const r = el.getBoundingClientRect();
    return r.top + y + r.height / 2 - vh / 2;
  });
  const inRow = row && rowIsPinned(chapters, row) ? chapters.filter((el) => row.contains(el)) : [];
  if (row && inRow.length > 1) {
    const r = row.getBoundingClientRect();
    const span = Math.max(1, r.height - vh);
    inRow.forEach((el, k) => (anchors[chapters.indexOf(el)] = r.top + y + (span * k) / (inRow.length - 1)));
  }
  if (!anchors.length || y <= anchors[0]!) return 0;
  for (let i = 0; i < anchors.length - 1; i++) {
    if (y < anchors[i + 1]!) return i + (y - anchors[i]!) / Math.max(1, anchors[i + 1]! - anchors[i]!);
  }
  return anchors.length - 1;
}

/** The row's chapters stand side by side (wide screens), not one under another (layout offsets: a dimmed card is scaled). */
export function rowIsPinned(chapters: HTMLElement[], row: HTMLElement) {
  const inRow = chapters.filter((el) => row.contains(el));
  return inRow.length > 1 && Math.abs(inRow[0]!.offsetTop - inRow[1]!.offsetTop) < 2;
}
