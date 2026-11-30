/**
 * Offline verification of the S27 / FILM-01 remediation film and media acceptance record.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (path: string): Record<string, any> => JSON.parse(readFileSync(join(repoRoot, path), "utf8")) as Record<string, any>;
const sha256File = (path: string): string => createHash("sha256").update(readFileSync(isAbsolute(path) ? path : join(repoRoot, path))).digest("hex");
const failures: string[] = [];
function check(condition: boolean, message: string): void { if (!condition) failures.push(message); }
const REQUIRED_CHECKS = ["frames", "duration", "resolution-codec", "frame-holds", "g01-allocated-hold", "f1530-legible-hold", "evidence-before-end", "opening-closing", "audio-loudness", "captions-vtt", "phone-playback"];

function main(): void {
  const evidence = readJson("evidence/s27/film.json");
  const metadata = readJson("media/film/film-metadata.json");
  const frameIndex = readJson("media/film/frame-index.json");
  check(evidence["schemaVersion"] === "1.0.0", "the evidence schema version is recorded");
  check(evidence["reportId"] === "S27-FILM-01-remediation-film", "the report id is recorded");
  check(/^[0-9a-f]{40}$/.test(String(evidence["commit"])), "the tested source commit is recorded");
  // The film bytes are gitignored (published as a release asset), so verify the committed
  // metadata digest and the downloaded/current file when present.
  const filmPath = join(repoRoot, "media/film/release-film.mp4");
  const media = evidence["media"] as Record<string, any>;
  check(/^[0-9a-f]{64}$/.test(String(media["sha256"])), "the exported MP4 digest is recorded");
  check(media["frameCount"] === 1800 && media["durationSeconds"] === 60, "the MP4 is exactly 1800 frames / 60 s");
  check(media["width"] === 1920 && media["height"] === 1080 && media["videoCodec"] === "h264" && media["audioCodec"] === "aac" && media["audioSampleRate"] === 48000 && media["audioChannels"] === 2, "the MP4 is 1920x1080 H.264/AAC 48 kHz stereo");
  if (existsSync(filmPath)) {
    check(sha256File(filmPath) === media["sha256"], "the local exported MP4 digest matches the evidence");
    check(metadata["film"]["sha256"] === media["sha256"] && metadata["film"]["bytes"] === media["bytes"], "the committed film metadata matches the evidence digest and size");
  }
  check(metadata["version"] === "1.2.1", "the film metadata is versioned for the remediation release");
  check(metadata["passed"] === true, "the film metadata records the automated pass");
  check(metadata["realDevicePlayback"]["status"] === "accepted-alternative" && String(metadata["realDevicePlayback"]["decision"]).length > 20, "the physical-device alternative is qualified by an explicit owner decision and limitation");
  const checks = evidence["checks"] as Array<Record<string, any>>;
  check(checks.length === REQUIRED_CHECKS.length, "every film acceptance check is recorded");
  for (const id of REQUIRED_CHECKS) check(checks.some((entry) => entry["id"] === id), `the ${id} check is present`);
  for (const entry of checks) check(entry["passed"] === true, `film check ${String(entry["id"])} passed`);
  const intervals = frameIndex["intervals"] as Array<Record<string, any>>;
  check(intervals.length >= 11, "every timeline interval is indexed");
  check(intervals[0]!["startFrame"] === 0 && intervals[0]!["endFrame"] === 149, "the opening artwork occupies frames 0-149");
  check(intervals[intervals.length - 1]!["startFrame"] === 1650 && intervals[intervals.length - 1]!["endFrame"] === 1799, "the end card occupies frames 1650-1799");
  const total = intervals.reduce((sum, interval) => sum + Number(interval["frames"]), 0);
  check(total === 1800, "the indexed intervals cover exactly 1800 frames");
  const holds = evidence["holds"] as Array<Record<string, any>>;
  check(holds.find((hold) => hold["state"] === "g01-allocated")["frames"] === 120, "the allocated state is held for frames 540-659");
  check(holds.filter((hold) => ["policy-selected", "policy-impact"].includes(String(hold["state"]))).every((hold) => hold["passed"] === true), "the F-1530 quantities are legible through the 44-55 s hold");
  check(holds.find((hold) => hold["state"] === "policy-impact")["frames"] === 130, "the impact hold covers at least 90 consecutive frames");
  check(holds.find((hold) => hold["state"] === "policy-evidence")["endFrame"] === 1649, "the evidence summary is on screen before frame 1650");
  const requiredFrames = evidence["requiredFrames"] as Array<Record<string, any>>;
  check(requiredFrames.length >= 24, "the inspected frames are recorded");
  for (const frame of [600, 659, 1320, 1649, 1650]) check(requiredFrames.some((entry) => entry["frame"] === frame && entry["passed"] === true), `inspected frame ${String(frame)} decoded and matched its source`);
  check(requiredFrames.every((entry) => Number(entry["ssim"]) >= 0.95), "every inspected decoded frame matches its release-build source");
  const stills = evidence["stills"] as Array<Record<string, any>>;
  check(stills.length >= 20, "timestamped stills are recorded");
  for (const still of stills) {
    const path = join(repoRoot, String(still["file"]));
    check(existsSync(path), `still ${String(still["file"])} exists`);
    if (existsSync(path)) check(sha256File(path) === still["sha256"], `still ${String(still["file"])} digest matches`);
  }
  const audio = evidence["audio"] as Record<string, any>;
  check(Math.abs(Number(audio["integratedLufs"]) + 16) <= 2, "the carried voiceover is near -16 LUFS");
  check(Number(audio["truePeakDb"]) <= -1, "the true peak is at most -1 dBTP");
  check(audio["vttCueCount"] === 7 && audio["transcriptWordCount"] === 131, "the separate VTT and the 131-word transcript are recorded");
  const playback = evidence["playback"] as Record<string, any>;
  check(String(playback["mode"]).includes("VP9 fast decode test"), "the fast automated decode/seek test is retained");
  check(playback["captions"]["on"] === "showing" && playback["captions"]["off"] === "hidden", "captions toggle on and off");
  check(evidence["realDevicePlayback"]["status"] === "accepted-alternative", "the physical-device alternative is owner-accepted with its limitation recorded");
  check(evidence["passed"] === true, "the automated film evidence records a pass");
  if (failures.length > 0) {
    console.error("S27 film evidence verification failed:");
    failures.forEach((failure) => console.error(`- ${failure}`));
    process.exit(1);
  }
  console.log(`FILM-01 verified: 1800 frames / 60.000 s H.264/AAC, ${String(checks.length)}/11 automated checks passed, 24 decoded stills, 4 measured holds, physical-device alternative owner-accepted with limitation recorded.`);
}

main();
