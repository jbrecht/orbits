# The science behind Orbits

Orbits ([try it live](https://orbits.threepennylabs.com); the page is titled *Helical Trajectories*) shows the paths the planets really take through space. This page explains what you're looking at, where the numbers come from, and what the picture simplifies. For what each button and key does, see [Using Orbits](controls.md).

## Why the paths are helices

We usually picture the planets going round a Sun that stands still. But the Sun is moving too: round the center of the Milky Way, and relative to the stars near it. It carries the planets along. Each planet keeps going round the Sun, so its path through space, seen from the stars around us rather than from the Sun, stretches into a helix: a corkscrew wound round the Sun's path. (What "moving" means depends on what you measure against; see [Reference frames](#reference-frames).)

In the app, the dashed yellow line and its arrow are the Sun's straight path, pointing the way it's heading, and a dashed line joins each planet to the Sun.

How stretched a helix is depends on two things:

- **The Sun's speed.** In one year the Sun moves some distance along its path, and Earth goes round once. That distance is the gap between the coils of Earth's helix, its *pitch*. The faster the Sun moves, the farther apart the coils.
- **The planet's year.** A planet with a longer year makes one turn while the Sun goes farther, so its coils are farther apart. A planet's pitch is Earth's pitch times its year in Earth years. One turn of Neptune's helix takes 165 years.

Distances here are in AU, astronomical units: 1 AU is the average distance from Earth to the Sun, about 150 million km. Earth goes about 6.3 AU round its orbit each year. Relative to nearby stars, the Sun moves about 4.1 AU a year, less than that, so Earth's helix is tightly coiled. Around the galaxy the Sun moves about 53 AU a year, more than eight times as far as Earth goes round its orbit, and the helix is stretched almost straight.

## Reference frames

There's no single true speed for the Sun. A speed is always measured against something, and what you measure against is the *reference frame*. Orbits offers three:

| Frame | The Sun's speed | What it shows |
|---|---|---|
| **Galactic Orbit** | about 251 km/s (52.95 AU a year), toward Cygnus, near the star Deneb | The Sun's orbit round the center of the Milky Way. The helices are stretched almost straight. |
| **Nearby Stars (LSR)** | about 19.5 km/s (4.11 AU a year), toward Hercules, near the star Vega | The Sun's own motion relative to the average motion of the stars around it, a reference called the *local standard of rest* (LSR). The coils are easy to see. |
| **Heliocentric** | 0 | The Sun held still, as we usually picture it: each path closes into an orbit. |

The direction the Sun is heading is its *apex*. Relative to nearby stars, it's the standard solar apex, in Hercules near Vega. Around the galaxy, it's the direction the galaxy turns at the Sun's position, in Cygnus near Deneb.

### Four ways of measuring the Sun's motion

With the Sun held still, turn on Sun's Velocity Arrows in Settings, and Orbits draws arrows showing how fast the Sun moves, and which way, against four different things. Their lengths, measured from the Sun's edge, are in proportion to their speeds.

| Color | Moving relative to | Speed | Toward | Source |
|---|---|---|---|---|
| Pink | Nearby stars | 19.5 km/s | Hercules | [Frisch 2006, after Mihalas & Binney 1981](https://arxiv.org/abs/astro-ph/0601359) |
| Green | The galaxy (as the Sun orbits its center) | 251 km/s | Cygnus | [Drimmel et al. 2023](https://arxiv.org/abs/2207.12977) |
| Violet | The Local Group of galaxies | 306 km/s | Lacerta | [Courteau & van den Bergh 1999](https://arxiv.org/abs/astro-ph/9903298) |
| Lime | The cosmic microwave background (CMB) | 370 km/s | Crater | [Planck 2018 results I, table 3](https://arxiv.org/abs/1807.06205) |

The Local Group's arrow lies close to the galaxy's, since most of the Sun's motion relative to the Local Group is its orbit round the galaxy. The CMB, the faint glow left over from the early universe that fills all of space, is the nearest thing there is to a universal "at rest". Its arrow points somewhere else entirely, because the Local Group itself moves at about 600 km/s relative to it.

## The orbits

Each body starts where it really is at the moment you open the page. The planets then follow their real orbits: ellipses with the Sun at one focus, so each planet speeds up as it nears the Sun and slows as it moves away. Mercury's and Mars's orbits are the most visibly off-center.

The orbits come from the [Keplerian Elements for Approximate Positions of the Major Planets](https://ssd.jpl.nasa.gov/planets/approx_pos.html) (Table 1) published by NASA's Jet Propulsion Laboratory (JPL). Those elements describe each orbit's size, shape and tilt, and they change slowly over the centuries. Orbits takes them as they are on the day you load the page and holds them fixed. Each planet then moves round its ellipse as Kepler's laws say. JPL fits the table to the years 1800–2050, but held fixed this way, each planet stays within a degree of where JPL's precise predictions (its Horizons system) put it through 2126.

## Scale

**One scale in every direction.** Distance along the Sun's path and distance across it use the same scale, so the helices have their true shape. Nothing is stretched along one axis to look better.

**The bodies are not to scale.** Next to their orbits, the planets are tiny: even Jupiter would be too small to see. So the Sun and planets are drawn far larger than they are. Turn on True Sizes in Settings to draw them at their real sizes. At any useful zoom each planet is then smaller than a pixel, so it's drawn as a dot you can find on its path; the Sun is a few pixels across.

## The sky

The stars behind the scene are the real night sky: the [Yale Bright Star Catalogue](http://tdc-www.harvard.edu/catalogs/bsc5.html), 5th edition (Hoffleit & Warren 1991), 9,096 stars down to about magnitude 6.5, the faintest a sharp eye can see under a dark sky. Each is drawn in its own color. The sky is turned so the Sun's arrow points at the apex of the chosen frame, with the north side of the Milky Way's disc up. The stars are drawn as if infinitely far away, as real ones effectively are at this scale: panning or zooming through the scene never brings one closer.

## The ecliptic and the tilt

The *ecliptic* is the plane of Earth's orbit. Seen from Earth, the Sun travels along it through the year, and the Moon and planets stay close to it. In Heliocentric, Orbits draws the ecliptic as a faint purple disc through the Sun and as a faint purple line circling the sky.

The ecliptic isn't square to the Sun's path. Against the stars it's tilted about 37° from perpendicular to the Sun's motion relative to nearby stars, and about 30° from perpendicular to its motion around the galaxy. So each planet swings forward and back along the Sun's path as it goes round, rather than circling squarely across it.

That tilt has some visible effects:

- **Loops that aren't loops.** At slow speeds, like the Sun's relative to nearby stars, Earth's forward motion nearly stops once a year, when its orbit carries it backward against the Sun's motion. From an angle that slow stretch usually looks like a small loop, though Earth never turns back. Mercury and Venus, which move faster round the Sun, really do loop back.
- **Which way round.** From the Angled view you see the orbits from one side in Nearby Stars and from the other side in Galactic Orbit, so the planets seem to go round in opposite directions. Seen from the ecliptic's north (the Face-on view), they always go round the Sun counter-clockwise.

### The orbits' inclinations

Every planet's orbit but Earth's is tilted a few degrees to the ecliptic; Mercury's most, by 7°. In Heliocentric, each planet's path is drawn fainter where it runs south of the ecliptic, which is the far side of the disc when you look Face-on. It switches between bright and faint where the orbit crosses Earth's plane, its *line of nodes*. The faint stretches of the different planets' paths all fall on roughly the same side of the Sun, since the orbits tilt in roughly the same direction. The dimming shows which side of the plane a path is on, not how far: every inclination is only a few degrees.

To see the inclinations themselves, turn on Inner Planets and, from Face-on, drag sideways about a quarter turn until the disc closes to a line. Earth's orbit lies flat along it and Mars's tilts away; with Outer Planets on, so does Neptune's. Mercury's tilt is the largest, but its orbit is too close to the Sun to see from there.

## What the picture simplifies

- **The Sun's path is drawn straight.** Around the galaxy the Sun really follows a curve, but one orbit of the galaxy takes about 200 million years, so over the 100 years at most that Orbits draws, the curve is far too gentle to see. That's once round a circle about 8.3 kiloparsecs (27,000 light-years) in radius at 251 km/s, the distance and speed [Drimmel et al. 2023](https://arxiv.org/abs/2207.12977) use.
- **The orbits are held fixed.** Each orbit keeps the shape and tilt it has today. Over a century the real ones change only slightly.
- **The Sun stays at each orbit's focus.** The real Sun wobbles round the solar system's center of mass by roughly its own width, mostly because of Jupiter.
- **The Moon isn't drawn.** At the scale where Earth's orbit fits on screen, the Moon's orbit would sit inside Earth's drawn sphere.
- **The bodies are drawn far larger than they are**, unless True Sizes is on (see [Scale](#scale)).
