import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MAX_ORBITS_PER_SECOND, REST_YEARS_PER_SECOND, SPAN_RANGE, SWEEP_SECONDS } from "@/lib/orbit/constants";
import { SHORTCUT_KEYS } from "@/lib/orbit/keyboard";
import { sunSpeedKms } from "@/lib/orbit/physics";
import { orbitTiltDeg } from "@/lib/orbit/sky";
import { formatKms, PRESETS, type PresetId, type SkyFrameId } from "@/lib/orbit/view";
import { Kbd } from "./Kbd";

function preset(id: PresetId) {
  const p = PRESETS.find((x) => x.id === id)!;
  return { ...p, kms: sunSpeedKms(p.pitchAU) };
}

function skyPreset(id: SkyFrameId) {
  return { ...preset(id), tiltDeg: Math.round(orbitTiltDeg(id)) };
}

const Code = ({ children, nowrap }: { children: ReactNode; nowrap?: boolean }) => (
  <code className={`font-mono text-slate-200${nowrap ? " whitespace-nowrap" : ""}`}>{children}</code>
);

/**
 * A native modal <dialog>: the browser traps focus, closes it on Escape and
 * returns focus to where it was. Every way of closing it goes through the
 * dialog's own `close` event, which reports back through `onClose`.
 */
