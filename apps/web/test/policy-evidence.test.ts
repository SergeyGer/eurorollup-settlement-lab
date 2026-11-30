import { describe, expect, it } from "vitest";
import { comparableOrderIds, deriveAffectedOrderId } from "../src/data/policy-lab.js";
import type { P01ComparisonPack } from "@eurorollup/policy-lab";

function pack(overrides: Partial<P01ComparisonPack> = {}): P01ComparisonPack {
  return {
    orderChanges: [
      { orderId: "P01-F-1450", changesDealingDate: false },
      { orderId: "P01-F-1530", changesDealingDate: true },
    ],
    deltas: { changedOrderIds: ["P01-F-1530"] },
    ...overrides,
  } as unknown as P01ComparisonPack;
}

describe("inline comparison evidence selection", () => {
  it("selects the changed order on the reference run", () => {
    expect(deriveAffectedOrderId(pack())).toBe("P01-F-1530");
  });

  it("derives the affected row from the computed result for other inputs", () => {
    const other = pack({ deltas: { changedOrderIds: ["P01-F-1450"] } as unknown as P01ComparisonPack["deltas"] });
    expect(deriveAffectedOrderId(other)).toBe("P01-F-1450");
    const unchanged = pack({ orderChanges: [{ orderId: "P01-F-1450", changesDealingDate: false }, { orderId: "P01-F-1530", changesDealingDate: false }] as unknown as P01ComparisonPack["orderChanges"], deltas: { changedOrderIds: [] } as unknown as P01ComparisonPack["deltas"] });
    expect(deriveAffectedOrderId(unchanged)).toBe("P01-F-1450");
  });

  it("lists changed orders first and keeps every order selectable", () => {
    expect(comparableOrderIds(pack())).toEqual(["P01-F-1530", "P01-F-1450"]);
    const both = pack({ deltas: { changedOrderIds: ["P01-F-1530", "P01-F-1450"] } as unknown as P01ComparisonPack["deltas"] });
    expect(comparableOrderIds(both)).toEqual(["P01-F-1530", "P01-F-1450"]);
  });

  it("returns null for an empty comparison", () => {
    expect(deriveAffectedOrderId(pack({ orderChanges: [], deltas: { changedOrderIds: [] } as unknown as P01ComparisonPack["deltas"] }))).toBeNull();
  });
});
