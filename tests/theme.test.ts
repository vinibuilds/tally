import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Intent: the look spec asks for AA contrast in both themes (FOCU-16 plan, "Everywhere"), and the
// futuristic look (FOCU-38 plan, Volt palette) keeps it: every token is an opaque hex.
const css = readFileSync(new URL("../src/index.css", import.meta.url), "utf8");

function vars(block: string): Record<string, string> {
  return Object.fromEntries(
    [...block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]),
  );
}
const light = vars(css.slice(css.indexOf(":root"), css.indexOf("@media")));
const dark = { ...light, ...vars(css.slice(css.indexOf("@media"), css.indexOf("@theme"))) };

const channel = (v: number) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
function lum(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
function contrast(a: string, b: string): number {
  const [hi = 0, lo = 0] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Text pairs the app draws; each needs 4.5:1.
const TEXT: [string, string][] = [
  ["fg", "bg"],
  ["fg", "surface"],
  ["muted", "bg"],
  ["muted", "surface"],
  ["strong", "bg"],
  ["bg", "strong"],
  ["on-accent", "accent"],
  ["on-done", "done"],
  ["claude", "bg"],
  ["claude", "surface"],
];

describe.each([
  ["light", light],
  ["dark", dark],
])("%s theme", (_name, theme) => {
  it.each(TEXT)("%s on %s reaches AA (4.5:1)", (fg, bg) => {
    expect(contrast(theme[fg] ?? "", theme[bg] ?? "")).toBeGreaterThanOrEqual(4.5);
  });
  it("keeps each grid shade distinguishable from the page (3:1 for the darkest, lighter ones step up)", () => {
    const shades = ["g0", "g1", "g2", "g3", "g4"].map((k) => theme[k] ?? "");
    expect(contrast(theme.g4 ?? "", theme.bg ?? "")).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < shades.length; i++)
      expect(contrast(shades[i] ?? "", theme.bg ?? "")).toBeGreaterThan(
        contrast(shades[i - 1] ?? "", theme.bg ?? ""),
      );
  });
});