export function HelpDialog({
  open,
  openedByKeyboard,
  onClose,
}: {
  open: boolean;
  openedByKeyboard: boolean;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pressedBackdrop = useRef(false);
  // True while some of the help is below the bottom edge: the edge fades out.
  const [more, setMore] = useState(false);

  const measure = () => {
    const el = scrollRef.current!;
    setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  };

  useEffect(() => {
    // The scroll area resizes with the window (its max height is in vh) and
    // goes to zero while the dialog is closed.
    const observer = new ResizeObserver(measure);
    observer.observe(scrollRef.current!);
    observer.observe(contentRef.current!);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) {
      dialog.showModal();
      const close = closeRef.current!;
      // Safari rings an element a script focuses after a click, since clicking a
      // button doesn't focus it (and it ignores `focusVisible: false`). So after a
      // click the ring stays off until a key is pressed, as in Chrome, which
      // ignores keys held with Cmd, Ctrl or Option. Option-Tab still counts:
      // it's how Safari tabs to buttons.
      if (openedByKeyboard) delete close.dataset.quietRing;
      else close.dataset.quietRing = "";
      // The browser would focus the scroll area first when the content overflows.
      close.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, openedByKeyboard]);

  const ringOn = (e: KeyboardEvent<HTMLDialogElement>) => {
    if ((e.metaKey || e.ctrlKey || e.altKey) && e.key !== "Tab") return;
    delete closeRef.current!.dataset.quietRing;
  };

  const galactic = skyPreset("galactic");
  const lsr = skyPreset("lsr");
  const heliocentric = preset("heliocentric");

  return (
    <dialog
      ref={ref}
      aria-labelledby="help-title"
      onClose={onClose}
      onKeyDown={ringOn}
      // Only presses on the backdrop land on the <dialog> itself. Checking both
      // ends keeps a drag from inside the panel (e.g. its scrollbar) open.
      onMouseDown={(e) => {
        pressedBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (pressedBackdrop.current && e.target === e.currentTarget) e.currentTarget.close();
        pressedBackdrop.current = false;
      }}
      className="glass-panel m-auto w-[calc(100%-2rem)] max-w-lg md:max-w-4xl rounded-2xl border-slate-700/80! p-0 text-slate-200 backdrop:bg-slate-950/75 backdrop:backdrop-blur-xs"
    >
      <div
        ref={scrollRef}
        onScroll={measure}
        data-more={more || undefined}
        className="max-h-[90vh] overflow-y-auto p-5 data-more:fade-bottom"
      >
        <div ref={contentRef}>
          <div className="flex items-center justify-between border-b border-slate-700/70 pb-3">
            <div>
              <span className="text-xs font-semibold tracking-wider text-slate-400 uppercase">Controls & Concepts</span>
              <h2 id="help-title" className="text-base font-bold text-white sm:text-lg">
                Reading the Helices
              </h2>
            </div>
            <button
              type="button"
              ref={closeRef}
              onClick={() => ref.current!.close()}
              className="flex size-8 items-center justify-center rounded-lg bg-slate-800/90 text-sm font-bold text-slate-300 transition hover:bg-slate-700 hover:text-white"
              aria-label="Close Help"
            >
              ✕
            </button>
          </div>

          <div className="mt-4 grid gap-4 text-xs leading-relaxed text-slate-300 md:grid-cols-2 md:items-start md:gap-x-8">
            <div className="space-y-4">
              <section>
                <h3 className="mb-1 font-semibold text-white">What You’re Seeing</h3>
                <p className="text-slate-400">
                  The Sun moves through space and carries the planets with it. Each planet keeps circling the Sun, so its
                  path through space stretches into a helix: the faster the Sun moves, the more stretched the helix.
                </p>
                <p className="mt-1.5 text-slate-400">
                  The dashed yellow line and its arrow are the Sun’s straight path. The faint blue ring, shown while the
                  Sun moves, is Earth’s orbit around where the Sun is now. Dashed lines join each planet to the Sun, and a solid line joins the Moon to
                  Earth.
                </p>
                <p className="mt-1.5 text-slate-400">
                  The stars are the real night sky, the ones bright enough to see by eye, turned so the arrow points where
                  the Sun is heading: toward Hercules, near Vega, relative to nearby stars, and toward Cygnus as it orbits
                  the galaxy.
                </p>
                <p className="mt-1.5 text-slate-400">
                  The orbits lie in the ecliptic, tilted as it really is against these stars: about {lsr.tiltDeg}° from
                  perpendicular to the Sun’s path relative to nearby stars, and about {galactic.tiltDeg}° as it orbits the
                  galaxy. So each planet swings forward and back along the path as it goes round. At slow speeds, like the
                  Sun’s relative to nearby stars, Earth’s forward motion nearly stops once a year (from some angles, and
                  over longer spans, that looks like a small loop), and Mercury and Venus, which move faster, really do
                  loop back.
                </p>
                <p className="mt-1.5 text-slate-400">
                  From the Angled view you see the orbits from one side at {lsr.label} and from the other at{" "}
                  {galactic.label}, so the planets seem to go round in opposite directions.
                </p>
              </section>

              <section>
                <h3 className="mb-1 font-semibold text-white">Camera & Keyboard</h3>
                <dl className="grid grid-cols-[auto_1fr] md:grid-cols-[minmax(0,1fr)_1.3fr] gap-x-4 gap-y-1 text-slate-400">
                  <dt className="font-medium text-slate-200">
                    Drag, or <Kbd>←</Kbd> <Kbd>→</Kbd> <Kbd>↑</Kbd> <Kbd>↓</Kbd>
                  </dt>
                  <dd>Orbit around the Sun’s path</dd>
                  <dt className="font-medium text-slate-200">
                    Scroll or pinch, or <Kbd>+</Kbd> <Kbd>−</Kbd>
                  </dt>
                  <dd>Zoom in and out</dd>
                  <dt className="font-medium text-slate-200">
                    Shift‑drag or right‑drag, or{" "}
                    <span className="whitespace-nowrap">
                      <Kbd>Shift</Kbd> + arrows
                    </span>
                  </dt>
                  <dd>Pan the view</dd>
                  <dt className="font-medium text-slate-200">
                    <Kbd>{SHORTCUT_KEYS.togglePlay}</Kbd>
                  </dt>
                  <dd>Play or pause</dd>
                  <dt className="font-medium text-slate-200">
                    <Kbd>{SHORTCUT_KEYS.angledView}</Kbd> or <Kbd>{SHORTCUT_KEYS.resetView}</Kbd>
                  </dt>
                  <dd>Angled: the starting view</dd>
                  <dt className="font-medium text-slate-200">
                    <Kbd>{SHORTCUT_KEYS.pathView}</Kbd>
                  </dt>
                  <dd>Along Path: down the Sun’s path</dd>
                  <dt className="font-medium text-slate-200">
                    <Kbd>{SHORTCUT_KEYS.sideView}</Kbd>
                  </dt>
                  <dd>Side: across the path, north up</dd>
                  <dt className="font-medium text-slate-200">
                    <Kbd>{SHORTCUT_KEYS.help}</Kbd>
                  </dt>
                  <dd>Open this help</dd>
                </dl>
              </section>
            </div>

            <div className="space-y-4">
              <section>
                <h3 className="mb-1 font-semibold text-white">Reference Frames</h3>
                <ul className="space-y-1.5 text-slate-400">
                  <li>
                    <span className="font-semibold text-slate-200">{galactic.label}:</span>{" "}
                    True scale of the Sun orbiting the Milky Way center at ~{formatKms(galactic.kms)} (
                    {galactic.pitchAU} AU/yr).
                  </li>
                  <li>
                    <span className="font-semibold text-slate-200">{lsr.label}:</span>{" "}
                    The Sun’s own motion relative to the stars around it (~{formatKms(lsr.kms)}, {lsr.pitchAU} AU/yr).
                  </li>
                  <li>
                    <span className="font-semibold text-slate-200">{heliocentric.label}:</span>{" "}
                    The Sun held still ({formatKms(heliocentric.kms)}): closed orbits, no Moon path, keeping the last
                    moving frame’s sky and dashed line (without its arrow).
                  </li>
                </ul>
              </section>

              <section>
                <h3 className="mb-1 font-semibold text-white">Sliders, Playback & View</h3>
                <ul className="space-y-1.5 text-slate-400">
                  <li>
                    <span className="font-semibold text-slate-200">Sun Speed:</span> Adjusts the Sun’s forward speed,
                    which stretches or compresses the helices along its path. <Code>1.00×</Code> is the true galactic
                    speed.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-200">Time Span:</span> Sets the total duration rendered along
                    the trajectory from <Code>{SPAN_RANGE.min}</Code> to <Code>{SPAN_RANGE.max}</Code> Earth years. Off in{" "}
                    {heliocentric.label}, which plays a year every {1 / REST_YEARS_PER_SECOND} s.
                  </li>
                  <li>
                    Releasing either slider, or stepping it with the keyboard, reframes the camera to fit, keeping its
                    angle.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-200">Play/Pause:</span> Freezes or resumes motion along
                    the path. The counter beside it shows years into the span ({heliocentric.label}: years gone by).
                    Playback crosses the span in {SWEEP_SECONDS} s, or more slowly when that would spin a body shown
                    more than {MAX_ORBITS_PER_SECOND} times a second, which would make it jump rather than move. So
                    showing the Moon or the inner planets slows it at longer spans, and a note after the counter says
                    which body.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-200">View:</span> Angled, Along Path and Side turn the
                    camera and fit the visible orbits: Along Path shows each helix as rings, Side its full length.
                    The chosen view stays highlighted until you orbit the camera; a reference frame refits at it, or
                    keeps your angle if none is.
                  </li>
                </ul>
              </section>

              <section>
                <h3 className="mb-1 font-semibold text-white">Bodies & Labels</h3>
                <ul className="space-y-1.5 text-slate-400">
                  <li>
                    <span className="font-semibold text-slate-200">Moon:</span> Toggles Earth’s Moon (27.32-day period,
                    ~13.37 orbits per Earth year). Its orbit is drawn about 120 times wider than it is, to be seen, so it
                    races round Earth and, at slow speeds, loops back along the path where the real Moon doesn’t.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-200">Inner Planets:</span> Toggles Mercury, Venus, and Mars at their
                    true orbital radii and speeds.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-200">Outer Planets:</span> Toggles Jupiter, Saturn, Uranus, and
                    Neptune at their true orbital radii and speeds.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-200">Symbols / Names:</span> Independently toggle
                    astronomical glyphs (<Code nowrap>☉ ⊕ ☽ ☿ ♀ ♂ ♃ ♄ ♅ ♆</Code>) and full body names.
                  </li>
                </ul>
              </section>
            </div>
          </div>
        </div>
      </div>
    </dialog>
  );
}
