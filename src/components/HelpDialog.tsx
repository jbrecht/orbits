import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { MAX_ORBITS_PER_SECOND, REST_YEARS_PER_SECOND, SPAN_RANGE, SWEEP_SECONDS } from "@/lib/orbit/constants";
import { SHORTCUT_KEYS } from "@/lib/orbit/keyboard";
import { sunSpeedKms } from "@/lib/orbit/physics";
import { orbitTiltDeg } from "@/lib/orbit/sky";
import { SUN_VELOCITIES, type VelocityId } from "@/lib/orbit/velocities";
import { formatKms, formatPlaybackSpeed, PLAYBACK_SPEEDS, PRESETS, type PresetId, type SkyFrameId } from "@/lib/orbit/view";
import { ThreepennyLabsLink } from "./Credit";
import { Kbd } from "./Kbd";

function preset(id: PresetId) {
  const p = PRESETS.find((x) => x.id === id)!;
  return { ...p, kms: sunSpeedKms(p.pitchAU) };
}

function skyPreset(id: SkyFrameId) {
  return { ...preset(id), tiltDeg: Math.round(orbitTiltDeg(id)) };
}

/** How Help names each motion, what it adds about it, and its arrow's colour (`SUN_VELOCITIES`). */
const MOTIONS: Record<VelocityId, { name: string; note?: string; dot: string }> = {
  lsr: { name: "Nearby stars", dot: "bg-pink-400" },
  galactic: { name: "The galaxy", note: "as it orbits the center", dot: "bg-green-400" },
  localGroup: {
    name: "The Local Group",
    note: "close to the galaxy’s arrow, since most of it is that same orbit",
    dot: "bg-violet-400",
  },
  cmb: {
    name: "The cosmic microwave background (CMB)",
    note: "somewhere else entirely, because the Local Group itself moves at about 600 km/s relative to it",
    dot: "bg-lime-300",
  },
};

