/**
 * The island dock's pictures: drawn in the same hand as the Build and Battle buttons — a little
 * painted object each, no gold plate — instead of pixel icons on gold buttons. All on a 64 × 52 canvas.
 */
export type DockId = "fleet" | "voyages" | "shipyard" | "vault" | "harbor" | "clans";

const INK = "#3a2414";

function Fleet() {
  return (
    <>
      {/* the sea under her */}
      <path d="M2 44 q6 -4 12 0 t12 0 t12 0 t12 0 t12 0 V52 H2 Z" fill="#2f86b5" />
      <path d="M4 44.5 q5 -3 10 0 M28 44.5 q5 -3 10 0 M50 44.5 q5 -3 10 0" stroke="#d9f2ff" strokeWidth="1.2" fill="none" strokeLinecap="round" />
      {/* hull with a gold stripe */}
      <path d="M8 33 L56 33 Q54 41 46 45 L18 45 Q11 41 8 33 Z" fill="#7a4a24" stroke={INK} strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M10 36.5 L54 36.5" stroke="#d9b45c" strokeWidth="1.6" />
      <path d="M8 33 L5 28 L13 33 Z" fill="#7a4a24" stroke={INK} strokeWidth="1.2" strokeLinejoin="round" />
      {/* masts and canvas */}
      <rect x="30.6" y="5" width="2.6" height="28" fill="#6b4421" stroke={INK} strokeWidth="0.8" />
      <rect x="44" y="11" width="2.2" height="22" fill="#6b4421" stroke={INK} strokeWidth="0.8" />
      <path d="M18 9 Q32 12 44 9 L45 25 Q32 28 17 25 Z" fill="#f3ead2" stroke={INK} strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M18 17 Q32 20 44.5 17" stroke="#cbbd98" strokeWidth="1" fill="none" />
      <path d="M38 13 Q46 15 54 13 L55 28 Q46 30 37 28 Z" fill="#efe4c8" stroke={INK} strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M30 7 L12 30 L30 30 Z" fill="#e9dfc2" stroke={INK} strokeWidth="1" strokeLinejoin="round" opacity="0.95" />
      {/* the Jolly Roger */}
      <path d="M33 5 L42 6 L40 8.5 L42 11 L33 10 Z" fill="#1c1c1c" stroke={INK} strokeWidth="0.6" />
      <circle cx="37" cy="7.8" r="1.1" fill="#f1ede2" />
    </>
  );
}

function Voyages() {
  return (
    <>
      {/* a brass compass, lid hinge on top */}
      <rect x="28" y="1.5" width="8" height="5" rx="2" fill="#b8862e" stroke={INK} strokeWidth="1.2" />
      <circle cx="32" cy="27" r="22" fill="#c9952f" stroke={INK} strokeWidth="1.6" />
      <circle cx="32" cy="27" r="18.5" fill="#f2e6c4" stroke="#8a6420" strokeWidth="1.4" />
      {Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2;
        const r1 = i % 4 === 0 ? 13.5 : 15.5;
        return <path key={i} d={`M${32 + Math.cos(a) * r1} ${27 + Math.sin(a) * r1} L${32 + Math.cos(a) * 17.5} ${27 + Math.sin(a) * 17.5}`} stroke="#6b4a2a" strokeWidth={i % 4 === 0 ? 1.6 : 0.9} />;
      })}
      {/* the needle: north red, south steel */}
      <path d="M32 11 L36 27 L32 27 Z" fill="#c8322b" stroke={INK} strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M32 11 L28 27 L32 27 Z" fill="#e0483c" stroke={INK} strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M32 43 L36 27 L32 27 Z" fill="#7f8b96" stroke={INK} strokeWidth="0.8" strokeLinejoin="round" />
      <path d="M32 43 L28 27 L32 27 Z" fill="#a9b4be" stroke={INK} strokeWidth="0.8" strokeLinejoin="round" />
      <circle cx="32" cy="27" r="2.2" fill="#d9b45c" stroke={INK} strokeWidth="0.8" />
      <path d="M18 14 Q24 9 31 8.5" stroke="#fff7dd" strokeWidth="1.4" fill="none" opacity="0.7" strokeLinecap="round" />
    </>
  );
}

