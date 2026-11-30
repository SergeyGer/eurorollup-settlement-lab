/**
 * Direct-link navigation for the public replay (PUB-02).
 *
 * Every first-click destination is addressable: the film player, the seeded G01 portfolio,
 * the P01 cutoff experiment and an example receipt are one URL away. Reload restores the
 * same view and fixture; browser Back/Forward move between views using the History API.
 */
import { buildReplayHash, clampReplayIndex, parseReplayHash, type ReplayMode } from "./replay-state.js";

export type AppView = "portfolio" | "live" | "policy" | "eligibility" | "economics" | "film" | "receipt" | "trace";
export type PublicFixture = "G01" | "P01";

export interface AppLocation {
  readonly view: AppView;
  readonly fixture: PublicFixture;
  readonly mode: ReplayMode;
  readonly replayIndex: number | null;
  readonly receiptOrderId: string | null;
}

export const RECEIPT_ORDER_IDS = ["G01-SPOT-01", "G01-FUND-01", "G01-RED-01"] as const;
export type ReceiptOrderId = (typeof RECEIPT_ORDER_IDS)[number];

const VIEW_ALIASES: Record<string, AppView> = {
  replay: "portfolio",
  portfolio: "portfolio",
  live: "live",
  policy: "policy",
  eligibility: "eligibility",
  economics: "economics",
  film: "film",
  receipt: "receipt",
  trace: "trace",
};

export function isPublicFixture(value: string | null): value is PublicFixture {
  return value === "G01" || value === "P01";
}
export function isReceiptOrderId(value: string | null): value is ReceiptOrderId {
  return value !== null && (RECEIPT_ORDER_IDS as readonly string[]).includes(value);
}
export function isAppView(value: string | null): value is AppView {
  return value !== null && Object.values(VIEW_ALIASES).includes(value as AppView);
}

/** Parse the addressable location from the query string and the legacy replay hash. */
export function parseAppLocation(search: string, hash: string): AppLocation {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const viewRaw = params.get("view");
  const view = viewRaw !== null && VIEW_ALIASES[viewRaw] !== undefined ? VIEW_ALIASES[viewRaw]! : "portfolio";
  // The portfolio view is the G01 replay; the Policy Lab view is the P01 experiment.
  const fixtureParam = params.get("fixture");
  const fixture: PublicFixture = view === "policy" ? "P01" : isPublicFixture(fixtureParam) && fixtureParam === "G01" ? "G01" : "G01";
  const replay = parseReplayHash(hash);
  const mode: ReplayMode = replay?.mode ?? "g01";
  const index = replay === null ? null : replay.index;
  const orderRaw = params.get("order");
  const receiptOrderId = view === "receipt" ? (isReceiptOrderId(orderRaw) ? orderRaw : "G01-SPOT-01") : null;
  return { view, fixture, mode, replayIndex: index, receiptOrderId };
}

/** Build the canonical URL for a location (path stays the project base). */
export function buildAppUrl(location: AppLocation): string {
  const params = new URLSearchParams();
  params.set("view", location.view);
  if (location.fixture !== "G01" || location.view === "policy") params.set("fixture", location.fixture);
  if (location.view === "receipt") params.set("order", location.receiptOrderId ?? "G01-SPOT-01");
  const search = `?${params.toString()}`;
  if (location.view === "portfolio") {
    return `${search}${buildReplayHash(location.mode, location.replayIndex ?? 0)}`;
  }
  return search;
}

/** Replace only the view in an existing query string, preserving fixture/order parameters. */
export function withView(search: string, view: AppView): string {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  params.set("view", view);
  if (view === "policy" && params.get("fixture") === null) params.set("fixture", "P01");
  if (view !== "policy") params.delete("fixture");
  if (view !== "receipt") params.delete("order");
  return `?${params.toString()}`;
}

export function portfolioIndex(stepCount: number, index: number): number {
  return clampReplayIndex(index, stepCount);
}

export { buildReplayHash };
