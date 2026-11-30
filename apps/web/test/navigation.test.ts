import { describe, expect, it } from "vitest";
import {
  buildAppUrl,
  isAppView,
  isReceiptOrderId,
  parseAppLocation,
  portfolioIndex,
  withView,
} from "../src/navigation.js";

describe("public view navigation", () => {
  it("defaults to the seeded G01 portfolio", () => {
    expect(parseAppLocation("", "")).toEqual({ view: "portfolio", fixture: "G01", mode: "g01", replayIndex: null, receiptOrderId: null });
  });

  it("parses the film, portfolio, policy and receipt destinations", () => {
    expect(parseAppLocation("?view=film", "").view).toBe("film");
    expect(parseAppLocation("?view=trace", "").view).toBe("trace");
    expect(parseAppLocation("?view=portfolio&fixture=G01", "#replay/g01/0")).toEqual({ view: "portfolio", fixture: "G01", mode: "g01", replayIndex: 0, receiptOrderId: null });
    expect(parseAppLocation("?view=policy&fixture=P01", "").fixture).toBe("P01");
    expect(parseAppLocation("?view=receipt&order=G01-FUND-01", "")).toMatchObject({ view: "receipt", receiptOrderId: "G01-FUND-01" });
  });

  it("falls back safely on malformed values", () => {
    expect(parseAppLocation("?view=nope", "")).toMatchObject({ view: "portfolio" });
    expect(parseAppLocation("?view=receipt&order=missing", "").receiptOrderId).toBe("G01-SPOT-01");
    expect(parseAppLocation("?view=receipt&order=G01-RED-01", "").receiptOrderId).toBe("G01-RED-01");
    expect(parseAppLocation("?fixture=P01", "").fixture).toBe("G01");
    expect(isAppView("film")).toBe(true);
    expect(isAppView("trace")).toBe(true);
    expect(isAppView("nope")).toBe(false);
    expect(isReceiptOrderId("G01-SPOT-01")).toBe(true);
    expect(isReceiptOrderId("G01-SPOT-02")).toBe(false);
  });

  it("keeps the old replay hash while mapping the legacy view alias", () => {
    expect(parseAppLocation("?view=replay", "#replay/redemption/3")).toMatchObject({ view: "portfolio", mode: "redemption", replayIndex: 3 });
    expect(buildAppUrl({ view: "portfolio", fixture: "G01", mode: "g01", replayIndex: 0, receiptOrderId: null })).toBe("?view=portfolio#replay/g01/0");
    expect(buildAppUrl({ view: "film", fixture: "G01", mode: "g01", replayIndex: null, receiptOrderId: null })).toBe("?view=film");
    expect(buildAppUrl({ view: "policy", fixture: "P01", mode: "g01", replayIndex: null, receiptOrderId: null })).toBe("?view=policy&fixture=P01");
    expect(buildAppUrl({ view: "receipt", fixture: "G01", mode: "g01", replayIndex: null, receiptOrderId: "G01-SPOT-01" })).toBe("?view=receipt&order=G01-SPOT-01");
  });

  it("changes only the view when navigating", () => {
    expect(withView("?view=film", "policy")).toBe("?view=policy&fixture=P01");
    expect(withView("?view=policy&fixture=P01", "portfolio")).toBe("?view=portfolio");
    expect(withView("?view=receipt&order=G01-SPOT-01", "film")).toBe("?view=film");
    expect(portfolioIndex(6, 99)).toBe(5);
    expect(portfolioIndex(6, -1)).toBe(0);
  });

  it("uses the default receipt order when the view has no order", () => {
    expect(parseAppLocation("?view=receipt", "").receiptOrderId).toBe("G01-SPOT-01");
    expect(buildAppUrl({ view: "receipt", fixture: "G01", mode: "g01", replayIndex: null, receiptOrderId: "G01-FUND-01" })).toContain("order=G01-FUND-01");
  });
});