function Shipyard() {
  return (
    <>
      {/* a hull being framed on the slipway: keel, ribs and the props holding her */}
      <path d="M4 47 L60 43" stroke="#8a6a46" strokeWidth="3" strokeLinecap="round" />
      <path d="M12 44 L16 47 M50 41 L46 45" stroke="#5a3a1c" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M9 38 L55 34" stroke="#6b4421" strokeWidth="4" strokeLinecap="round" />
      {[13, 20, 27, 34, 41, 48].map((x, i) => {
        const h = 22 - Math.abs(i - 2.5) * 3.2;
        return <path key={x} d={`M${x} ${37.5 - i * 0.6} q-5 -${h * 0.55} -2 -${h}`} stroke="#b9813f" strokeWidth="2.6" fill="none" strokeLinecap="round" />;
      })}
      {[13, 20, 27, 34, 41, 48].map((x, i) => {
        const h = 22 - Math.abs(i - 2.5) * 3.2;
        return <path key={`r${x}`} d={`M${x} ${37.5 - i * 0.6} q5 -${h * 0.55} 2 -${h}`} stroke="#a26d33" strokeWidth="2.6" fill="none" strokeLinecap="round" />;
      })}
      <path d="M10 25 Q32 18 54 21" stroke="#d39a52" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      {/* the stem post at the bow */}
      <path d="M54 34 Q60 26 57 13" stroke="#6b4421" strokeWidth="3" fill="none" strokeLinecap="round" />
      {/* a mallet resting against her */}
      <g transform="rotate(-35 10 30)">
        <rect x="8.6" y="20" width="2.8" height="18" rx="1.2" fill="#c08a4a" stroke={INK} strokeWidth="0.9" />
        <rect x="4" y="15" width="12" height="7" rx="1.6" fill="#8a5426" stroke={INK} strokeWidth="1.1" />
      </g>
    </>
  );
}

function Vault() {
  return (
    <>
      {/* gold spilling out of an open chest */}
      <path d="M10 22 Q32 6 54 22 L54 26 L10 26 Z" fill="#6b3f1f" stroke={INK} strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M12 23 Q32 10 52 23" stroke="#d9b45c" strokeWidth="1.8" fill="none" />
      <ellipse cx="32" cy="26" rx="20" ry="5" fill="#f0c44c" stroke="#8a5a12" strokeWidth="1.2" />
      {[[22, 24], [29, 22.5], [36, 23], [42, 25], [26, 26.5], [38, 26.8], [32, 25]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="3" fill="#ffd95a" stroke="#9a6a14" strokeWidth="0.9" />
      ))}
      <path d="M44 19 l3 -4 l3 4 l-3 4 Z" fill="#46c6e0" stroke="#1d5c6a" strokeWidth="0.9" />
      <rect x="8" y="26" width="48" height="20" rx="2.5" fill="#8a5426" stroke={INK} strokeWidth="1.5" />
      <path d="M8 33 H56" stroke="#5e3716" strokeWidth="1" />
      <rect x="14" y="26" width="5" height="20" fill="#c9952f" stroke={INK} strokeWidth="1" />
      <rect x="45" y="26" width="5" height="20" fill="#c9952f" stroke={INK} strokeWidth="1" />
      <rect x="27.5" y="30" width="9" height="10" rx="1.5" fill="#d9b45c" stroke={INK} strokeWidth="1.1" />
      <circle cx="32" cy="34" r="1.4" fill={INK} />
      <path d="M32 34.5 L32 37.5" stroke={INK} strokeWidth="1.2" />
      {/* a couple of coins in front */}
      <ellipse cx="58" cy="47" rx="3.2" ry="1.8" fill="#ffd95a" stroke="#9a6a14" strokeWidth="0.9" />
      <ellipse cx="5" cy="48" rx="3" ry="1.7" fill="#ffd95a" stroke="#9a6a14" strokeWidth="0.9" />
    </>
  );
}

