/**
 * Direct example-receipt view (PUB-02).
 *
 * Shows the business outcome and a real verification result: the receipt computed by the
 * deterministic replay is compared with the committed `evidence/g01/golden-run.json` pack,
 * and the pack digest, order id, matched fields and observed values are displayed. The JSON
 * export is a secondary action.
 */
import { formatDisplayAmount, parseBaseUnits, type Receipt } from "@eurorollup/dealing";
import goldenRun from "../../../evidence/g01/golden-run.json";
import { g01Replay } from "./data/replay.js";
import { RECEIPT_ORDER_IDS, withView, type ReceiptOrderId } from "./navigation.js";

const EVIDENCE_PACK_URL = "https://github.com/SergeyGer/eurorollup-settlement-lab/blob/main/evidence/g01/golden-run.json";

interface EvidenceReceipt {
  readonly orderId: string;
  readonly businessState: string;
  readonly assetId: string;
  readonly unitsBase: string;
  readonly cashDeployedBase: string;
  readonly priceEurPerUnit?: string;
  readonly navEurPerUnit?: string;
  readonly investorChargeBase: string;
  readonly cashPaidBase?: string;
}
interface GoldenRun {
  readonly businessDigest: string;
  readonly cases: ReadonlyArray<{ readonly receipts: readonly EvidenceReceipt[] }>;
}
const pack = goldenRun as unknown as GoldenRun;

function groupThousands(value: string): string {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const dotIndex = unsigned.indexOf(".");
  const whole = dotIndex === -1 ? unsigned : unsigned.slice(0, dotIndex);
  const fraction = dotIndex === -1 ? undefined : unsigned.slice(dotIndex + 1);
  let grouped = "";
  for (let index = 0; index < whole.length; index += 1) {
    grouped += whole[index];
    const remaining = whole.length - index - 1;
    if (remaining > 0 && remaining % 3 === 0) grouped += ",";
  }
  return `${negative ? "-" : ""}${grouped}${fraction === undefined ? "" : `.${fraction}`}`;
}
function eur(baseUnits: string): string {
  return `€${groupThousands(formatDisplayAmount(parseBaseUnits(baseUnits), 6, 2))}`;
}
function units(baseUnits: string, decimals: number): string {
  return groupThousands(formatDisplayAmount(parseBaseUnits(baseUnits), decimals, decimals === 18 ? 6 : 6));
}
function outcomeLabel(state: string): string {
  switch (state) {
    case "FILLED":
      return "Spot order filled";
    case "ALLOCATED":
      return "Fund units allocated";
    case "REDEEMED":
      return "Fund units redeemed";
    default:
      return state;
  }
}

function receiptRows(receipt: Receipt): Array<[string, string]> {
  switch (receipt.businessState) {
    case "FILLED":
      return [
        ["Units received", `${units(receipt.unitsBase, 18)} tWETH`],
        ["Cash deployed", eur(receipt.cashDeployedBase)],
        ["Price", `€${receipt.priceEurPerUnit} per tWETH`],
        ["Investor charge", eur(receipt.investorChargeBase)],
      ];
    case "ALLOCATED":
      return [
        ["Units issued", `${units(receipt.unitsBase, 6)} eFUND`],
        ["Cash deployed", eur(receipt.cashDeployedBase)],
        ["Authorized NAV", `€${receipt.navEurPerUnit} per unit`],
        ["Investor charge", eur(receipt.investorChargeBase)],
      ];
    case "REDEEMED":
      return [
        ["Units redeemed", `${units(receipt.unitsBase, 6)} eFUND`],
        ["Cash paid", eur(receipt.cashPaidBase)],
        ["Authorized NAV", `€${receipt.navEurPerUnit} per unit`],
        ["Investor charge", eur(receipt.investorChargeBase)],
      ];
  }
}

