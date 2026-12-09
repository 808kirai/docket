import { describe, expect, it } from "vitest";
import robots from "../app/robots";

describe("robots.txt for the demo", () => {
  it("asks every crawler to stay out", () => {
    expect(robots()).toEqual({ rules: [{ userAgent: "*", disallow: "/" }] });
  });
});
