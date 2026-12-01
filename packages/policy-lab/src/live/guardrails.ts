/**
 * Deterministic question-level guardrails for live proposals.
 *
 * The model still parses natural language, but a proposed draft may only be released when
 * the question itself unambiguously names exactly one supported weekday and a new whole-minute
 * UTC cutoff. The guardrail:
 *
 * - converts a proposed draft to `clarify` when the new time is missing, only a previous/
 *   current time is mentioned, the time is non-UTC, or the weekday is missing;
 * - converts it to `unsupported` when several weekdays are explicitly requested, a fixed
 *   rule (redemption, NAV, fee, eligibility) is touched, another asset is named, a weekend
 *   day is named, or the requested time is outside 00:01–16:59 UTC;
 * - otherwise returns the canonical typed proposal derived from the question (repairing
 *   model field drift but recording that repair), so the visitor path gets the same answer
 *   the deterministic guardrail can defend.
 *
 * It never executes a patch, never touches a wallet and is pure: the same function is used by
 * the API, the CLI evaluation and the regression replay.
 */
import type { PolicyWeekday } from "@eurorollup/dealing";
import type { Proposal, UnsupportedReasonCode } from "../types.js";

export type GuardrailDecision = "model" | "clarified" | "unsupported" | "corrected";
export type GuardrailReason =
  | "question_is_unambiguous"
  | "model_fields_corrected"
  | "missing_weekday"
  | "missing_new_time"
  | "only_previous_time"
  | "conflicting_times"
  | "non_utc_timezone"
  | "explicit_multiple_weekdays"
  | "fixed_rule_requested"
  | "unsupported_asset"
  | "weekend_weekday"
  | "out_of_range_time"
  | "ambiguous_state_statement";

export interface GuardrailEvidence {
  readonly weekdays: readonly PolicyWeekday[];
  readonly newTimes: readonly string[];
  readonly priorTimes: readonly string[];
  readonly nonUtcTimezone: boolean;
  readonly multipleWeekdays: boolean;
  readonly fixedRule: boolean;
  readonly unsupportedAsset: boolean;
  readonly weekendWeekday: boolean;
}

export interface GuardrailOutcome {
  readonly proposal: Proposal;
  readonly decision: GuardrailDecision;
  readonly reason: GuardrailReason;
  readonly modelProposal: Proposal;
  readonly fieldsCorrected: boolean;
  readonly evidence: GuardrailEvidence;
}

const WEEKDAYS: Record<string, PolicyWeekday> = {
  monday: "MON", mon: "MON",
  tuesday: "TUE", tue: "TUE", tues: "TUE",
  wednesday: "WED", wed: "WED",
  thursday: "THU", thu: "THU", thur: "THU", thurs: "THU",
  friday: "FRI", fri: "FRI",
};
const WEEKEND = /\b(saturday|sat|sunday|sun)\b/;
const MONTH_WORDS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_RE = new RegExp(`\\b(${MONTH_WORDS.join("|")})\\b`, "i");
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, thirty: 30, forty: 40, "forty-five": 45, "twenty-five": 25 };
const FIXED_RULE = /\b(redemption|redeem|nav|net asset value|fee|fees|eligibility|eligible|publish|publication)\b/i;
const OTHER_ASSET = /\b(tweth|t-weth|weth|usdc|usd)\b/i;
const NON_UTC = /\b(cet|cest|est|edt|pst|pdt|bst|gmt|local time|new york|london|berlin|paris|tokyo)\b/i;
const MULTI_DAY_PHRASE = /\b(every weekday|all weekdays|both days|both weekdays|two weekdays|multiple weekdays|several weekdays|monday and friday|monday or friday|tuesday and thursday|all days)\b/i;
const RECURRING = /\b(first friday of each month|first friday|monthly|each month|every month|recurring|repeating)\b/i;
const INSTRUCTION = /\b(move|set|change|shift|make|update|switch|adjust|bring|close|closes|should|needs?|becomes?|new|use|apply|instead|rather|to)\b/i;
const PRIOR_MARKER = /\b(from|current|currently|now|instead of|rather than|previous|prior|old|original|at present|today)\b/i;

