import type { SoldierKind } from "@/game/config/types";

/**
 * Portraits of the three kinds of pirate the Training Grounds trains, painted in the same hand as
 * the dock and the Build button: a Deckhand in a bandana and a striped shirt, an Able Seaman in a blue coat and knit cap
 * with a cutlass, a grizzled Veteran with an eye patch, a scar, a gold earring and a red coat with epaulettes.
 */
const INK = "#3a2414";
const SKIN = "#d9a07a";
const SKIN_SHADE = "#bf8460";

function Face({ x = 32, y = 26, beard, patch, scar }: { x?: number; y?: number; beard?: string; patch?: boolean; scar?: boolean }) {
  return (
    <>
      <ellipse cx={x} cy={y} rx="10.5" ry="12" fill={SKIN} stroke={INK} strokeWidth="1.4" />
      <ellipse cx={x - 10.5} cy={y + 1} rx="2" ry="3" fill={SKIN_SHADE} stroke={INK} strokeWidth="1" />
      <ellipse cx={x + 10.5} cy={y + 1} rx="2" ry="3" fill={SKIN_SHADE} stroke={INK} strokeWidth="1" />
      {beard ? <path d={`M${x - 10} ${y + 2} Q${x - 9} ${y + 15} ${x} ${y + 16} Q${x + 9} ${y + 15} ${x + 10} ${y + 2} Q${x + 5} ${y + 8} ${x} ${y + 8} Q${x - 5} ${y + 8} ${x - 10} ${y + 2} Z`} fill={beard} stroke={INK} strokeWidth="1.1" /> : null}
      {/* eyes and brows */}
      {patch ? (
        <>
          <path d={`M${x - 11} ${y - 6} L${x + 11} ${y - 9}`} stroke="#1c1c1c" strokeWidth="1.2" />
          <ellipse cx={x - 4} cy={y - 2} rx="3.4" ry="2.8" fill="#1c1c1c" />
        </>
      ) : (
        <circle cx={x - 4} cy={y - 2} r="1.4" fill={INK} />
      )}
      <circle cx={x + 4} cy={y - 2} r="1.4" fill={INK} />
      <path d={`M${x - 7} ${y - 6} l5 -1 M${x + 2} ${y - 7} l5 1`} stroke={INK} strokeWidth="1.3" strokeLinecap="round" />
      <path d={`M${x} ${y - 1} q-1.6 4 0.6 4.4`} stroke={SKIN_SHADE} strokeWidth="1.2" fill="none" strokeLinecap="round" />
      {beard ? <path d={`M${x - 4} ${y + 6} q4 2.4 8 0`} stroke={INK} strokeWidth="1.2" fill="none" strokeLinecap="round" /> : <path d={`M${x - 3.5} ${y + 6} q3.5 2.6 7 0`} stroke={INK} strokeWidth="1.2" fill="none" strokeLinecap="round" />}
      {scar ? <path d={`M${x + 5} ${y - 9} l3 9 M${x + 4.3} ${y - 6} l2 -0.6 M${x + 5.4} ${y - 3} l2 -0.6`} stroke="#a2483a" strokeWidth="1.1" strokeLinecap="round" /> : null}
    </>
  );
}

function Deckhand() {
  return (
    <>
      {/* striped shirt */}
      <path d="M12 64 Q12 44 32 42 Q52 44 52 64 Z" fill="#f2ead6" stroke={INK} strokeWidth="1.4" />
      {[48, 53, 58].map((y) => (
        <path key={y} d={`M${12 + (64 - y) * 0.1} ${y} H${52 - (64 - y) * 0.1}`} stroke="#2f5d8a" strokeWidth="2.4" />
      ))}
      <path d="M27 42 L32 50 L37 42" fill="#b8322a" stroke={INK} strokeWidth="1.1" strokeLinejoin="round" />
      <Face />
      {/* red bandana knotted at the side */}
      <path d="M21 22 Q22 10 32 10 Q42 10 43 22 Q32 17 21 22 Z" fill="#c8322b" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" />
      <circle cx="28" cy="15" r="1" fill="#f1ede2" />
      <circle cx="35" cy="14" r="1" fill="#f1ede2" />
      <path d="M42 19 l7 3 l-3 4 Z M42 19 l6 -2 l0 5 Z" fill="#b02a24" stroke={INK} strokeWidth="1" strokeLinejoin="round" />
    </>
  );
}

