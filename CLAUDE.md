# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

A Next.js app, deployed to Vercel, with one page, "Helical Trajectories": an interactive Three.js view of the planets' orbits as helices, traced as the Sun moves along a straight axis. Earth is always shown; the Moon and the inner and outer planets can be turned on. It started as a single HTML file (`helical_orbit_of_the_earth_3d_visualization.html`, still in the first commit on `main`).

It's built for desktop browsers. Phones aren't a target, so don't spend effort on phone layouts.

## Commands

- `npm run dev`: dev server on port **3300**. orbits owns 3300–3399 in claude-kit's `conventions/ports.md`.
- `npm run build`, `npm start`: production build, served on 3300.
- `npm test`: Vitest unit tests for `src/lib/orbit/` (the scene's camera controller runs against a stubbed `window`) and for the glyph font in `src/app/fonts/`, plus component tests in `src/components/` (Testing Library on happy-dom, opted into per file with `// @vitest-environment happy-dom`; `OrbitScene` is mocked).
- `npm run typecheck`: `next typegen && tsc --noEmit` (`LayoutProps` comes from the generated route types).
- `npm run lint`: ESLint.

## Stack

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, `three` from npm. Fonts are Inter and JetBrains Mono via `next/font` (`font-sans`, `font-mono`), with Orbit Glyphs ahead of both: a font of the body symbols and the arrow and minus keys, built by `scripts/build-glyphs.mjs` (see the README) and loaded with `next/font/local`, limited by `unicode-range` to its own characters. It draws the symbols at one size and stroke matched to Inter, and the keys matched to JetBrains Mono, in a weight for the help's text (up to 549) and one for the labels' semibold. Since it covers U+2212, a − in ordinary text renders as JetBrains Mono's minus too; today the only one on screen is the help's − key. The page has no data fetching and prerenders as static HTML; Three.js only runs in the browser, inside `HelixVisualization`'s effect.

## Architecture

- `src/lib/orbit/` holds the model, with no React or DOM:
  - `constants.ts`: physical constants and scale. `WORLD_UNITS_PER_AU = 3.0` (applied through `auToUnits`) applies to every direction alike, so the helices' shape on screen is true. Don't scale one axis on its own.
  - `bodies.ts`: planet data (`PLANETS`) and label metadata. The Moon uses the made-up `MOON_VISUAL_RADIUS_UNITS` on purpose: its true distance is smaller than Earth's sphere.
  - `physics.ts`: pure functions (km/s, axial scale, body positions, playback). Every body moves forward at the Sun's speed, so each position is `(sunX(years), 0, 0) + orbitOffset(plane, radius, years, period)`, where the offset is a 3D vector in the ecliptic, going round prograde from the vernal equinox. A planet's pitch is Earth's pitch × its period.
  - `view.ts`: `ViewState` (everything the user can change), `INITIAL_VIEW` and the presets (Galactic 52.95 AU/yr ≈ 251 km/s, LSR 4.11, Heliocentric 0). The help text computes its speeds from these values. `sunAtRest` (speed 0, which the slider reaching 0 also selects as Heliocentric) makes each path one full orbit, leaves the Moon's path and the arrow undrawn, and stops playback from starting over.
  - `cameraFit.ts`: the box around everything drawn for a view (only the arc a path covers when the span is shorter than its orbit) and the camera distance that puts every corner of it inside the area above the control bar (for Along Path, `viewBounds` in the controller leaves out the axis behind the path's start, which it sees end-on, and centres the box on the axis). The View buttons (Angled, Along Path, Side; `viewAngles` in the controller, Angled being the sky frame's `DEFAULT_ANGLES`) use it from that view's angle, and a preset or letting go of either slider from the pressed view's (or from the camera's current angle once it's been turned away from it); `FIT_FILL` in the controller sets how much of that area it fills. With the Sun at rest, and in Along Path, the box carries its sample points and the fit uses those instead, since a box's corners reach far past a tilted ring; each point has room for the sphere (or band, rings, or the Moon) that rides on it, and each label's anchor is a point too, so labels stay in view (the margin `FIT_FILL` leaves holds a label's half-height); `bodies.ts` shares those sizes and label offsets with `OrbitScene`. The box also covers the ring of Earth's orbit that moves with the Sun, which in Along Path sits nearer the camera than the helix and can set the fit.
  - `sky.ts`: the real star catalogue (`public/stars.bin`, built by `scripts/build-stars.mjs`; see the README), star colour and brightness, and `skyAxes`, which turns the sky so the scene's +x points at the frame's solar apex with galactic north up. `ViewState.skyFrame` (a `SkyFrameId`, galactic or lsr) is the last preset chosen that has an apex, so moving the speed slider or choosing Heliocentric doesn't turn the sky. `orbitalPlane` places the ecliptic against that sky: every orbit lies in it, tilted 30–37° from perpendicular to the Sun's path, so a preset re-tilts the paths too. `scene/SkyField.ts` draws the sky and is centred on the camera every frame, so the stars sit at infinity. `OrbitScene` renders it in its own pass before the scene, so nothing in the scene, however far, is ever behind the stars.
  - `scene/OrbitScene.ts`: owns the renderer and everything drawn. `scene/OrbitCameraController.ts` is the hand-written orbit/zoom/pan controller (no `OrbitControls`).
  - `keyboard.ts`: the shortcuts. `HelixVisualization` handles Space, 1–3 (the views; R is Angled too) and ?; the camera controller handles the arrows and +/−, moving the camera in `tick()` from `frame()` while a key is held, so motion doesn't wait for key repeat. `keyBelongsToTarget` leaves a key to the focused element when it's that element's own (slider arrows, Space on a button reached with Tab). Mouse focus is told apart with `trackFocusOrigin`, because Chrome turns `:focus-visible` on at the first key press.
- `src/components/`: `HelixVisualization` holds the `ViewState` in React, creates the `OrbitScene` once and passes it each new state with `scene.update(view)`. Setting `fitRequest` refits the camera (see `cameraFit.ts`) after the state is applied: the View buttons and keys go to their view, and presets and a slider's native `change` event (on release, not on every input) go to the pressed view, or keep the angle when none is pressed. Turning on the Moon or a planet group asks for the same refit with `shownFrom`, the view before: `OrbitScene` refits only if everything drawn was on screen before and isn't now (the controller's `pushedOffScreen`, which tests `bodyPoints`, points on the Sun and the paths, rather than the box's corners, ignoring the axis, labels and Earth's moving ring, which a zoom clips first), so a zoom or pan the user left something off screen with survives. Turning one off never refits. `cameraView`, the pressed view, is cleared through `SceneOverlays.onOrbit` the first time the user turns the camera after a view is set; panning and zooming keep it. `isPlaying` isn't stored with the rest: it follows `prefers-reduced-motion` until Play or Pause is pressed. If WebGL 2 is unavailable, `InfoPanel` says so in place of the drag hint and the playback and camera buttons are disabled. The rest are presentational: `InfoPanel`, `ControlBar`, `HelpDialog` (a native modal `<dialog>`), `BodyLabels`.
- **Two update paths in `OrbitScene`:**
  - `rebuildHelix()` disposes and recreates everything in `helixGroup` (the axis line, the orbit paths). `update()` calls it only when `helixInputsChanged` (in `view.ts`): pitch, span, visibility or sky frame. Anything new you add to `helixGroup` must be disposable this way.
  - `frame()` runs every animation frame and only moves things that already exist. Tethers get their endpoints and dash distances written into preallocated buffers via `setTether` (not `computeLineDistances()`, which allocates). Don't allocate geometry there.
- **The scene is centred above the control bar.** `OrbitScene` is given the bar's element, measures how much of the view it covers on every resize, and shifts the camera with `setViewOffset`. Anything that projects world positions to the screen must go through the camera's projection matrix (as labels do), not the canvas centre.
- **The animation phase lives in the scene, not React**, so React doesn't re-render every frame. The elapsed-time counter by the Play/Pause button is written by `frame()` too, through `SceneOverlays.elapsed`, and only when its text changes. A span change rescales it to keep relative progress, except with the Sun at rest, where it runs on past the span from wherever it was and is folded back into the span once the Sun moves again (`carryPhase`).
- **Labels are HTML, not sprites.** `BodyLabels` renders their text; `OrbitScene` moves them every frame by projecting world positions through refs, and hides them when they're behind the camera. `labelLayout.ts` fades a label that overlaps one nearer the camera and stacks labels nearest on top, except that Earth's label (given a higher `priority`) always wins; their sizes come from a `ResizeObserver`, not from reading layout each frame. The label at the arrow's tip (`APEX_LABELS` in `sky.ts`) is placed past the tip along the arrow's direction on screen (`beyondTip`), or beside the arrowhead when there's no room past it (`apexLabelCentre`), kept inside the view and clear of the info panel and the Help button (`SceneOverlays.obstacles`, measured on resize like the control bar), loses any overlap with a body's label, and is hidden when looking within 20° of the arrow, and with the Sun at rest.
- **Adding a planet** means an entry in `PLANETS` (and its id in `PLANET_IDS`) plus a style in `BodyLabels`' `LABEL_STYLES`, which TypeScript requires. Its symbol also goes in `SYMBOLS` in `scripts/build-glyphs.mjs` and in the `unicode-range` in `layout.tsx`, and the font is rebuilt; `orbitGlyphs.test.ts` fails until it is.
- **Colours match the r128 prototype.** `OrbitScene` turns off colour management, renders in linear sRGB and scales light intensities by π. Removing those makes every colour darker and more saturated. The Sun light's falloff still differs: r128 faded it linearly to zero at 300 units, so bodies far from the Sun are now lit somewhat more brightly.
- Playback speed scales with `spanYears`, so one sweep of the visible helix takes `SWEEP_SECONDS` (10 s). With the Sun at rest it runs at `REST_YEARS_PER_SECOND` instead, and the Time Span slider is disabled, since the span then changes nothing. Either way `playbackRate` caps it so the fastest body drawn (`fastestBody`: Earth, or the Moon or an inner planet when shown) turns at most `MAX_ORBITS_PER_SECOND` (3), since faster it jumps rather than moves. So a span longer than 30 years (7.2 with the inner planets shown, 2.2 with the Moon) takes longer than 10 s to sweep, and `ControlBar` says which body it's slowed for (`playbackSlowedFor`) after the counter. With the Sun at rest the cap doesn't apply with today's constants: `REST_YEARS_PER_SECOND` is under the Moon's cap.

## Roadmap

The roadmap is GitHub issues, managed with the `kit:roadmap` skill. Each kind of decision lives in
exactly one place:
- **Labels** say what kind of work: `bug`/`enhancement` plus areas `physics`, `scene`, `ui` (and `accessibility`). Never priority.
- **Milestones** are goals worked through in order: Polished on desktop → True to the sky. No milestone means backlog.
- **Owner:** John, who sets Priority and milestones and approves new issues.
- **The "Orbits Roadmap" Project** (https://github.com/users/jbrecht/projects/11) holds **Priority** (Now/Next/Later) and
  **Status** (Todo/In Progress/Done). Card order within a column is the sequence.
- **Blocked-by links** record real dependencies. Big issues split into sub-issues.
- **Why** a decision was made goes in the issue, as a "Decision (John, date)" line or a comment.

New work becomes an issue first (labels, milestone, Status Todo); John sets Priority.
Starting work on an issue: claim it (`roadmap.sh claim N` sets Status to In Progress), and
put `Fixes #N` in the PR (`Part of #N` while a criterion is deferred or can only be checked
after merge; `kit:do-issue` step 7 has the rule).
Change Priority or milestones only with John's approval.
