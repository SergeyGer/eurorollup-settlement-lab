/**
 * TRACE-01 read-only order trace view.
 *
 * The committed trace pack is bundled into the static replay: one sponsored G01 purchase
 * followed from the SDK order through the EntryPoint user operation and the business
 * settlement event to the canonical L2 block, the batcher blob transaction, its beacon
 * sidecar and L1 finality, with the independent deriving-verifier and balance checks.
 * This is a recording; no wallet, RPC or model is needed.
 */
import tracePackJson from "../../../evidence/s28/trace-pack.json";

interface TracePack {
  runId: string;
  generatedAt: string;
  order: Record<string, any>;
  execution: Record<string, any>;
  l2Block: Record<string, any>;
  rollup: Record<string, any>;
  verification: Record<string, any>;
  manifest: Record<string, any>;
  limitations: string[];
  notes: string[];
}
const trace = tracePackJson as unknown as TracePack;
const EVIDENCE_URL = "https://github.com/SergeyGer/eurorollup-settlement-lab/blob/main/evidence/s28/trace-pack.json";

function downloadJson(fileName: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  URL.revokeObjectURL(url);
}
function short(value: unknown, length = 16): string {
  const text = String(value ?? "");
  return text.length <= length ? text : `${text.slice(0, length)}…`;
}

export function TraceView(): JSX.Element {
  const blob = trace.rollup["selectedBlob"] as Record<string, any>;
  const beacon = trace.rollup["beacon"] as Record<string, any>;
  const finality = trace.rollup["l1Finalized"] as Record<string, any>;
  const deriving = trace.verification["derivingVerifier"] as Record<string, any>;
  const balances = trace.verification["balancesAtBlockHash"] as Record<string, any>;
  return (
    <section className="trace-view" data-testid="trace-view">
      <div className="panel">
        <div className="panel-head">
          <h2>Sponsored order trace</h2>
          <span className="badge badge-source">Read-only recording</span>
        </div>
        <p className="ticket-note">
          One sponsored G01 spot purchase, followed from the partner SDK order through the
          EntryPoint operation and the business settlement event to the canonical L2 block,
          the batcher blob, its beacon sidecar and L1 finality. The trace was captured on the
          consensus-backed development lane and verified independently; this page replays the
          committed recording without a wallet, RPC or model.
        </p>
        <div className="lab-meta">
          <span className="badge">Blob DA</span>
          <span className="badge">L1 finality</span>
          <span className={`badge ${deriving["passed"] === true ? "badge-ok" : "badge-error"}`}>
            Deriving verifier {deriving["passed"] === true ? "MATCH" : "MISMATCH"}
          </span>
          <span className={`badge ${balances["allMatch"] === true ? "badge-ok" : "badge-error"}`}>
            Balances {balances["allMatch"] === true ? "MATCH" : "MISMATCH"}
          </span>
        </div>
        <p className="notes-small">
          Trace id <span className="mono">{trace.runId}</span> · manifest digest{" "}
          <span className="mono">{trace.manifest["packDigest"]}</span> ·{" "}
          <a href={EVIDENCE_URL} target="_blank" rel="noreferrer">committed pack ↗</a>
        </p>
        <div className="lab-actions">
          <button type="button" data-testid="trace-download" onClick={() => downloadJson("trace-pack.json", tracePackJson)}>
            Download trace JSON
          </button>
        </div>
      </div>
      <div className="panel">
        <div className="panel-head"><h2>Joined identifiers</h2><span className="fixture-tag">one order · one blob</span></div>
        <dl className="receipt-grid">
          <div className="receipt-row"><dt>SDK order / run</dt><dd className="mono" data-testid="trace-run-id">{trace.runId}</dd></div>
          <div className="receipt-row"><dt>Onchain order id</dt><dd className="mono">{trace.order["onchainOrderIdMapping"]?.["onchainOrderId"]}</dd></div>
          <div className="receipt-row"><dt>EntryPoint userOp</dt><dd className="mono">{trace.execution["operationHash"]}</dd></div>
          <div className="receipt-row"><dt>Outer transaction</dt><dd className="mono">{trace.execution["outerTxHash"]}</dd></div>
          <div className="receipt-row"><dt>Business event</dt><dd className="mono">OrderSettled · log {String(trace.execution["businessEvent"]?.["blockGlobalLogIndex"])} · {short(trace.execution["businessEvent"]?.["orderId"])}</dd></div>
          <div className="receipt-row"><dt>Canonical L2 block</dt><dd className="mono">{String(trace.l2Block["number"])} · {trace.l2Block["hash"]}</dd></div>
          <div className="receipt-row"><dt>Blob transaction</dt><dd className="mono">{String(blob["txHash"])} · L1 block {String(blob["blockNumber"])}</dd></div>
          <div className="receipt-row"><dt>Versioned hash</dt><dd className="mono">{String((blob["versionedHashes"] as string[])?.[0])}</dd></div>
          <div className="receipt-row"><dt>Beacon slot / root</dt><dd className="mono">slot {String(beacon["slot"])} · {short(beacon["blockRoot"], 24)}</dd></div>
          <div className="receipt-row"><dt>KZG commitment</dt><dd className="mono">{short(beacon["commitment"], 32)}</dd></div>
          <div className="receipt-row"><dt>L1 finalized block</dt><dd className="mono">{String(finality["number"])} · covers blob: {String(trace.rollup["l1FinalityCoversBlob"])}</dd></div>
        </dl>
      </div>
      <div className="panel">
        <div className="panel-head"><h2>Verification</h2><span className="fixture-tag">independent deriving node + exact-hash balances</span></div>
        <dl className="receipt-grid">
          <div className="receipt-row"><dt>Deriving verifier block hash</dt><dd className="mono">{String(deriving["verifierBlockHash"])}</dd></div>
          <div className="receipt-row"><dt>Sequencer block hash</dt><dd className="mono">{String(deriving["sequencerBlockHash"])}</dd></div>
          <div className="receipt-row"><dt>Balance read</dt><dd>{String(balances["readMethod"])}</dd></div>
          <div className="receipt-row"><dt>Balance checks</dt><dd data-testid="trace-balance-checks">{(balances["checks"] as Array<Record<string, any>>).length} checked · all match {String(balances["allMatch"])}</dd></div>
        </dl>
        <p className="notes-small">
          Batch membership is verified by the reproducible derivation procedure recorded in the
          pack: the independent node derives the exact L2 block hash from L1 data and the
          selected blob is the only blob batch to the inbox between submission and the safe-head
          L1 origin. See the pack limitations for what was not decoded directly.
        </p>
      </div>
    </section>
  );
}