function Harbor() {
  return (
    <>
      {/* a rope around the shank */}
      <path d="M22 18 Q32 26 42 18 Q32 32 22 24" stroke="#c9a46a" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      {/* the anchor */}
      <circle cx="32" cy="6.5" r="4" fill="none" stroke="#5d6570" strokeWidth="2.6" />
      <rect x="20" y="11" width="24" height="4" rx="2" fill="#8a5426" stroke={INK} strokeWidth="1.1" />
      <rect x="29.8" y="10" width="4.4" height="32" rx="1.6" fill="#6f7a86" stroke="#2f363e" strokeWidth="1.3" />
      <path d="M11 30 Q14 44 32 46 Q50 44 53 30" stroke="#6f7a86" strokeWidth="4.4" fill="none" strokeLinecap="round" />
      <path d="M11 30 Q14 44 32 46 Q50 44 53 30" stroke="#2f363e" strokeWidth="0.8" fill="none" transform="translate(0 2.4)" opacity="0.6" />
      <path d="M7 33 L11 26 L15 32 Z" fill="#6f7a86" stroke="#2f363e" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M57 33 L53 26 L49 32 Z" fill="#6f7a86" stroke="#2f363e" strokeWidth="1.1" strokeLinejoin="round" />
      <path d="M31 12 L31 40" stroke="#c4ccd4" strokeWidth="1" opacity="0.8" />
      <path d="M42 18 Q48 24 46 32" stroke="#c9a46a" strokeWidth="2.2" fill="none" strokeLinecap="round" />
    </>
  );
}

function Leaderboard() {
  return (
    <>
      {/* a gold cup on a wooden plinth, a star on it */}
      <path d="M18 7 H46 L44 22 Q42 32 32 33 Q22 32 20 22 Z" fill="#f0c44c" stroke="#7a5212" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M18 10 Q8 10 10 18 Q12 24 20 24" stroke="#d9a73a" strokeWidth="3" fill="none" />
      <path d="M46 10 Q56 10 54 18 Q52 24 44 24" stroke="#d9a73a" strokeWidth="3" fill="none" />
      <path d="M22 9 Q22 24 30 30" stroke="#fff2b8" strokeWidth="1.6" fill="none" opacity="0.8" strokeLinecap="round" />
      <path d="M32 12 l2.2 4.4 4.8 0.7 -3.5 3.4 0.8 4.8 -4.3 -2.3 -4.3 2.3 0.8 -4.8 -3.5 -3.4 4.8 -0.7 Z" fill="#fff4c2" stroke="#9a6a14" strokeWidth="0.8" strokeLinejoin="round" />
      <rect x="29.5" y="33" width="5" height="6" fill="#d9a73a" stroke="#7a5212" strokeWidth="1.1" />
      <rect x="22" y="39" width="20" height="4" rx="1" fill="#f0c44c" stroke="#7a5212" strokeWidth="1.1" />
      <rect x="18" y="43" width="28" height="7" rx="1.5" fill="#7a4a24" stroke={INK} strokeWidth="1.3" />
      <rect x="27" y="45" width="10" height="3" rx="0.6" fill="#d9b45c" />
    </>
  );
}

const ART: Record<DockId, () => React.JSX.Element> = {
  fleet: Fleet,
  voyages: Voyages,
  shipyard: Shipyard,
  vault: Vault,
  harbor: Harbor,
  clans: Leaderboard,
};

export function DockArt({ id, className = "" }: { id: DockId; className?: string }) {
  const Art = ART[id];
  return (
    <svg viewBox="0 0 64 52" className={`drop-shadow-[0_3px_4px_rgb(0_0_0/0.7)] ${className}`} aria-hidden="true">
      <Art />
    </svg>
  );
}

/** The zoom buttons' picture: a brass-rimmed magnifying glass on a wooden handle, + or − in the glass. */
export function ZoomArt({ out = false, className = "" }: { out?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 52 52" className={`drop-shadow-[0_3px_4px_rgb(0_0_0/0.7)] ${className}`} aria-hidden="true">
      <g transform="rotate(45 34 34)">
        <rect x="31" y="34" width="6" height="16" rx="2.6" fill="#8a5426" stroke={INK} strokeWidth="1.3" />
        <rect x="32.3" y="35.5" width="1.6" height="13" rx="0.8" fill="#c08a4a" opacity="0.8" />
        <rect x="30" y="31" width="8" height="4.4" rx="1.2" fill="#c9952f" stroke={INK} strokeWidth="1.2" />
      </g>
      <circle cx="22" cy="22" r="17" fill="#c9952f" stroke={INK} strokeWidth="1.6" />
      <circle cx="22" cy="22" r="13" fill="#bfe6f2" stroke="#8a6420" strokeWidth="1.4" />
      <path d="M13 17 Q16 11 22 10" stroke="#ffffff" strokeWidth="2" fill="none" opacity="0.75" strokeLinecap="round" />
      <path d="M15 22 H29" stroke="#3a2414" strokeWidth="3.6" strokeLinecap="round" />
      {out ? null : <path d="M22 15 V29" stroke="#3a2414" strokeWidth="3.6" strokeLinecap="round" />}
    </svg>
  );
}
