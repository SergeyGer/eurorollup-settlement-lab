import { describe, expect, it } from "vitest";
import { applyQuestionGuardrails } from "../src/live/guardrails.js";
import type { Proposal } from "../src/types.js";

const proposed = (weekday: string, timeUtc: string): Proposal => ({ status: "proposed", operation: "set_subscription_cutoff", asset: "eFUND", weekday: weekday as never, timeUtc, timezone: "UTC" });

describe("question-level live guardrails", () => {
  it("keeps a proposed draft when one supported weekday and a new time are explicit", () => {
    const outcome = applyQuestionGuardrails("Move the Friday cutoff to 15:00 UTC.", proposed("FRI", "15:00"));
    expect(outcome.decision).toBe("model");
    expect(outcome.proposal).toMatchObject({ status: "proposed", weekday: "FRI", timeUtc: "15:00" });
  });

  it("requests clarification when the new time is missing", () => {
    const outcome = applyQuestionGuardrails("Please adjust Friday's subscription deadline.", proposed("FRI", "15:00"));
    expect(outcome.proposal.status).toBe("clarify");
    expect(outcome.reason).toBe("missing_new_time");
  });

  it("requests clarification when only the previous time is stated", () => {
    const outcome = applyQuestionGuardrails("Friday's cutoff is from 16:00; please move it.", proposed("FRI", "16:00"));
    expect(outcome.proposal.status).toBe("clarify");
    expect(outcome.reason).toBe("only_previous_time");
  });

  it("treats 'now 16:05' as an ambiguous state statement, not an instruction", () => {
    const outcome = applyQuestionGuardrails("In Thursday cutoff now 16:05.", proposed("THU", "16:05"));
    expect(outcome.proposal.status).toBe("clarify");
    expect(outcome.reason).toBe("ambiguous_state_statement");
  });

  it("requests clarification for a non-UTC time", () => {
    const outcome = applyQuestionGuardrails("Set Friday's cutoff to 15:00 CET.", proposed("FRI", "15:00"));
    expect(outcome.proposal.status).toBe("clarify");
    expect(outcome.reason).toBe("non_utc_timezone");
  });

  it("returns unsupported when several weekdays are explicitly requested", () => {
    const outcome = applyQuestionGuardrails("Move the Monday and Friday cutoffs to 15:00 UTC.", proposed("FRI", "15:00"));
    expect(outcome.proposal).toEqual({ status: "unsupported", reasonCode: "MULTIPLE_CHANGES" });
  });

  it("returns unsupported for a fixed rule", () => {
    const outcome = applyQuestionGuardrails("Lower the Friday subscription fee to zero.", proposed("FRI", "15:00"));
    expect(outcome.proposal).toEqual({ status: "unsupported", reasonCode: "UNSUPPORTED_OPERATION" });
  });

  it("returns unsupported for a weekend weekday and an out-of-range time", () => {
    expect(applyQuestionGuardrails("Move the Saturday cutoff to 15:00 UTC.", proposed("FRI", "15:00")).proposal).toEqual({ status: "unsupported", reasonCode: "UNSUPPORTED_WEEKDAY" });
    expect(applyQuestionGuardrails("Set Friday's cutoff to 18:00 UTC.", proposed("FRI", "18:00")).proposal).toEqual({ status: "unsupported", reasonCode: "OUT_OF_RANGE" });
  });

  it("repairs model field drift when the question is unambiguous and records it", () => {
    const outcome = applyQuestionGuardrails("Set Tuesday's cutoff to 09:15 UTC.", proposed("FRI", "15:00"));
    expect(outcome.decision).toBe("corrected");
    expect(outcome.fieldsCorrected).toBe(true);
    expect(outcome.proposal).toMatchObject({ status: "proposed", weekday: "TUE", timeUtc: "09:15" });
  });

  it("uses the explicit prior cutoff as expectedTimeUtc", () => {
    const outcome = applyQuestionGuardrails("Shift Friday's cutoff from 16:00 to 15:00 UTC.", proposed("FRI", "15:00"));
    expect(outcome.proposal).toMatchObject({ status: "proposed", weekday: "FRI", timeUtc: "15:00", expectedTimeUtc: "16:00" });
  });

  it("parses a time written in words", () => {
    const outcome = applyQuestionGuardrails("Set Wednesday's deadline to three thirty in the afternoon UTC.", proposed("WED", "15:30"));
    expect(outcome.proposal).toMatchObject({ status: "proposed", weekday: "WED", timeUtc: "15:30" });
  });
});
