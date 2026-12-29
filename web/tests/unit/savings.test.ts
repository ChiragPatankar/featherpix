import { describe, expect, it } from "vitest";
import { describeSavings } from "../../src/lib/savings";

describe("describeSavings", () => {
  it("reports savings as a negative-signed badge", () => {
    expect(describeSavings(1000, 320)).toEqual({ percent: 68, kind: "smaller", label: "−68%" });
  });
  it("reports growth honestly", () => {
    expect(describeSavings(1000, 1120)).toEqual({ percent: -12, kind: "larger", label: "+12%" });
  });
  it("treats rounding to zero as the same size", () => {
    expect(describeSavings(1000, 1002).kind).toBe("same");
  });
  it("handles an empty original", () => {
    expect(describeSavings(0, 10).label).toBe("—");
  });
});