function compareReceipt(receipt: Receipt, evidence: EvidenceReceipt): { matched: boolean; fields: Array<{ field: string; replay: string; evidence: string; match: boolean }> } {
  const receiptCash = "cashDeployedBase" in receipt ? receipt.cashDeployedBase : receipt.cashPaidBase;
  const evidenceCash = evidence.cashDeployedBase ?? evidence.cashPaidBase ?? "0";
  const fields: Array<{ field: string; replay: string; evidence: string; match: boolean }> = [
    { field: "businessState", replay: receipt.businessState, evidence: evidence.businessState, match: receipt.businessState === evidence.businessState },
    { field: "unitsBase", replay: receipt.unitsBase, evidence: evidence.unitsBase, match: receipt.unitsBase === evidence.unitsBase },
    { field: "cashDeployedBase", replay: receiptCash, evidence: evidenceCash, match: receiptCash === evidenceCash },
    { field: "investorChargeBase", replay: receipt.investorChargeBase, evidence: evidence.investorChargeBase, match: receipt.investorChargeBase === evidence.investorChargeBase },
  ];
  return { matched: fields.every((entry) => entry.match), fields };
}

function downloadJson(fileName: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function ReceiptView({ orderId }: { orderId: ReceiptOrderId }): JSX.Element {
  const step = g01Replay.find((candidate) => candidate.receipt?.orderId === orderId);
  const receipt = step?.receipt;
  const evidence = pack.cases[0]?.receipts.find((candidate) => candidate.orderId === orderId);
  if (receipt === undefined || evidence === undefined) {
    return (
      <section className="panel receipt-view">
        <div className="panel-head"><h2>Example receipt</h2></div>
        <p>Receipt {orderId} is not available in the committed replay.</p>
      </section>
    );
  }
  const comparison = compareReceipt(receipt, evidence);
  return (
    <section className="receipt-view" data-testid="receipt-view">
      <div className="panel">
        <div className="panel-head">
          <h2>Example receipt</h2>
          <span className="badge badge-source">Fixture replay</span>
        </div>
        <p className="receipt-order">
          Order <strong data-testid="receipt-order-id">{receipt.orderId}</strong> · canonical business receipt
        </p>
        <div className="receipt-change">
          <span className="receipt-change-label">Business outcome</span>
          <strong data-testid="receipt-outcome">{outcomeLabel(receipt.businessState)}</strong>
          <span className="receipt-change-reason">{receipt.businessState}</span>
        </div>
        <dl className="receipt-grid">
          {receiptRows(receipt).map(([key, value]) => (
            <div key={key} className="receipt-row"><dt>{key}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      </div>
      <div className="panel verification" data-testid="receipt-verification">
        <div className="panel-head">
          <h2>Verification status</h2>
          <span className={`badge ${comparison.matched ? "badge-ok" : "badge-error"}`} data-testid="receipt-verification-status">
            {comparison.matched ? "VERIFIED" : "MISMATCH"}
          </span>
        </div>
        <p>
          Mode: deterministic fixture replay compared field-by-field with the committed evidence pack.{" "}
          <a href={EVIDENCE_PACK_URL} target="_blank" rel="noreferrer">evidence/g01/golden-run.json ↗</a>
        </p>
        <dl className="receipt-grid">
          <div className="receipt-row"><dt>Pack business digest</dt><dd className="mono">{pack.businessDigest}</dd></div>
          <div className="receipt-row"><dt>Compared fields</dt><dd>{comparison.fields.map((field) => field.field).join(", ")}</dd></div>
          <div className="receipt-row"><dt>Local JSON export</dt><dd><button type="button" className="jump-button" onClick={() => downloadJson(`${receipt.orderId}.receipt.json`, { receipt, evidence, verification: comparison })}>Download JSON</button></dd></div>
        </dl>
        <table className="holdings">
          <thead><tr><th>Field</th><th>Replay</th><th>Committed evidence</th><th>Match</th></tr></thead>
          <tbody>
            {comparison.fields.map((field) => (
              <tr key={field.field}>
                <td>{field.field}</td>
                <td className="mono">{field.replay}</td>
                <td className="mono">{field.evidence}</td>
                <td>{field.match ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="panel receipt-view-actions">
        <p className="notes-small">
          Sponsored execution: follow one G01 purchase from its SDK order to the L1 blob in the{" "}
          <a href={withView(window.location.search, "trace")}>sponsored order trace</a>.
        </p>
        <a className="jump-link" href="?view=portfolio&fixture=G01#replay/g01/0">← Back to the seeded G01 portfolio</a>
        <span className="receipt-next">Other example receipts: {RECEIPT_ORDER_IDS.filter((candidate) => candidate !== orderId).map((candidate) => (
          <a key={candidate} className="receipt-evidence-link" href={`?view=receipt&order=${candidate}`}>{candidate}</a>
        ))}</span>
      </div>
    </section>
  );
}
