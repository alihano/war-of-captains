/** Layered, gently drifting SVG waves (CSS animation; stops under prefers-reduced-motion). */
export function Waves({ className = "" }: { className?: string }) {
  const path = "M0 40 C 120 10 240 70 360 40 S 600 10 720 40 S 960 70 1080 40 S 1320 10 1440 40 V 80 H 0 Z";
  return (
    <div className={`pointer-events-none h-20 overflow-hidden ${className}`} aria-hidden="true">
      <svg className="absolute bottom-3 h-14 w-[200%] animate-wave-slow text-teal/25" viewBox="0 0 2880 80" preserveAspectRatio="none">
        <path d={path} fill="currentColor" />
        <path d={path} fill="currentColor" transform="translate(1440 0)" />
      </svg>
      <svg className="absolute bottom-0 h-12 w-[200%] animate-wave text-midnight" viewBox="0 0 2880 80" preserveAspectRatio="none">
        <path d={path} fill="currentColor" />
        <path d={path} fill="currentColor" transform="translate(1440 0)" />
      </svg>
    </div>
  );
}