const TABS = [
  { id: "seeing", label: "What You’re Seeing" },
  { id: "controls", label: "Controls" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/** The tab an arrow, Home or End key moves to from `from`, or null for any other key. Left and right wrap round. */
function tabAfterKey(key: string, from: TabId): TabId | null {
  const i = TABS.findIndex((t) => t.id === from);
  const n = TABS.length;
  const to: number | undefined = { ArrowLeft: (i - 1 + n) % n, ArrowRight: (i + 1) % n, Home: 0, End: n - 1 }[key];
  return to === undefined ? null : TABS[to].id;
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
  onWatchIntro,
}: {
  open: boolean;
  openedByKeyboard: boolean;
  onClose: () => void;
  /** Plays the intro again; without it, there's no button for that (no WebGL, or the intro is playing). */
  onWatchIntro?: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const pressedBackdrop = useRef(false);
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  const ids = useId();
  const [tab, setTab] = useState<TabId>(TABS[0].id);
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
      // showModal focuses the scroll area, the first focusable element inside.
      close.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, openedByKeyboard]);

  const ringOn = (e: KeyboardEvent<HTMLDialogElement>) => {
    if ((e.metaKey || e.ctrlKey || e.altKey) && e.key !== "Tab") return;
    delete closeRef.current!.dataset.quietRing;
  };

  const moveBetweenTabs = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const to = tabAfterKey(e.key, tab);
    if (!to) return;
    e.preventDefault();
    setTab(to);
    tabRefs.current[to]!.focus();
  };

  const panel = (id: TabId, children: ReactNode) => {
    const selected = id === tab;
    return (
      <div
        role="tabpanel"
        id={`${ids}-panel-${id}`}
        aria-labelledby={`${ids}-tab-${id}`}
        inert={!selected}
        className={`col-start-1 row-start-1 grid gap-4 md:grid-cols-2 md:items-start md:gap-x-8${selected ? "" : " invisible"}`}
      >
        {children}
      </div>
    );
  };

  const galactic = skyPreset("galactic");
  const lsr = skyPreset("lsr");
  const heliocentric = preset("heliocentric");

  return (
    <dialog
      ref={ref}
      aria-labelledby="help-title"
      onClose={() => {
        // However it was closed, Help opens again on the first tab.
        setTab(TABS[0].id);
        onClose();
      }}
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
      className="glass-panel m-auto w-[calc(100%-2rem)] max-w-lg md:max-w-4xl rounded-2xl border-slate-700/80! p-0 text-slate-200 backdrop:bg-slate-950/75 backdrop:backdrop-blur-xs focus-visible:outline-none"
    >
      {/* A click on text lands focus here rather than on the <dialog>, so the keys
          scroll this area; from the <dialog> they scroll nothing. `relative` keeps
          the links' sr-only text inside it, or the <dialog> itself scrolls. */}
      <div
        ref={scrollRef}
        tabIndex={-1}
        onScroll={measure}
        data-more={more || undefined}
        className="relative max-h-[90vh] overflow-y-auto p-5 focus-visible:outline-none data-more:fade-bottom"
      >
        <div ref={contentRef}>
          <div className="flex items-center justify-between pb-2">
            <h2 id="help-title" className="text-base font-bold text-white sm:text-lg">
              Reading the Helices
            </h2>
            <div className="flex items-center gap-2">
              {onWatchIntro && (
                <button
                  type="button"
                  onClick={() => {
                    ref.current!.close();
                    onWatchIntro();
                  }}
                  className="flex h-8 items-center rounded-lg bg-slate-800/90 px-2.5 text-xs font-semibold text-slate-300 transition hover:bg-slate-700 hover:text-white"
                >
                  Watch the intro
                </button>
              )}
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
          </div>

          <div
            role="tablist"
            aria-label="Help topics"
            onKeyDown={moveBetweenTabs}
            className="mt-1 flex gap-2 border-b border-slate-700/70"
          >
            {TABS.map(({ id, label }) => {
              const selected = id === tab;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`${ids}-tab-${id}`}
                  aria-selected={selected}
                  aria-controls={`${ids}-panel-${id}`}
                  tabIndex={selected ? 0 : -1}
                  ref={(el) => {
                    tabRefs.current[id] = el;
                  }}
                  onClick={() => setTab(id)}
                  className={`-mb-px border-b-2 px-1.5 py-2 first:-ml-1.5 text-sm font-semibold transition focus-visible:rounded-md focus-visible:outline-offset-[-2px] ${
                    selected ? "border-slate-200 text-white" : "border-transparent text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Both panels share one cell, so the dialog keeps the taller one's height and doesn't jump between tabs. */}
          <div className="mt-4 grid text-xs leading-relaxed text-slate-300">
            {panel(
              "seeing",
              <>
                <div className="space-y-4">
                  <section>
                    <h3 className="mb-1 font-semibold text-white">The Helices</h3>
                    <p className="text-slate-400">
                      The Sun moves through space and carries the planets with it. Each planet keeps going round the Sun, so its
                      path through space stretches into a helix: the faster the Sun moves, the more stretched the helix.
                    </p>
                    <p className="mt-1.5 text-slate-400">
                      The dashed yellow line and its arrow are the Sun’s straight path. Around the galaxy the Sun really
                      follows a curve, but one orbit of the galaxy takes about 200 million years, so over the longest span
                      drawn here, {SPAN_RANGE.max} years, the curve is far too gentle to see. Dashed lines join each planet
                      to the Sun.
                    </p>
                    <p className="mt-1.5 text-slate-400">
                      Each body starts where it really is today. The planets then follow their real orbits: ellipses with
                      the Sun off-center, most visibly in Mercury’s and Mars’s, so each speeds up as it nears the Sun. For
                      the next hundred years each planet stays within a degree of its real place.
                    </p>
                    <p className="mt-1.5 text-slate-400">
                      The sizes aren’t to scale: the Sun and the planets are drawn far larger than they are next to their
                      orbits, or they’d be too small to see. To see them at their real sizes, turn on True Sizes in
                      Settings (the gear button). Each shrinks to a dot, kept at least 2 pixels wide, with a dark ring so you can find it on its
                      path, and stays a dot at almost any zoom; only the Sun grows, to a few pixels.
                    </p>
                  </section>

                  <section>
                    <h3 className="mb-1 font-semibold text-white">The Sky</h3>
                    <p className="text-slate-400">
                      The stars are the real night sky, the ones bright enough to see by eye, turned so the yellow arrow points where
                      the Sun is heading: toward Hercules, near Vega, relative to nearby stars, and toward Cygnus as it orbits
                      the galaxy.
                    </p>
                    <p className="mt-1.5 text-slate-400">
                      In {heliocentric.label}, a faint purple disc through the Sun shows the ecliptic, the plane of Earth’s
                      orbit, and a faint purple line shows the same plane across the stars. From Earth, the Sun travels
                      along that line and the Moon and planets stay close to it. The line circles the whole sky, so from
                      some angles it’s off screen: drag to turn the view and it sweeps into sight.
                    </p>
                  </section>

                  <section>
                    <h3 className="mb-1 font-semibold text-white">The Sun’s Motions</h3>
                    <p className="text-slate-400">
                      With the Sun held still, arrows from it can show how fast it really moves, and which way: turn on Sun’s
                      Velocity Arrows in Settings (the gear button). Their lengths, from the Sun’s edge, are in
                      proportion. An arrow whose head is in view is drawn only with its name beside it. One too short on
                      screen to show its direction, as when seen end-on or from far out, is hidden until you turn or zoom in.
                      So is one with no room for its name by its head, as when the head is under a label or planets crowd
                      it. While playing, one that a label or Earth is about to pass over, or that passing planets would
                      soon leave no room to name, stays hidden as well: pause to see it. With Symbols and Names both off
                      the arrows are drawn unnamed: tell them apart by the colors below.
                    </p>
                    <ul className="mt-1.5 space-y-1.5 text-slate-400">
                      {SUN_VELOCITIES.map((v) => {
                        const { name, note, dot } = MOTIONS[v.id];
                        return (
                          <li key={v.id}>
                            <span aria-hidden className={`mr-1.5 inline-block size-2 rounded-full ${dot}`} />
                            <span className="font-semibold text-slate-200">{name}:</span> {formatKms(v.kms)} toward{" "}
                            {v.constellation}
                            {note ? `, ${note}` : ""}.{" "}
                            <a
                              href={v.source.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-sky-300 underline decoration-sky-300/40 underline-offset-2 hover:text-sky-200"
                            >
                              {v.source.title}
                              <span className="sr-only"> (opens in a new tab)</span>
                            </a>
                          </li>
                        );
                      })}
                    </ul>
                  </section>
                </div>
                <div className="space-y-4">
                  <section>
                    <h3 className="mb-1 font-semibold text-white">The Tilt</h3>
                    <p className="text-slate-400">
                      The orbits lie in or near the ecliptic, which is tilted as it really is against these stars: about{" "}
                      {lsr.tiltDeg}° from perpendicular to the Sun’s path relative to nearby stars, and about{" "}
                      {galactic.tiltDeg}° as it orbits the galaxy. So each planet swings forward and back along the path
                      as it goes round. At slow speeds, like the Sun’s relative to nearby stars, Earth’s forward motion
                      nearly stops once a year. In the Angled view that slow stretch usually looks like a small loop,
                      though Earth never turns back; Mercury and Venus, which move faster, really do loop back.
                    </p>
                    <p className="mt-1.5 text-slate-400">
                      From the Angled view you see the orbits from one side at {lsr.label} and from the other at{" "}
                      {galactic.label}, so the planets seem to go round in opposite directions. In{" "}
                      {heliocentric.label}, seen Face-on from the ecliptic’s north, they go round the Sun counter-clockwise.
                    </p>
                  </section>

                  <section>
                    <h3 className="mb-1 font-semibold text-white">The Orbits’ Inclinations</h3>
                    <p className="text-slate-400">
                      Every orbit but Earth’s is inclined a few degrees to the ecliptic. In {heliocentric.label}, with
                      Inner or Outer Planets on, each planet’s path is drawn fainter where it runs south of the ecliptic, on
                      the far side of the disc as Face-on sees it. It switches between bright and faint at the two points
                      where the orbit crosses Earth’s plane. The dimming shows which side, not how far: every inclination
                      is only a few degrees. The fainter halves overlap, all taking in the same stretch, since the orbits
                      tilt in roughly the same direction. Earth’s own path lies in the ecliptic, so it’s bright all the way
                      round.
                    </p>
                    <p className="mt-1.5 text-slate-400">
                      To see the inclinations themselves, turn on Inner Planets and drag sideways from Face-on a quarter
                      turn or a little more, slowing near the end, until the disc closes to a line along the purple line
                      on the stars. Earth’s orbit lies flat along it, and Mars’s tilts away from it, as a slanted line or a
                      thin loop depending on which way you turned; with Outer Planets on, so does Neptune’s. Mercury’s is
                      inclined most, by 7°, but its orbit is too close to the Sun to see from there. Press Face-on to see
                      the disc face-on again.
                    </p>
                  </section>

                  <section>
                    <h3 className="mb-1 font-semibold text-white">Reference Frames</h3>
                    <ul className="space-y-1.5 text-slate-400">
                      <li>
                        <span className="font-semibold text-slate-200">{galactic.label}:</span>{" "}
                        The Sun’s orbit round the center of the Milky Way (~{formatKms(galactic.kms)},{" "}
                        {galactic.pitchAU} AU/yr).
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">{lsr.label}:</span>{" "}
                        The Sun’s own motion relative to the stars around it (~{formatKms(lsr.kms)}, {lsr.pitchAU} AU/yr).
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">{heliocentric.label}:</span>{" "}
                        The Sun held still ({formatKms(heliocentric.kms)}): closed orbits, the ecliptic’s disc, the other
                        planets’ paths fainter south of it. The sky stays as the last moving frame left it.
                        With the Sun’s velocity arrows shown, the dashed line comes back, without the yellow arrow, running
                        along that frame’s own colored arrow when it’s drawn (see The Sun’s Motions).
                      </li>
                    </ul>
                  </section>
                </div>
                <p className="border-t border-slate-700/70 pt-3 text-slate-400 md:col-span-2">
                  Helical Trajectories is brought to you by{" "}
                  <ThreepennyLabsLink className="text-sky-300 underline decoration-sky-300/40 underline-offset-2 hover:text-sky-200" />
                  .
                </p>
              </>,
            )}
            {panel(
              "controls",
              <>
                <div className="space-y-4">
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
                        <Kbd>{SHORTCUT_KEYS.slower}</Kbd> <Kbd>{SHORTCUT_KEYS.faster}</Kbd>
                      </dt>
                      <dd>
                        Play slower or faster ({formatPlaybackSpeed(PLAYBACK_SPEEDS[0])} to{" "}
                        {formatPlaybackSpeed(PLAYBACK_SPEEDS.at(-1)!)})
                      </dd>
                      <dt className="font-medium text-slate-200">
                        <Kbd>{SHORTCUT_KEYS.angledView}</Kbd> or <Kbd>{SHORTCUT_KEYS.resetView}</Kbd>
                      </dt>
                      <dd>Angled: the starting view, while the Sun moves</dd>
                      <dt className="font-medium text-slate-200">
                        <Kbd>{SHORTCUT_KEYS.pathView}</Kbd>
                      </dt>
                      <dd>Along Path: down the Sun’s path, while it moves</dd>
                      <dt className="font-medium text-slate-200">
                        <Kbd>{SHORTCUT_KEYS.sideView}</Kbd>
                      </dt>
                      <dd>Side: across the path, north up, while the Sun moves</dd>
                      <dt className="font-medium text-slate-200">
                        <Kbd>{SHORTCUT_KEYS.faceOnView}</Kbd>
                      </dt>
                      <dd>Face-on: down onto the ecliptic, in {heliocentric.label}</dd>
                      <dt className="font-medium text-slate-200">
                        <Kbd>{SHORTCUT_KEYS.help}</Kbd>
                      </dt>
                      <dd>Open this help</dd>
                    </dl>
                  </section>

                  <section>
                    <h3 className="mb-1 font-semibold text-white">Bodies & Labels</h3>
                    <ul className="space-y-1.5 text-slate-400">
                      <li>
                        <span className="font-semibold text-slate-200">Inner Planets:</span> Toggles Mercury, Venus, and Mars on their
                        real orbits.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">Outer Planets:</span> Toggles Jupiter, Saturn, Uranus, and
                        Neptune on their real orbits.
                      </li>
                      <li>
                        Turning on a group of planets reframes the camera, keeping its angle, if they’d reach off
                        screen, unless you’ve already zoomed or panned the Sun or a path off screen. Turning one off
                        leaves the camera where it is; press a View button to reframe.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">Symbols / Names:</span> In Settings (the gear
                        button). Independently toggle astronomical glyphs (<Code nowrap>☉ ⊕ ☿ ♀ ♂ ♃ ♄ ♅ ♆</Code>) and full
                        body names.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">True Sizes:</span> Also in Settings. Draws the Sun
                        and the planets at their real sizes next to their orbits, as dots, with each label moved in beside
                        its dot. The camera stays where it is. With Symbols and Names both off, the dashed lines to the
                        Sun show which dots are planets.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">Sun’s Velocity Arrows:</span> Also in Settings. In{" "}
                        {heliocentric.label}, draws the arrows described in The Sun’s Motions and reframes the camera to fit
                        them; turning them off reframes it again, unless you’ve turned the camera since pressing a View.
                      </li>
                    </ul>
                  </section>
                </div>
                <div className="space-y-4">
                  <section>
                    <h3 className="mb-1 font-semibold text-white">Sliders, Playback & View</h3>
                    <ul className="space-y-1.5 text-slate-400">
                      <li>
                        <span className="font-semibold text-slate-200">Sun Speed:</span> Adjusts the Sun’s forward speed,
                        which stretches or compresses the helices along its path. <Code>1.00×</Code> is the true galactic
                        speed.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">Reference Frame:</span> {galactic.label},{" "}
                        {lsr.label} and {heliocentric.label} set the Sun Speed; the first two also turn the sky and the
                        orbits’ tilt to match. What You’re Seeing describes each.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">Time Span:</span> Sets how many Earth years from today
                        playback runs before it starts over, from <Code>{SPAN_RANGE.min}</Code> to{" "}
                        <Code>{SPAN_RANGE.max}</Code>; each path is drawn as its body goes, and starts over with it. Off in{" "}
                        {heliocentric.label}, which at 1× plays a year every {1 / REST_YEARS_PER_SECOND} s.
                      </li>
                      <li>
                        Releasing either slider, or stepping it with the keyboard, reframes the camera to fit, keeping its
                        angle.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">Play/Pause:</span> Freezes or resumes motion along
                        the path. The date beside it is the moment drawn: it begins at today’s date and goes back to it each
                        time playback reaches the end of the span, or when the span no longer reaches it ({heliocentric.label}:
                        it keeps counting on).
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">Playback Speed:</span> The button after the
                        date, or <Kbd>{SHORTCUT_KEYS.slower}</Kbd> and <Kbd>{SHORTCUT_KEYS.faster}</Kbd>, sets how fast
                        time runs on screen, from {formatPlaybackSpeed(PLAYBACK_SPEEDS[0])} to{" "}
                        {formatPlaybackSpeed(PLAYBACK_SPEEDS.at(-1)!)}; click it for faster and Shift‑click for slower,
                        going round at the ends. It changes only how fast you watch, not the Sun’s speed or the shape of
                        the paths. At 1×, playback crosses the span in {SWEEP_SECONDS} s. Where a body’s orbit is drawn
                        wide on screen, playback never spins it more than {MAX_ORBITS_PER_SECOND} times a second, which
                        would make it jump rather than move; where the orbit is drawn small, it may spin faster. So at
                        longer spans or higher speeds, sooner with the inner planets shown and the closer you zoom in
                        on them, it plays slower than chosen, and a note after the button says which body.
                      </li>
                      <li>
                        <span className="font-semibold text-slate-200">View:</span> while the Sun moves, Angled, Along
                        Path and Side turn the camera and fit the visible orbits: Along Path shows each helix as rings,
                        Side its full length. In {heliocentric.label} there’s no path to look along, so Face-on takes
                        their place: it looks square onto the ecliptic from its north, showing each orbit’s shape and the Sun
                        off-center in it. The
                        chosen view stays highlighted until you orbit the camera; a reference frame refits at it, or
                        keeps your angle if none is. Stopping the Sun goes to Face-on, and starting it again to Angled.
                      </li>
                    </ul>
                  </section>
                </div>
              </>,
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
