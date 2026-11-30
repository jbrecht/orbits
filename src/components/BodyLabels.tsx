import type { Ref, RefObject } from "react";
import { BODY_LABELS, type BodyId } from "@/lib/orbit/bodies";
import { APEX_LABELS } from "@/lib/orbit/sky";
import { SUN_VELOCITIES, velocityLabel, type VelocityId } from "@/lib/orbit/velocities";
import { formatBodyLabel, labelsVisible, type ViewState } from "@/lib/orbit/view";

const LABEL_STYLES: Record<BodyId, string> = {
  sun: "bg-yellow-950/85 text-yellow-200 border-yellow-400/40",
  earth: "bg-sky-950/85 text-sky-200 border-sky-400/40",
  moon: "bg-slate-900/85 text-slate-200 border-slate-400/40",
  mercury: "bg-stone-900/85 text-stone-200 border-stone-400/40",
  venus: "bg-amber-950/85 text-amber-200 border-amber-300/40",
  mars: "bg-red-950/85 text-red-200 border-red-400/40",
  jupiter: "bg-orange-950/85 text-orange-200 border-orange-400/40",
  saturn: "bg-yellow-950/85 text-yellow-200 border-yellow-300/40",
  uranus: "bg-teal-950/85 text-teal-200 border-teal-300/40",
  neptune: "bg-indigo-950/85 text-indigo-200 border-indigo-400/40",
};

/** In each velocity arrow's colour (`SUN_VELOCITIES`), like the apex label in the axis's yellow. */
const VELOCITY_LABEL_STYLES: Record<VelocityId, string> = {
  lsr: "border-pink-400/25 text-pink-200/90",
  galactic: "border-green-400/25 text-green-200/90",
  localGroup: "border-violet-400/25 text-violet-200/90",
  cmb: "border-lime-300/25 text-lime-200/90",
};

/** HTML labels the scene moves every frame by projecting each body's position, and the arrows' tips. */
export function BodyLabels({
  view,
  labelRefs,
  apexRef,
  velocityRefs,
}: {
  view: ViewState;
  labelRefs: RefObject<Partial<Record<BodyId, HTMLElement | null>>>;
  apexRef?: Ref<HTMLDivElement>;
  velocityRefs?: RefObject<Partial<Record<VelocityId, HTMLElement | null>>>;
}) {
  // Glyphs alone are hard to tell apart at text size.
  const symbolsOnly = view.showSymbols && !view.showNames;
  const size = symbolsOnly ? ["text-base", "text-xl"] : ["text-xs", "text-sm"];
  return (
    <div
      className={`pointer-events-none fixed inset-0 z-10 overflow-hidden ${labelsVisible(view) ? "" : "hidden"}`}
      aria-hidden
    >
      {BODY_LABELS.map((body) => (
        <div
          key={body.id}
          ref={(el) => {
            labelRefs.current[body.id] = el;
          }}
          title={body.title}
          className={`label-3d border py-0.5 opacity-0 ${body.id === "moon" ? `px-1.5 ${size[0]}` : `px-2 ${size[1]}`} ${LABEL_STYLES[body.id]}`}
        >
          {formatBodyLabel(view, body.symbol, body.name)}
        </div>
      ))}
      <div
        ref={apexRef}
        className="label-3d border border-yellow-400/25 bg-slate-950/70 px-2 py-0.5 text-xs font-medium text-yellow-200/90 opacity-0"
      >
        {APEX_LABELS[view.skyFrame]}
      </div>
      {SUN_VELOCITIES.map((v) => (
        <div
          key={v.id}
          ref={(el) => {
            if (velocityRefs) velocityRefs.current[v.id] = el;
          }}
          className={`label-3d border bg-slate-950/70 px-2 py-0.5 text-xs font-medium opacity-0 ${VELOCITY_LABEL_STYLES[v.id]}`}
        >
          {velocityLabel(v)}
        </div>
      ))}
    </div>
  );
}
