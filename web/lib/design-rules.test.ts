import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

// Enforces docs/design.md on every style and component file, so later work can't drift.
const WEB = fileURLToPath(new URL("..", import.meta.url));

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.(css|tsx|ts)$/.test(name) && !name.endsWith(".test.ts") ? [path] : [];
  });
}

const sources = ["app", "components"]
  .flatMap((dir) => walk(join(WEB, dir)))
  .map((path) => ({ path: relative(WEB, path), text: readFileSync(path, "utf8") }));
const globals = readFileSync(join(WEB, "app", "globals.css"), "utf8");

// acc.go.ke's colours, plus its body grey #788592 darkened to #5f6b78 to pass WCAG AA.
const PALETTE = new Set([
  "#ffffff", "#f8f9fa", "#e9ecef", "#dee2e6", "#ced4da", "#495057", "#343a40", "#212529",
  "#2a2c38", "#684035", "#28b8dc", "#788592", "#5f6b78", "#156072", "#dc3545",
]);

describe("design rules (docs/design.md)", () => {
  it("uses flat fills: no gradients", () => {
    const gradient = /(linear|radial|conic)-gradient\(|\bbg-(linear|radial|conic|gradient)-/i;
    for (const file of sources) expect(file.text, file.path).not.toMatch(gradient);
  });
  it("never sets text heavier than 600", () => {
    for (const file of sources) {
      expect(file.text, file.path).not.toMatch(/\bfont-(bold|extrabold|black)\b/);
      expect(file.text, file.path).not.toMatch(/font-weight:\s*(700|800|900|bold|bolder)\b/i);
    }
  });
  it("takes every theme colour from the ACC palette", () => {
    const used = globals.toLowerCase().match(/#[0-9a-f]{6}\b|#[0-9a-f]{3}\b/g) ?? [];
    expect(used.length).toBeGreaterThan(0);
    for (const colour of used) expect(PALETTE.has(colour), colour).toBe(true);
  });
  it("is light mode only: no dark theme", () => {
    expect(globals).not.toMatch(/^\s*\.dark\s*\{/m);
    expect(globals).not.toMatch(/prefers-color-scheme:\s*dark/);
    expect(globals).toMatch(/color-scheme:\s*light/);
  });
  it("sets text in Geist", () => {
    expect(globals).toMatch(/--font-sans:\s*var\(--font-geist-sans\)/);
  });
  it("makes reduced motion gentler: no movement or delays, fades only", () => {
    const block = globals.match(/@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\n\}/)?.[0] ?? "";
    expect(block).toMatch(/animation-delay:\s*0ms !important/);
    expect(block).toMatch(/\.enter\s*\{[^}]*animation-name:\s*fade !important/);
    const transitions = block.match(/transition-property:\s*([^;]+);/)?.[1] ?? "";
    expect(transitions).toMatch(/opacity/);
    expect(transitions).not.toMatch(/transform|translate|scale|all/);
  });
  it("never transitions all properties at once", () => {
    for (const file of sources) {
      expect(file.text, file.path).not.toMatch(/transition:\s*all\b|\btransition-all\b/);
    }
  });
});
