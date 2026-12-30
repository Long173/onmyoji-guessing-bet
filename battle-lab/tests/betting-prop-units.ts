// tests/betting-prop-units.ts — status modifiers must use the engine's units: rates are fractions (0.2 = 20%).
// A kit that writes 20 for "+20% effect RES" gives +2000% and no other test notices. Every unit with a hand-written kit
// plays full battles while each modifier it adds is checked.
// Run: node battle-lab/tests/betting-prop-units.ts
import fs from "node:fs";
import path from "node:path";
import { setSkillLevelMode } from "../compile/max-level.ts";
import { BETTING_AI_RULES, BETTING_KIT_SKILLS } from "../compile/betting-coverage.ts";
import { Entity } from "../kernel/entity.ts";
import { createKit, runOne } from "../../apps/web/src/engine/assemble.ts";
import { canonicalMatch } from "../../apps/web/src/mock/canonical-match.ts";

const SEEDS = [7, 19, 42];
const MAX_TURNS = 80;
/** No written bonus reaches 1000% on one status; a percent written as a whole number does. */
const RATE_LIMIT = 10;
/** Props measured in points; every other prop, and every *_RATE mode, is a fraction. */
const FLAT_PROPS = new Set(["atk", "hp", "maxHp", "def", "spd", "defIgnore", "ignoreDef"]);
/** Deliberate "switch off" values: a large negative crit means "cannot crit"; Nightfall (373) never acts. */
const isSwitchOff = (id: string, prop: string, value: number): boolean => value < 0 && (prop === "cri" || (id === "373_nightfall" && prop === "spd"));
const ROOT = path.resolve(import.meta.dirname, "..", "..");
const kit = createKit(JSON.parse(fs.readFileSync(path.join(ROOT, "apps", "web", "src", "engine", "bundle.json"), "utf8")));
setSkillLevelMode("MAX");

const suspects = new Map<string, string>();
let seen = 0;
function check(id: string, m: { prop: string; value: number; mode: string }): void {
  seen++;
  const isRate = /RATE/.test(String(m.mode)) || !FLAT_PROPS.has(m.prop);
  if (isRate && Math.abs(m.value) >= RATE_LIMIT && !isSwitchOff(id, m.prop, m.value)) suspects.set(`${id} ${m.prop} ${m.mode}`, String(m.value));
}
const addStatus = Entity.prototype.addStatus;
Entity.prototype.addStatus = function (this: Entity, ...args: Parameters<typeof addStatus>) {
  for (const m of args[4] ?? []) check(args[0].id, m);
  return addStatus.apply(this, args);
};
const addModifier = Entity.prototype.addModifier;
Entity.prototype.addModifier = function (this: Entity, ...args: Parameters<typeof addModifier>) {
  // A huge temporary crit is how kits write "always crits" for one hit.
  if (args[0].prop !== "cri") check(String((args[0] as any).source ?? "modifier"), args[0] as any);
  return addModifier.apply(this, args);
};

const kitIds = [...new Set([...Object.keys(BETTING_KIT_SKILLS).map(k => Number(k.split("_")[0])), ...Object.keys(BETTING_AI_RULES).map(Number)])];
for (const id of kitIds) {
  for (const seed of SEEDS) {
    const m: any = canonicalMatch();
    m.red.units[0] = { ...m.red.units[0], shikigamiId: id, name: String(id) };
    await runOne(kit, m, seed, { maxTurns: MAX_TURNS, annotate: false, traceLevel: "NONE" });
  }
}
for (const [what, value] of suspects) console.log(`  ✗ ${what} = ${value}`);
const ok = suspects.size === 0 && seen > 0;
console.log(`betting-prop-units: ${ok ? 1 : 0} passed, ${ok ? 0 : Math.max(1, suspects.size)} failed (${kitIds.length} units, ${seen} modifiers)`);
process.exit(ok ? 0 : 1);
