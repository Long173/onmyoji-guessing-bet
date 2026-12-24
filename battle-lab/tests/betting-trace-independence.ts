// tests/betting-trace-independence.ts — a battle must not depend on how much of it is recorded.
// Win-rate runs use traceLevel NONE, replays FULL: every unit with a hand-written kit must play the same battle in both.
// Run: node battle-lab/tests/betting-trace-independence.ts
import fs from "node:fs";
import path from "node:path";
import { setSkillLevelMode } from "../compile/max-level.ts";
import { BETTING_AI_RULES, BETTING_KIT_SKILLS } from "../compile/betting-coverage.ts";
import { createKit, runOne } from "../../apps/web/src/engine/assemble.ts";
import { canonicalMatch } from "../../apps/web/src/mock/canonical-match.ts";

const SEEDS = [7, 19, 42];
const MAX_TURNS = 80;
const ROOT = path.resolve(import.meta.dirname, "..", "..");
const kit = createKit(JSON.parse(fs.readFileSync(path.join(ROOT, "apps", "web", "src", "engine", "bundle.json"), "utf8")));
setSkillLevelMode("MAX");

const kitIds = [...new Set([...Object.keys(BETTING_KIT_SKILLS).map(k => Number(k.split("_")[0])), ...Object.keys(BETTING_AI_RULES).map(Number)])]
  .sort((a, b) => a - b);

/** Final state of one battle with `id` in red slot 1. */
async function outcome(id: number, seed: number, traceLevel: "NONE" | "FULL"): Promise<string> {
  const m: any = canonicalMatch();
  m.red.units[0] = { ...m.red.units[0], shikigamiId: id, name: String(id) };
  const { battle } = await runOne(kit, m, seed, { maxTurns: MAX_TURNS, annotate: false, traceLevel });
  const units = battle.teams.flatMap((t: any) => t.members.map((e: any) => [e.id, e.hp, e.alive, e.statuses.length]));
  return JSON.stringify([battle.turn, battle.teams.map((t: any) => t.orbs.current), units]);
}

let pass = 0, fail = 0;
for (const id of kitIds) {
  const diverged: number[] = [];
  for (const seed of SEEDS) if (await outcome(id, seed, "NONE") !== await outcome(id, seed, "FULL")) diverged.push(seed);
  if (diverged.length) { fail++; console.log(`  ✗ ${id}: battle differs with the trace off (seeds ${diverged.join(", ")})`); } else pass++;
}
console.log(`betting-trace-independence: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
