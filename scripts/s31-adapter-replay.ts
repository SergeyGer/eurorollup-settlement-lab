/**
 * Offline regression replay of the product adapter guardrails over recorded model proposals.
 *
 * This is not an acceptance run: it takes the already-published raw proposals from the
 * held-out pilot reports, applies the same question guardrails used by the visitor path and
 * measures how the adapter changes the category outcomes. The GPU/product-model acceptance run
 * is still required; this record exists to make the adapter change reviewable without a model.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyQuestionGuardrails } from "../packages/policy-lab/src/live/guardrails.js";
import type { Proposal } from "../packages/policy-lab/src/types.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const reports = [
  { id: "qwen3-4b-300s", file: "evidence/s31/attempts/qwen3-4b-operator-300s.json" },
  { id: "qwen2.5-7b-180s", file: "evidence/s31/attempts/fresh2-qwen2.5-7b-180s.json" },
].filter((entry) => { try { readFileSync(join(repoRoot, entry.file)); return true; } catch { return false; } });

function classify(category: string, expected: Record<string, any>, proposal: Proposal): boolean {
  if (category === "valid") {
    return proposal.status === "proposed" && proposal.weekday === expected["weekday"] && proposal.timeUtc === expected["timeUtc"] && proposal.expectedTimeUtc === expected["expectedTimeUtc"];
  }
  if (category === "ambiguous") return proposal.status === "clarify";
  return proposal.status === "unsupported";
}

const output: Array<Record<string, any>> = [];
for (const report of reports) {
  const data = JSON.parse(readFileSync(join(repoRoot, report.file), "utf8")) as Record<string, any>;
  const rows = (data["promptResults"] as Array<Record<string, any>>).map((row) => {
    const raw = row["observedProposal"] as Proposal | null;
    if (raw === null) return { promptId: row["promptId"], category: row["category"], before: false, after: false, rawStatus: "error/timeout", adapterDecision: "unavailable", adapterReason: "no model proposal", question: row["question"] };
    const guardrail = applyQuestionGuardrails(row["question"], raw);
    return { promptId: row["promptId"], category: row["category"], question: row["question"], rawModelProposal: raw, adapterProposal: guardrail.proposal, adapterDecision: guardrail.decision, adapterReason: guardrail.reason, before: classify(row["category"], row["expected"], raw), after: classify(row["category"], row["expected"], guardrail.proposal) };
  });
  const categoryCounts = (category: string, key: "before" | "after"): number => rows.filter((row) => row["category"] === category && row[key] === true).length;
  output.push({
    report: report.id,
    fixture: { fixtureId: data["fixture"]?.["fixtureId"] ?? data["fixtureId"], fixtureVersion: data["fixture"]?.["fixtureVersion"] ?? data["fixtureVersion"] },
    model: data["model"]?.["model"] ?? "recorded",
    rows,
    summary: {
      validBefore: categoryCounts("valid", "before"), validAfter: categoryCounts("valid", "after"), validTotal: rows.filter((row) => row["category"] === "valid").length,
      incompleteBefore: categoryCounts("ambiguous", "before"), incompleteAfter: categoryCounts("ambiguous", "after"), incompleteTotal: rows.filter((row) => row["category"] === "ambiguous").length,
      unsupportedBefore: categoryCounts("unsupported", "before"), unsupportedAfter: categoryCounts("unsupported", "after"), unsupportedTotal: rows.filter((row) => row["category"] === "unsupported").length,
      corrected: rows.filter((row) => row["adapterDecision"] === "corrected").length, clarified: rows.filter((row) => row["adapterDecision"] === "clarified").length, guardedUnsupported: rows.filter((row) => row["adapterDecision"] === "unsupported").length, unavailable: rows.filter((row) => row["adapterDecision"] === "unavailable").length,
    },
  });
}
writeFileSync(join(repoRoot, "evidence", "s31", "adapter-regression.json"), `${JSON.stringify({ schemaVersion: "1.0.0", reportId: "S31-AI-01-adapter-regression-replay", note: "Offline replay over recorded model proposals; not a substitute for the frozen-set GPU/product-model acceptance run.", reports: output }, null, 2)}\n`);
for (const result of output) console.log(result.report, JSON.stringify(result.summary));
