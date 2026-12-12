import { describe, expect, it } from "vitest";
import { matchesAge, parseAgeRange } from "./age-filter";

describe("client age filters", () => {
  it.each([
    ["6-12M", 6, 12, "9-12M", "12-18M"],
    ["12-24M", 12, 24, "18-24M", "6-12M"],
    ["2-4Y", 24, 48, "3Y", "4-6Y"],
    ["4-6Y", 48, 72, "5Y", "6-8Y"],
    ["6-8Y", 72, 96, "7Y", "8-10Y"],
    ["8-12Y", 96, 144, "8-10Y", "6-8Y"],
    ["12-16Y", 144, 192, "14Y", "8-12Y"],
  ] as const)("%s matches overlapping product ages only", (filter, min, max, matching, outside) => {
    expect(parseAgeRange(filter)).toEqual([min, max]);
    expect(matchesAge(filter, [matching])).toBe(true);
    expect(matchesAge(filter, [outside])).toBe(false);
    expect(matchesAge(filter, ["All ages"])).toBe(true);
  });

  it("keeps all products when All ages is selected", () => {
    expect(matchesAge("All ages", ["0-3M"])).toBe(true);
    expect(matchesAge(null, ["14Y"])).toBe(true);
  });

  it("matches both existing infant ranges in the broader filters", () => {
    expect(matchesAge("6-12M", ["6-9M"])).toBe(true);
    expect(matchesAge("6-12M", ["9-12M"])).toBe(true);
    expect(matchesAge("12-24M", ["12-18M"])).toBe(true);
    expect(matchesAge("12-24M", ["18-24M"])).toBe(true);
  });
});