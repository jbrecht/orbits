# Using Orbits

This page covers every control in Orbits ([try it live](https://orbits.threepennylabs.com); the page is titled *Helical Trajectories*). For what the scene means and where its numbers come from, see [The science behind Orbits](science.md). The app is built for desktop browsers, with a mouse or trackpad and a keyboard.

## What's on screen

- **The scene**: the Sun's path, a dashed yellow line with an arrow pointing the way it's heading; each body's path; and a dashed line joining each planet to the Sun.
- **The info panel**, at the top left: the title, and hints for the mouse.
- **The ? button**, at the top right: the help.
- **The control bar**, along the bottom: everything else.

## When it opens

On your first visit, Orbits offers a short narrated intro, with subtitles; the line under the button that starts it says how long it runs. Press **Play intro with sound**, or Space or Enter, to start it. While it plays:

| Key | Does |
|---|---|
| Space | Pause or resume |
| Esc | Skip the intro |
| M | Mute or unmute the narration |
| ? | Open the help |

At the end, choose **Start exploring** (or press Esc) to take the controls, or **Watch again**. You can replay it any time from the help, with **Watch the intro**.

When the intro ends, or you skip it, you're at **Nearby Stars (LSR)**, playing, with Earth and the inner planets over a **2-year** span, seen from the **Angled** view. On later visits the page opens the same way, with Earth alone. If your browser asks for reduced motion, there's no intro, and the page opens paused.

The **?** button, or the ? key, opens the help, *Reading the Helices*. Its two tabs, What You're Seeing and Controls, cover much of the same ground as these pages.

## Camera

| Mouse or trackpad | Keyboard | Does |
|---|---|---|
| Drag | ← → ↑ ↓ | Orbit the camera around the Sun's path |
| Scroll or pinch | + − | Zoom in and out |
| Shift-drag or right-drag | Shift + arrows | Pan the view |

Holding an arrow or + / − key moves the camera smoothly for as long as it's held.

## The control bar

Releasing either slider on the bar, or stepping it with the keyboard, reframes the camera to fit what's drawn, from the highlighted view (see [View](#view)), or from your own angle if none is highlighted.

### Sun Speed and Frame

**Sun Speed** sets how fast the Sun moves along its path, which stretches or compresses the helices. It reads in km/s and as a multiple of the Sun's real galactic speed, so **1.00×** is 251 km/s. Slide it all the way to 0 to hold the Sun still, the same as choosing Heliocentric. Once you've moved the slider anywhere but 0, the speed is labeled Custom Speed until you choose a frame.

The **Frame** buttons set the Sun Speed to match a reference frame:

- **Galactic Orbit:** the Sun's orbit round the Milky Way, 251 km/s.
- **Nearby Stars (LSR):** the Sun's motion relative to the stars around it, 19.5 km/s.
- **Heliocentric:** the Sun held still.

The first two also turn the sky and the orbits' tilt to match where the Sun is heading in that frame. Moving the Sun Speed slider or choosing Heliocentric doesn't turn the sky: it stays as the last moving frame left it.

### Time Span

**Time Span** sets how many Earth years from today playback runs before it starts over, from 1 to 100. Each path is drawn as its body travels, and starts over with it. In Heliocentric the span is off, since each path is then a closed orbit; there, at 1×, playback runs a year every 5 seconds.

### Play, the date and playback speed

- **Play/Pause** (or Space) freezes or resumes the motion.
- **The date** beside it is the moment drawn. It starts at today's date and goes back to it each time playback reaches the end of the span, or when you shorten the span so it no longer reaches that date. In Heliocentric it keeps counting on.
- **Playback speed**, the button after the date, sets how fast time runs on screen: ¼×, ½×, 1×, 2× or 4×. Click it for faster and Shift-click for slower, going round at the ends; or press [ for slower and ] for faster, which stop at the ends. It changes only how fast you watch, not the Sun's speed or the shape of the paths.

At 1×, playback crosses the whole span in 10 seconds. But a planet that goes round more than 3 times a second would seem to jump rather than move, so where a planet's orbit is drawn large on screen, playback slows to keep it under that. (An orbit drawn small may go round faster, since its planet moves only a few pixels.) So playback can run slower than you chose: at long spans, at 2× or 4×, and sooner with the inner planets shown or when you zoom in on them. A note after the button, such as *Slowed for Mercury*, names the planet.

### Show

- **Inner Planets** turns Mercury, Venus and Mars on or off.
- **Outer Planets** turns Jupiter, Saturn, Uranus and Neptune on or off.

Earth and the Sun are always shown. Turning a group on reframes the camera, keeping its angle, if the new planets would reach off screen, unless you've already zoomed or panned the Sun or a path off screen yourself. Turning a group off leaves the camera where it is; press a View button to reframe.

### View

Each View button turns the camera to a set angle and fits everything shown on screen.

| Button | Key | Shown | Looks |
|---|---|---|---|
| **Angled** | 1 or R | while the Sun moves | at the helices from an angle: the starting view |
| **Along Path** | 2 | while the Sun moves | down the Sun's path, so each helix shows as rings |
| **Side** | 3 | while the Sun moves | across the path, with the north side of the Milky Way's disc up, showing each helix's full length |
| **Face-on** | 4 | in Heliocentric | straight down onto the ecliptic from its north, showing each orbit's shape with the Sun off-center |

The chosen view stays highlighted until you orbit the camera; panning and zooming keep it. Choosing a frame refits the camera at the highlighted view, or keeps your own angle if none is highlighted. Stopping the Sun switches to Face-on, and starting it again to Angled.

## Settings

The gear button at the right end of the control bar opens Settings.

- **Symbols** and **Names** each turn on or off a part of the bodies' labels: the astronomical symbols and the full names.

  | ☉ | ⊕ | ☿ | ♀ | ♂ | ♃ | ♄ | ♅ | ♆ |
  |---|---|---|---|---|---|---|---|---|
  | Sun | Earth | Mercury | Venus | Mars | Jupiter | Saturn | Uranus | Neptune |

- **True Sizes** draws the Sun and planets at their real sizes next to their orbits. Each planet shrinks to a dot, at least 2 pixels wide and ringed in dark so you can find it on its path, with its label moved in beside it. The camera stays where it is. With Symbols and Names both off, the dashed lines to the Sun show which dots are planets.
- **Sun's Velocity Arrows**, in Heliocentric, draws arrows from the Sun for its speed relative to nearby stars, the galaxy, the Local Group and the cosmic microwave background (see [the science](science.md#four-ways-of-measuring-the-suns-motion)), and reframes the camera to fit them. Turning them off reframes it again, unless you've turned the camera since pressing a View button.

  With labels on, an arrow is drawn only where its name fits beside its arrowhead. One seen end-on or from far out, too short to show its direction, is hidden until you turn or zoom in; so is one whose arrowhead is under a label or crowded by planets. While playing, an arrow that a label or planet is about to pass over stays hidden too: pause to see it. A note under the toggle says when some are hidden. With Symbols and Names both off, the arrows are drawn without names: tell them apart by color (pink for nearby stars, green for the galaxy, violet for the Local Group, lime for the CMB).

## Keyboard shortcuts

| Key | Does |
|---|---|
| ← → ↑ ↓ | Orbit the camera |
| Shift + arrows | Pan |
| + − | Zoom |
| Space | Play or pause |
| [ ] | Play slower or faster |
| 1 or R | Angled view |
| 2 | Along Path view |
| 3 | Side view |
| 4 | Face-on view (in Heliocentric) |
| ? | Open the help |

When a slider has focus, the arrow keys move it rather than the camera.

## If it doesn't run

Orbits needs WebGL 2. Without it, the info panel says so, and the playback and camera controls are disabled.
