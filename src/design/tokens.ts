/**
 * Design tokens — the single source of truth (PROMPT_MVP §5.2).
 *
 * `src/app/globals.css` mirrors these values as CSS variables. A unit test
 * (`tests/unit/tokens.test.ts`) fails if the two files drift apart, and checks
 * every text/background pairing against WCAG AA.
 *
 * Never use a raw colour, size or radius in a component. Use the Tailwind
 * utilities generated from these tokens (`bg-surface`, `text-muted`,
 * `text-small`, `rounded-base`, …).
 */

export const colorTokens = {
  bg: { light: "#FAFAF9", dark: "#0C0A09", usage: "Page background" },
  surface: { light: "#FFFFFF", dark: "#171514", usage: "Cards, panels" },
  line: { light: "#E7E5E4", dark: "#292524", usage: "Hairline borders, separators" },
  text: { light: "#0C0A09", dark: "#FAFAF9", usage: "Primary text, primary button" },
  muted: { light: "#78716C", dark: "#A8A29E", usage: "Secondary text" },
  positive: { light: "#15803D", dark: "#4ADE80", usage: "Merge, passed test, low risk" },
  negative: { light: "#B91C1C", dark: "#F87171", usage: "Reject, failed test, high risk" },
  caution: { light: "#A16207", dark: "#FACC15", usage: "Blocked test, medium risk" },
} as const;

export type ColorToken = keyof typeof colorTokens;
export type ThemeName = "light" | "dark";

/** Four sizes, no more. Line heights sit on the 4 px half-step of the 8 px grid. */
export const typeScale = {
  small: { sizePx: 13, lineHeightPx: 20 },
  body: { sizePx: 15, lineHeightPx: 24 },
  title: { sizePx: 20, lineHeightPx: 28 },
  display: { sizePx: 28, lineHeightPx: 36 },
} as const;

export type TypeSize = keyof typeof typeScale;

/** Two weights, no more. */
export const fontWeights = { normal: 400, semibold: 600 } as const;

/** One corner radius, 1 px borders, 8 px spacing grid, 1.5 icon stroke. */
export const shape = {
  radiusPx: 12,
  borderPx: 1,
  gridPx: 8,
  iconStroke: 1.5,
} as const;

/**
 * Text/background pairings that must meet WCAG AA (4.5:1 for normal text).
 * [foreground, background]
 */
export const contrastPairs: ReadonlyArray<readonly [ColorToken, ColorToken]> = [
  ["text", "bg"],
  ["text", "surface"],
  ["muted", "bg"],
  ["muted", "surface"],
  ["positive", "bg"],
  ["positive", "surface"],
  ["negative", "bg"],
  ["negative", "surface"],
  ["caution", "bg"],
  ["caution", "surface"],
  // Primary button: label in `bg` on a `text` fill.
  ["bg", "text"],
  ["surface", "text"],
];
