import { describe, expect, it } from "vitest";
import { ScriptedModelPort } from "@eurorollup/policy-lab";
import { createHarness, bodyAs } from "../src/evidence/harness.js";

const PROPOSED_FRI_1500 = JSON.stringify({ status: "proposed", operation: "set_subscription_cutoff", asset: "eFUND", weekday: "FRI", timeUtc: "15:00", timezone: "UTC" });

function port(text: string): ScriptedModelPort {
  return new ScriptedModelPort({
    responses: [{ kind: "text", text }],
    metadata: { provider: "scripted", model: "scripted-guardrail", digest: "scripted", promptVersion: "p01-live-v10", temperature: 0, seed: 0, timeoutMs: 15_000 },
  });
}

async function liveDraft(question: string, modelText = PROPOSED_FRI_1500): Promise<Record<string, any>> {
  const harness = await createHarness({ modelPort: port(modelText) });
  try {
    const response = await harness.inject("POST", "/v1/scenarios/drafts", {
      payload: { fixtureId: "P01", mode: "live", question },
      headers: { "x-session-id": "session-guardrail" },
    });
    return { status: response.status, body: bodyAs<Record<string, any>>(response) };
  } finally {
    await harness.close();
  }
}

describe("live Policy Lab visitor path uses the question guardrails", () => {
  it("returns clarify when the question does not contain a new time", async () => {
    const result = await liveDraft("Please adjust Friday's subscription deadline.");
    expect(result.status).toBe(201);
    expect(result.body.status).toBe("clarify");
    expect(result.body.origin).toBe("live");
    expect(result.body.diff).toBeNull();
  });

  it("returns clarify when the question only states the current time", async () => {
    const result = await liveDraft("In Thursday cutoff now 16:05.");
    expect(result.status).toBe(201);
    expect(result.body.status).toBe("clarify");
  });

  it("returns unsupported when several weekdays are explicitly requested", async () => {
    const result = await liveDraft("Move the Monday and Friday cutoffs to 15:00 UTC.");
    expect(result.status).toBe(201);
    expect(result.body.status).toBe("unsupported");
    expect(result.body.status).toBe("unsupported");
    expect(result.body.unsupportedReasonCode).toBe("MULTIPLE_CHANGES");
  });

  it("repairs a model field drift for an unambiguous visitor question", async () => {
    const result = await liveDraft("Set Tuesday's cutoff to 09:15 UTC.", JSON.stringify({ status: "proposed", operation: "set_subscription_cutoff", asset: "eFUND", weekday: "FRI", timeUtc: "15:00", timezone: "UTC" }));
    expect(result.status).toBe(201);
    expect(result.body.status).toBe("proposed");
    expect(result.body.diff).toMatchObject({ weekday: "TUE", newTimeUtc: "09:15" });
  });
});
