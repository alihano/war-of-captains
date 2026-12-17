"use client";

import Link from "next/link";
import { useState } from "react";
import { currentGuideStep, GUIDE_INTRO, GUIDE_STEPS, guideStepDone, HANDBOOK, type GuideProgress } from "@/components/game/guide";
import type { IslandGame } from "@/components/game/use-island-game";
import { Icon } from "@/components/game/ui";

const PORTRAIT = "/game/guide/quartermaster.png";
const STEPS = GUIDE_STEPS.length;

function Portrait({ className }: { className: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- a small static render of the island's pirate model
  return <img src={PORTRAIT} alt="" width={256} height={256} className={`shrink-0 rounded-full bg-[#39c0cc]/45 object-cover ring-2 ring-[#b89a5c] ${className}`} draggable={false} />;
}

/** The welcome on a new island: the quartermaster says what the game is about. */
export function GuideIntro({ onStart, onSkip }: { onStart: () => void; onSkip: () => void }) {
  return (
    <div className="absolute inset-0 z-50 grid place-items-center overflow-y-auto bg-[#020f1e]/55 p-3" role="dialog" aria-modal="true" aria-label="Welcome to War of Captains">
      <div className="g-parchment g-guide-card w-full max-w-lg">
        <div className="flex items-center gap-3">
          <Portrait className="size-20 md:size-24" />
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide opacity-70">Your quartermaster</p>
            <p className="g-pixel text-2xl font-bold leading-tight">{GUIDE_INTRO.title}</p>
          </div>
        </div>
        <ul className="mt-3 grid gap-2 text-sm">
          {GUIDE_INTRO.lines.map((line) => (
            <li key={line} className="flex gap-2">
              <span className="mt-0.5 shrink-0">
                <Icon name="star" scale={1} />
              </span>
              <span>{line}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm font-semibold">I&apos;ll show you the first steps: restore the old harbour, choose your ship, then build your town.</p>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="text-sm underline" onClick={onSkip}>
            Skip the guide
          </button>
          <button type="button" className="g-btn px-5" autoFocus onClick={onStart}>
            Let&apos;s go
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The guide's card next to the dock: the next step — what the building is for and what to tap — or, from the Guide
 * button, every step with a tick for the ones done.
 */
export function GuideCard({ game, list, onList }: { game: IslandGame; list: boolean; onList: (open: boolean) => void }) {
  const s = game.state;
  const [small, setSmall] = useState(false);
  // the Guide button opens the steps, and the captain's handbook beside them
  const [page, setPage] = useState<"steps" | "handbook">("steps");
  const [topic, setTopic] = useState<string | null>(null);
  const progress: GuideProgress = s.guide ?? { seen: [], off: true };
  const step = currentGuideStep(s);
  const save = (g: GuideProgress) => game.setGuide(g);
  // phones: under the top bar; wider screens: beside the Build button, clear of the dock and the side panels
  const place = "g-guide-card absolute inset-x-2 top-[3.7rem] z-20 md:inset-x-auto md:top-auto md:bottom-[4.5rem] md:left-[16.5rem] md:w-[400px]";

  if (list) {
    const next = GUIDE_STEPS.find((st) => !guideStepDone(s, st));
    return (
      <section aria-label="Guide" className={place}>
        <div className="g-parchment">
          <div className="flex items-center gap-2">
            <Portrait className="size-11" />
            <h2 className="g-pixel flex-1 text-lg font-bold leading-tight">{page === "steps" ? "Your island, step by step" : "Captain's handbook"}</h2>
            <button type="button" className="grid size-9 place-items-center rounded hover:bg-[#d9bf84]" aria-label="Close the guide" onClick={() => onList(false)}>
              <span className="text-xl font-bold leading-none" aria-hidden>
                ×
              </span>
            </button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-1 rounded bg-[#6b4322]/15 p-1" role="tablist" aria-label="Guide">
            {(
              [
                ["steps", "First steps"],
                ["handbook", "Handbook"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={page === id} className={`rounded px-2 py-1 text-sm font-semibold ${page === id ? "bg-[#6b4322] text-[#f8ecd2]" : "hover:bg-[#d9bf84]"}`} onClick={() => setPage(id)}>
                {label}
              </button>
            ))}
          </div>
          {page === "handbook" ? (
            <ul className="-mr-2 mt-2 grid max-h-[46dvh] gap-1.5 overflow-y-auto pr-2 md:max-h-[60dvh]">
              {HANDBOOK.map((t) => {
                const open = topic === t.id;
                return (
                  <li key={t.id} className={`rounded ${open ? "bg-[#ffd84d]/25 ring-1 ring-[#d7a640]" : "bg-[#d9bf84]/35"}`}>
                    <button type="button" aria-expanded={open} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm font-semibold" onClick={() => setTopic(open ? null : t.id)}>
                      <span className="flex-1">{t.title}</span>
                      <Icon name={open ? "minus" : "plus"} scale={1} />
                    </button>
                    {open ? (
                      <ul className="grid gap-1.5 px-2 pb-2 text-sm">
                        {t.lines.map((line) => (
                          <li key={line} className="flex gap-1.5">
                            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-[#6b4322]/60" aria-hidden />
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : (
          <ol className="-mr-2 mt-2 grid max-h-[46dvh] gap-1.5 overflow-y-auto pr-2 md:max-h-[60dvh]">
            {GUIDE_STEPS.filter((st) => st.id !== "done").map((st, i) => {
              const done = guideStepDone(s, st);
              return (
                <li key={st.id} className={`flex gap-2 rounded px-2 py-1.5 text-sm ${st === next ? "bg-[#ffd84d]/35 ring-1 ring-[#d7a640]" : "bg-[#d9bf84]/35"}`}>
                  <span className="g-num mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-[#6b4322]/15 text-[11px]">{done ? <Icon name="check" scale={1} /> : i + 1}</span>
                  <span>
                    <b>{st.label}</b> — {st.text}
                  </span>
                </li>
              );
            })}
          </ol>
          )}
          {page === "steps" && next && progress.off ? (
            <button
              type="button"
              className="g-btn mt-3 w-full px-3 text-sm"
              onClick={() => {
                save({ seen: [...new Set([...progress.seen, "intro"])], off: false });
                onList(false);
              }}
            >
              Show me the next step
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  if (!step) return null;
  const n = GUIDE_STEPS.indexOf(step) + 1;
  const busy = !!step.target && "build" in step.target && step.target.build !== "house" && !!s.construction;
  return (
    <section aria-label="Guide" className={place}>
      <div className="g-parchment">
        <div className="flex gap-3">
          <Portrait className={small ? "size-10" : "size-14 md:size-16"} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide opacity-70">
                  Quartermaster · step {n} of {STEPS}
                </p>
                <h2 className="g-pixel text-base font-bold leading-tight md:text-lg">{step.title}</h2>
              </div>
              <button type="button" className="grid size-8 shrink-0 place-items-center rounded hover:bg-[#d9bf84]" aria-label={small ? "Show the guide" : "Fold the guide"} aria-expanded={!small} onClick={() => setSmall(!small)}>
                <Icon name={small ? "plus" : "minus"} scale={1} />
              </button>
            </div>
            {small ? null : (
              <>
                <p className="mt-1 text-sm">{step.text}</p>
                {step.how ? <p className="mt-1.5 text-xs font-semibold text-[#6b4322]">{busy ? "The builders are busy — this one is next when they are done." : step.how}</p> : null}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="flex gap-3">
                    <button type="button" className="underline" onClick={() => onList(true)}>
                      All steps
                    </button>
                    <button type="button" className="underline" onClick={() => save({ ...progress, off: true })}>
                      Skip the guide
                    </button>
                  </span>
                  {step.go ? (
                    <span className="flex items-center gap-3">
                      <button type="button" className="underline" onClick={() => save({ ...progress, seen: [...new Set([...progress.seen, step.id])] })}>
                        Skip this step
                      </button>
                      <Link href={step.go.href} className="g-btn inline-flex items-center px-4 text-sm">
                        {step.go.label}
                      </Link>
                    </span>
                  ) : step.done ? null : (
                    <button type="button" className="g-btn px-4 text-sm" onClick={() => save({ ...progress, seen: [...new Set([...progress.seen, step.id])] })}>
                      Set sail
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
