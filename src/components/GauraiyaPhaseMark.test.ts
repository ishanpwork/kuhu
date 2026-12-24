import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GauraiyaPhaseMark } from "./GauraiyaPhaseMark";
import type { CyclePhase } from "../types/cycle";

const render = (phase: CyclePhase | null) => renderToStaticMarkup(createElement(GauraiyaPhaseMark, { phase }));

describe("Gauraiya phase identity", () => {
  it("renders four different fully embedded offline marks", () => {
    const sources = (["menstrual", "follicular", "ovulation", "luteal"] as const).map(phase => {
      const html = render(phase);
      expect(html).toContain(`data-phase-mark="${phase}"`);
      const source = html.match(/src="([^"]+)"/)?.[1];
      expect(source).toMatch(/^data:image\/svg\+xml/);
      return source;
    });
    expect(new Set(sources).size).toBe(4);
  });
  it("uses the neutral companion for unknown and pregnancy and maps legacy fertile to follicular", () => {
    expect(render(null)).toContain(`data-phase-mark="neutral"`);
    expect(render("pregnancy")).toContain(`data-phase-mark="neutral"`);
    expect(render("fertile").match(/src="([^"]+)"/)?.[1]).toBe(render("follicular").match(/src="([^"]+)"/)?.[1]);
  });
});
