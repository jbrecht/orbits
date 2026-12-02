import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import localFont from "next/font/local";
import { INTRO_SEEN_KEY } from "@/lib/orbit/intro";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

// The body symbols, at one size and stroke, and the arrow and minus keys, built by
// scripts/build-glyphs.mjs in a weight for the help's text and one for the labels'.
// It comes first in both font stacks, and unicode-range keeps it to its own
// characters, so everything else, the space included, still comes from Inter or
// JetBrains Mono.
const orbitGlyphs = localFont({
  src: [
    { path: "./fonts/orbit-glyphs-regular.otf", weight: "100 549" },
    { path: "./fonts/orbit-glyphs-semibold.otf", weight: "550 900" },
  ],
  variable: "--font-glyphs",
  // A fallback face here would have no unicode-range, so it would take over
  // all the text ahead of Inter.
  adjustFontFallback: false,
  declarations: [
    { prop: "unicode-range", value: "U+2190-2193, U+2212, U+2295, U+2609, U+263D, U+263F-2640, U+2642-2646" },
  ],
});

export const metadata: Metadata = {
  title: "Helical Trajectories — Planetary Orbits as the Sun Moves",
  description:
    "An interactive 3D view of the planets' orbits drawn as helices, traced as the Sun moves through the galaxy.",
};

export const viewport: Viewport = {
  themeColor: "#050811",
};

// A first visit plays the intro, which hides the controls; set before the page paints, so they never flash up.
// Not with reduced motion, since the intro is all motion. HelixVisualization takes over from here.
const INTRO_SCRIPT = `try{if(!localStorage.getItem(${JSON.stringify(INTRO_SEEN_KEY)})&&!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.setAttribute("data-intro","")}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The intro script may set data-intro before React hydrates.
    <html lang="en" className={`${orbitGlyphs.variable} ${inter.variable} ${jetbrainsMono.variable} h-full`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: INTRO_SCRIPT }} />
      </head>
      <body className="h-full">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
