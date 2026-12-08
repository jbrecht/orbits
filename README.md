# Orbits

An interactive 3D view of the planets' paths through space. As the Sun moves through the galaxy it carries the planets along, so, seen by an observer at rest, each planet's trajectory is a helix. You can switch between reference frames (the Sun's galactic orbit, its motion relative to nearby stars, or the Sun held still), change the Sun's speed and the time span, and show the other planets alongside Earth.

Every direction shares one scale, and the orbits lie in or near the ecliptic at its true tilt to the Sun's path, so the shape you see is true. The Sun and planets are drawn far larger than they are, so they can be seen; True Sizes, in Settings, draws them at their real sizes, where each is a dot.

The stars behind the scene are the real naked-eye sky, turned so the Sun's arrow points where it's heading in the chosen frame: toward Hercules, near Vega, relative to nearby stars, and toward Cygnus around the galaxy.

## Running it

```sh
npm install
npm run dev        # http://localhost:3300
```

Other scripts: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

`npm run test:e2e` builds the app and runs the browser tests in `e2e/` against it with Playwright, in Chromium, serving the build on port 3302 so it doesn't collide with the dev server. Before the first run, install the browser:

```sh
npx playwright install chromium
npm run test:e2e
```

## Star data

`public/stars.bin` comes from the Yale Bright Star Catalogue, 5th edition (Hoffleit & Warren 1991): the 9,096 stars with positions, down to about magnitude 6.5. To rebuild it:

```sh
curl -O http://tdc-www.harvard.edu/catalogs/ybsc5.gz
node scripts/build-stars.mjs ybsc5.gz
```

## Glyph font

The body symbols (☉ ⊕ ☿ ♀ ♂ ♃ ♄ ♅ ♆) and the ← → ↑ ↓ − key caps come from Orbit Glyphs, `src/app/fonts/orbit-glyphs-*.otf`, which draws the symbols at one size and stroke width, matched to Inter, and the key caps matched to JetBrains Mono, in one weight for the help and one for the labels. Most outlines come from Noto Sans Symbols; ☉ is drawn as a ring and a dot, and − as the bar of JetBrains Mono's +. The script fetches Noto Sans Symbols, Inter and JetBrains Mono from Google Fonts:

```sh
node scripts/build-glyphs.mjs
```

Noto Sans Symbols is under the SIL Open Font License 1.1, and so is Orbit Glyphs (`src/app/fonts/OFL.txt`).

## Narration

The intro is narrated by the ElevenLabs voice Helen: one MP3 per line in `public/narration/`, listed with each clip's length in `src/lib/orbit/narration.json`, which the intro's timeline reads to hold any part whose line runs longer than its subtitle. Both are committed, so building and deploying need no key. When a subtitle's words change, `npm test` fails until the clips are made again:

```sh
npm run narration -- --dry-run   # which lines would be generated, and how many characters that bills
npm run narration
```

It reads `ELEVENLABS_API_KEY` (and `ELEVENLABS_VOICE_ID`, to use a voice other than Helen) from the environment or `.env`, which git ignores. Give it a key of its own: in ElevenLabs' Settings → API Keys, create one with Restrict Key on, only Text to Speech allowed, and a credit limit. It generates only lines whose words or voice settings have changed, so a run bills nothing when nothing has. It needs `ffprobe` (`brew install ffmpeg`) to measure each clip.

## Deploying

The app is a standard Next.js project with one static page. Import the repository in Vercel and keep the default settings, then turn on Web Analytics in the project's Analytics tab and redeploy: the page reports its visits there through `<Analytics />` in `src/app/layout.tsx`, and only deployments made after Analytics is on can serve its script.