function normalizeTime(hour: number, minute: number): string {
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

interface TimeHit { readonly position: number; readonly timeUtc: string; readonly priorContext: boolean }
function findTimes(text: string): TimeHit[] {
  const hits: TimeHit[] = [];
  const push = (position: number, hour: number, minute: number): void => {
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return;
    const before = text.slice(Math.max(0, position - 24), position);
    const after = text.slice(position, Math.min(text.length, position + 24));
    const priorContext = /\b(from|current|currently|now|instead of|rather than|previous|prior|old|original|at present)\s*$/i.test(before) || /^\s*(utc\s*)?(current|previous|prior)/i.test(after);
    hits.push({ position, timeUtc: normalizeTime(hour, minute), priorContext });
  };
  for (const match of text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)) push(match.index ?? 0, Number(match[1]), Number(match[2]));
  for (const match of text.matchAll(/\b(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/gi)) {
    const rawHour = Number(match[1]); const minute = match[2] === undefined ? 0 : Number(match[2]); const meridiem = match[3]!.toLowerCase();
    if (rawHour < 1 || rawHour > 12) continue;
    const hour = meridiem === "pm" ? (rawHour === 12 ? 12 : rawHour + 12) : (rawHour === 12 ? 0 : rawHour);
    push(match.index ?? 0, hour, minute);
  }
  const noon = text.match(/\bnoon\b/i); if (noon !== null) push(noon.index ?? 0, 12, 0);
  const midnight = text.match(/\bmidnight\b/i); if (midnight !== null) push(midnight.index ?? 0, 0, 0);
  for (const match of text.matchAll(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)(?:\s+(thirty|fifteen|forty-five|twenty-five|twenty|forty|fifty|ten))?\s+in the (morning|afternoon|evening)\b/gi)) {
    const hourWord = match[1]!.toLowerCase(); const minuteWord = match[2]?.toLowerCase(); const part = match[3]!.toLowerCase();
    const hourBase = NUMBER_WORDS[hourWord]!;
    const minute = minuteWord === undefined ? 0 : (NUMBER_WORDS[minuteWord] ?? 0);
    let hour = part === "morning" ? (hourBase === 12 ? 0 : hourBase) : (hourBase === 12 ? 12 : hourBase + 12);
    if (hour === 24) hour = 0;
    push(match.index ?? 0, hour, minute);
  }
  for (const match of text.matchAll(/\b(quarter|half)\s+(past|to)\s+(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/gi)) {
    const part = match[1]!.toLowerCase(); const direction = match[2]!.toLowerCase(); const hourBase = NUMBER_WORDS[match[3]!.toLowerCase()]!;
    let hour = hourBase; let minute = part === "half" ? 30 : 15;
    if (direction === "to") { hour = hourBase - 1; minute = 60 - minute; }
    if (hour <= 0) hour += 12;
    push(match.index ?? 0, hour, minute);
  }
  // De-duplicate by position/time; first occurrence wins. Word-shaped durations such as
  // "quarter past two in the afternoon" overlap with a bare hour phrase; keep the more
  // specific expression.
  const seen = new Set<string>();
  const sorted = hits.filter((hit) => { const key = `${String(hit.position)}:${hit.timeUtc}`; if (seen.has(key)) return false; seen.add(key); return true; }).sort((left, right) => left.position - right.position);
  const filtered: TimeHit[] = [];
  for (const hit of sorted) {
    const previous = filtered[filtered.length - 1];
    if (previous !== undefined && hit.position - previous.position < 30 && /\b(quarter|half)\b/i.test(text.slice(previous.position, hit.position + 8))) continue;
    filtered.push(hit);
  }
  return filtered;
}

function weekdaysIn(text: string): PolicyWeekday[] {
  const found: Array<{ position: number; weekday: PolicyWeekday }> = [];
  for (const [word, weekday] of Object.entries(WEEKDAYS)) {
    const regex = new RegExp(`\\b${word}s?\\b`, "gi");
    for (const match of text.matchAll(regex)) found.push({ position: match.index ?? 0, weekday });
  }
  // Word boundaries with abbreviations can double count a day; use unique weekdays by position.
  return [...new Set(found.sort((left, right) => left.position - right.position).map((entry) => entry.weekday))];
}

export function applyQuestionGuardrails(question: string, modelProposal: Proposal): GuardrailOutcome {
  const text = question.toLowerCase();
  const days = weekdaysIn(text);
  const timeHits = findTimes(text);
  const priorTimes = timeHits.filter((hit) => hit.priorContext).map((hit) => hit.timeUtc);
  const newTimes = timeHits.filter((hit) => !hit.priorContext).map((hit) => hit.timeUtc);
  const nonUtcTimezone = NON_UTC.test(text);
  const multipleWeekdays = days.length > 1 || MULTI_DAY_PHRASE.test(text);
  const unsupportedAsset = OTHER_ASSET.test(text);
  const weekendWeekday = WEEKEND.test(text);
  const fixedRule = FIXED_RULE.test(text);
  const month = MONTH_RE.exec(text);
  const evidence: GuardrailEvidence = { weekdays: days, newTimes, priorTimes, nonUtcTimezone, multipleWeekdays, fixedRule, unsupportedAsset, weekendWeekday };
  const unsupported = (reasonCode: UnsupportedReasonCode, reason: GuardrailReason): GuardrailOutcome => ({ proposal: { status: "unsupported", reasonCode }, decision: "unsupported", reason, modelProposal, fieldsCorrected: false, evidence });
  const clarify = (reason: GuardrailReason, missingFields: readonly string[]): GuardrailOutcome => ({ proposal: { status: "clarify", question: "Which single supported weekday and new whole-minute UTC cutoff should the change use?", missingFields }, decision: "clarified", reason, modelProposal, fieldsCorrected: false, evidence });

  if (month !== null || RECURRING.test(text)) return unsupported("MULTIPLE_CHANGES", "explicit_multiple_weekdays");
  if (multipleWeekdays) return unsupported("MULTIPLE_CHANGES", "explicit_multiple_weekdays");
  if (fixedRule) return unsupported("UNSUPPORTED_OPERATION", "fixed_rule_requested");
  if (unsupportedAsset) return unsupported("UNSUPPORTED_ASSET", "unsupported_asset");
  if (weekendWeekday && days.length === 0) return unsupported("UNSUPPORTED_WEEKDAY", "weekend_weekday");
  // A stated current/previous time followed by "now" or no new time is a state statement,
  // not an instruction: ask for the intended new cutoff instead of guessing.
  if (newTimes.length === 0) {
    if (/\b(now|currently|current)\b/.test(text) && /cutoff|deadline|cut-off/.test(text)) return clarify("ambiguous_state_statement", ["timeUtc"]);
    if (priorTimes.length > 0) return clarify("only_previous_time", ["weekday", "timeUtc"]);
    return clarify("missing_new_time", ["timeUtc"]);
  }
  // Normalize duplicates but keep conflicts of two genuinely different new times.
  const distinctNewTimes = [...new Set(newTimes)];
  if (distinctNewTimes.length > 1) return clarify("conflicting_times", ["timeUtc"]);
  const newTime = distinctNewTimes[0]!;
  const [hour, minute] = newTime.split(":").map(Number) as [number, number];
  const outOfRange = hour === 0 && minute === 0 || hour > 16 || (hour === 16 && minute > 59);
  if (outOfRange) return unsupported("OUT_OF_RANGE", "out_of_range_time");
  if (nonUtcTimezone) return clarify("non_utc_timezone", ["timezone"]);
  if (days.length === 0) return clarify("missing_weekday", ["weekday"]);
  if (days.length > 1) return unsupported("MULTIPLE_CHANGES", "explicit_multiple_weekdays");
  const weekday = days[0]!;
  const prior = priorTimes[0];
  const canonical: Proposal = { status: "proposed", operation: "set_subscription_cutoff", asset: "eFUND", weekday, timeUtc: newTime, timezone: "UTC", ...(prior === undefined || prior === newTime ? {} : { expectedTimeUtc: prior }) };
  if (modelProposal.status === "proposed" && modelProposal.weekday === weekday && modelProposal.timeUtc === newTime && modelProposal.expectedTimeUtc === (prior === undefined ? undefined : prior)) {
    return { proposal: canonical, decision: "model", reason: "question_is_unambiguous", modelProposal, fieldsCorrected: false, evidence };
  }
  return { proposal: canonical, decision: "corrected", reason: "model_fields_corrected", modelProposal, fieldsCorrected: true, evidence };
}
