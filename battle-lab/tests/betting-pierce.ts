// tests/betting-pierce.ts — MAX (betting) mode: indirect damage always crits when the DEF left after ignoring is 0.
// Run: node battle-lab/tests/betting-pierce.ts
import { setSkillLevelMode } from "../compile/max-level.ts";
import { assembleGuessingMatch } from "../soul/guessing-match.ts";
import { dealDamage } from "../kernel/damage.ts";
import { DamageType } from "../kernel/types.ts";
import { registerPierce, setCountedDef } from "../compile/betting-pierce.ts";
import { BLEED_TAG } from "../compile/betting-yamakaze296.ts";

let pass = 0, fail = 0;
const ok = (name: string, isOk: boolean, info = ""): void => { isOk ? pass++ : fail++; console.log(`  ${isOk ? "PASS" : "FAIL"} ${name}  ${info}`); };
setSkillLevelMode("MAX");
const unit = (shikigamiId: number, def: number) => ({ name: "u" + shikigamiId, shikigamiId, soulIds: [] as number[],
  stats: { atk: 3000, hp: 300000, def, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0 } });
async function match(id: number, def: number) {
  const { battle: b } = await assembleGuessingMatch({ _meta: { title: "pierce" }, red: [unit(id, 400)], blue: [unit(202, def)] } as any, { seed: 5, traceLevel: "FULL" }) as any;
  await b.runStartup();
  b.rules.damageFloat = 0;
  return { b, a: b.teams[0].members[0], v: b.teams[1].members[0] };
}
const hit = (b: any, a: any, v: any, type: string, skillTag?: string) =>
  dealDamage(b, { source: a, target: v, base: 1000, rate: 1, type, ...(skillTag ? { skillTag } : {}) } as any);
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b));

{
  const { b, a, v } = await match(296, 450);
  const r = await hit(b, a, v, DamageType.INDIRECT, BLEED_TAG);
  ok("Yamakaze's bleed on 450 DEF crits for the full crit damage", r.isCrit && near(r.final, 1000 * a.prop("crid")), String(r.final));
  ok("the trace shows the crit", b.trace.filter((t: any) => t.t === "DAMAGE").at(-1)?.crit === true);
  ok("other indirect damage of his does not", !(await hit(b, a, v, DamageType.INDIRECT)).isCrit);
}
{
  const { b, a, v } = await match(296, 900);
  const r = await hit(b, a, v, DamageType.INDIRECT, BLEED_TAG);
  ok("300 DEF left: no crit, half damage", !r.isCrit && near(r.final, 500), String(r.final));
}
{
  const { b, a, v } = await match(202, 450);
  registerPierce(b, "test:pierce", ctx => setCountedDef(ctx, 0));
  ok("normal damage with all DEF ignored does not crit by itself", !(await hit(b, a, v, DamageType.NORMAL)).isCrit);
}
console.log(`betting-pierce: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
