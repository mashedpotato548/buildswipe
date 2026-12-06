import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AA_NORMAL, contrastRatio } from "@/design/contrast";
import { colorTokens, contrastPairs, type ColorToken, type ThemeName } from "@/design/tokens";

const css = readFileSync(path.resolve(import.meta.dirname, "../../src/app/globals.css"), "utf8");

/** Reads the `--token: #hex` declarations of one CSS block. */
function readBlock(selectorStart: string): Record<string, string> {
  const start = css.indexOf(selectorStart);
  if (start === -1) throw new Error(`Block not found: ${selectorStart}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  const values: Record<string, string> = {};
  for (const match of css.slice(open, close).matchAll(/--([a-z]+):\s*(#[0-9a-f]{6})/gi)) {
    values[match[1]] = match[2].toUpperCase();
  }
  return values;
}

const tokens = Object.keys(colorTokens) as ColorToken[];

describe("design tokens", () => {
  it("globals.css light values match tokens.ts", () => {
    const block = readBlock(':root,\n[data-theme="light"]');
    for (const token of tokens) expect(block[token], token).toBe(colorTokens[token].light);
  });

  it("globals.css dark values match tokens.ts, in both dark blocks", () => {
    const system = readBlock(':root:not([data-theme="light"])');
    const forced = readBlock('\n[data-theme="dark"]');
    for (const token of tokens) {
      expect(system[token], `system ${token}`).toBe(colorTokens[token].dark);
      expect(forced[token], `forced ${token}`).toBe(colorTokens[token].dark);
    }
  });

  it("defines exactly the eight tokens of the brief", () => {
    expect(tokens).toEqual([
      "bg",
      "surface",
      "line",
      "text",
      "muted",
      "positive",
      "negative",
      "caution",
    ]);
  });
});

describe("contrast (WCAG AA)", () => {
  it("computes known ratios", () => {
    expect(contrastRatio("#000000", "#FFFFFF")).toBeCloseTo(21, 5);
    expect(contrastRatio("#FFFFFF", "#FFFFFF")).toBeCloseTo(1, 5);
  });

  for (const theme of ["light", "dark"] as ThemeName[]) {
    for (const [foreground, background] of contrastPairs) {
      it(`${theme}: ${foreground} on ${background} is at least ${AA_NORMAL}:1`, () => {
        const ratio = contrastRatio(colorTokens[foreground][theme], colorTokens[background][theme]);
        expect(ratio).toBeGreaterThanOrEqual(AA_NORMAL);
      });
    }
  }
});

describe("theme restrictions", () => {
  it("clears Tailwind's default scales so only tokens exist", () => {
    for (const namespace of ["color", "text", "font-weight", "radius", "shadow"]) {
      expect(css, namespace).toContain(`--${namespace}-*: initial;`);
    }
  });

  it("has exactly four text sizes and one radius", () => {
    const sizes = [...css.matchAll(/--text-([a-z]+):\s*(\d+)px;/g)].map((m) => Number(m[2]));
    expect(sizes).toEqual([13, 15, 20, 28]);
    const radii = [...css.matchAll(/--radius-([a-z]+):\s*(\d+)px;/g)].map((m) => Number(m[2]));
    expect(radii).toEqual([12]);
  });
});