function Able() {
  return (
    <>
      {/* blue coat with brass buttons, a cutlass hilt at the hip */}
      <path d="M10 64 Q11 44 32 42 Q53 44 54 64 Z" fill="#2f5d8a" stroke={INK} strokeWidth="1.4" />
      <path d="M26 42 L32 64 L38 42" fill="#f2ead6" stroke={INK} strokeWidth="1.1" />
      <path d="M26 42 L22 50 L28 52 Z M38 42 L42 50 L36 52 Z" fill="#244a6e" stroke={INK} strokeWidth="1" />
      {[50, 56, 62].map((y) => (
        <circle key={y} cx="24.5" cy={y} r="1.3" fill="#e2b64a" stroke={INK} strokeWidth="0.6" />
      ))}
      <path d="M44 52 l9 -8" stroke="#c4ccd4" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M41 55 q4 -1 5 -5" stroke="#c9952f" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      <Face beard="#6b4421" />
      {/* knit cap, folded brim */}
      <path d="M20 21 Q20 8 32 8 Q44 8 44 21 Z" fill="#7a2e22" stroke={INK} strokeWidth="1.3" />
      <rect x="19" y="18" width="26" height="5" rx="2" fill="#8f3a2c" stroke={INK} strokeWidth="1.2" />
      <path d="M24 12 v6 M28 10 v8 M32 9 v9 M36 10 v8 M40 12 v6" stroke="#5e2018" strokeWidth="0.8" />
    </>
  );
}

function Veteran() {
  return (
    <>
      {/* red coat with gold epaulettes and a crossbelt */}
      <path d="M9 64 Q10 43 32 41 Q54 43 55 64 Z" fill="#8f2a22" stroke={INK} strokeWidth="1.4" />
      <path d="M26 41 L32 64 L38 41" fill="#efe4c8" stroke={INK} strokeWidth="1.1" />
      <path d="M11 47 q6 -5 12 -3 l-1 4 q-6 -1 -11 3 Z" fill="#e2b64a" stroke={INK} strokeWidth="1" />
      <path d="M53 47 q-6 -5 -12 -3 l1 4 q6 -1 11 3 Z" fill="#e2b64a" stroke={INK} strokeWidth="1" />
      <path d="M14 51 L44 64" stroke="#3a2414" strokeWidth="3" />
      <rect x="27" y="55" width="5" height="4" rx="0.8" fill="#d9b45c" stroke={INK} strokeWidth="0.7" transform="rotate(24 29.5 57)" />
      <Face beard="#c9c4ba" patch scar />
      {/* gold earring */}
      <circle cx="42.6" cy="30" r="1.8" fill="none" stroke="#e2b64a" strokeWidth="1.3" />
      {/* a weathered tricorn */}
      <path d="M14 20 Q32 4 50 20 Q41 15 32 17 Q23 15 14 20 Z" fill="#2b2420" stroke={INK} strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M20 16 Q32 0 44 16 Q32 12 20 16 Z" fill="#3a302a" stroke={INK} strokeWidth="1.2" />
      <path d="M17 19 Q32 9 47 19" stroke="#d9b45c" strokeWidth="1" fill="none" />
      <circle cx="32" cy="11.5" r="1.8" fill="#f1ede2" stroke={INK} strokeWidth="0.6" />
    </>
  );
}

const ART: Record<SoldierKind, () => React.JSX.Element> = { deckhand: Deckhand, able: Able, veteran: Veteran };

export function SoldierArt({ kind, className = "" }: { kind: SoldierKind; className?: string }) {
  const Art = ART[kind];
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <clipPath id={`soldier-clip-${kind}`}>
          <circle cx="32" cy="32" r="31" />
        </clipPath>
      </defs>
      <circle cx="32" cy="32" r="31" fill="#8fc6d8" />
      <g clipPath={`url(#soldier-clip-${kind})`}>
        <circle cx="32" cy="40" r="30" fill="#a9d6e4" />
        <Art />
      </g>
      <circle cx="32" cy="32" r="31" fill="none" stroke="#8a5a12" strokeWidth="2" />
    </svg>
  );
}
