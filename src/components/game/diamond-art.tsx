/**
 * The Diamond of Season 0's weekly race, painted like the rest of the island's icons: a cut gem with
 * a dark outline, light facets on top and a sparkle.
 */
export function DiamondIcon({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path d="M6.5 3.5 H17.5 L22 9 L12 21 L2 9 Z" fill="#3fb6e8" stroke="#123a52" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M2 9 H22" stroke="#123a52" strokeWidth="1.1" />
      <path d="M6.5 3.5 L9 9 L12 3.5 L15 9 L17.5 3.5" fill="none" stroke="#123a52" strokeWidth="1" strokeLinejoin="round" />
      <path d="M9 9 L12 21 L15 9" fill="none" stroke="#123a52" strokeWidth="1" strokeLinejoin="round" />
      <path d="M6.5 3.5 L9 9 H2 Z" fill="#9be3ff" />
      <path d="M12 3.5 L15 9 H9 Z" fill="#c9f1ff" />
      <path d="M17.5 3.5 L22 9 H15 Z" fill="#7fd4f6" />
      <path d="M2 9 H9 L12 21 Z" fill="#2a95c8" />
      <path d="M15 9 H22 L12 21 Z" fill="#1f7aa8" />
      <path d="M19.5 1.2 l0.5 1.4 1.4 0.5 -1.4 0.5 -0.5 1.4 -0.5 -1.4 -1.4 -0.5 1.4 -0.5 Z" fill="#fffbe6" />
    </svg>
  );
}
