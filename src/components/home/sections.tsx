export function SectionHeading({ kicker, title, children, id }: { kicker: string; title: string; children?: React.ReactNode; id: string }) {
  return (
    <div className="max-w-2xl">
      <p className="kicker">{kicker}</p>
      <h2 id={id} className="mt-2 font-display text-3xl font-bold tracking-wide sm:text-4xl lg:text-[2.75rem] lg:leading-tight">
        <span className="text-gold-gradient">{title}</span>
      </h2>
      <div className="divider-rope mt-4 w-40" aria-hidden="true" />
      {children ? <div className="mt-5 text-base leading-relaxed text-mist sm:text-lg">{children}</div> : null}
    </div>
  );
}

