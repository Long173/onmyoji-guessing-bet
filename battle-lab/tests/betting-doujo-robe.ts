// tests/betting-doujo-robe.ts — 童女 213 Dojo: Feather Robe block (213_02) and the two effect-RES buffs, MAX (betting) mode.
// Run: node battle-lab/tests/betting-doujo-robe.ts
import { setSkillLevelMode } from "../compile/max-level.ts";
import { assembleGuessingMatch } from "../soul/guessing-match.ts";

let pass = 0, fail = 0;
const ok = (name: string, isOk: boolean, info = ""): void => { isOk ? pass++ : fail++; console.log(`  ${isOk ? "PASS" : "FAIL"} ${name}  ${info}`); };
const near = (a: number, b: number, eps = 1e-3): boolean => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId, soulIds: [] as number[],
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
});
async function match(foeAtk = 3000) {
  const red = [unit(213, 40000), unit(202, 30000), unit(203, 30000)], blue = [203, 205, 202].map(id => unit(id, 900000, { atk: foeAtk }));
  const { battle: b } = await assembleGuessingMatch({ _meta: { title: "doujo" }, red, blue } as any, { seed: 1, traceLevel: "FULL" }) as any;
  b.rules.damageFloat = 0;
  await b.runStartup();
  return { b, d: b.teams[0].members[0], ally: b.teams[0].members[1], foe: b.teams[1].members[0] };
}
const skill = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any): Promise<void> => {
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: skill(e, id), target });
  await b.drainEvents();
};
/** HP lost by `t` to one basic attack (130% ATK, no crit). */
async function basicOn(b: any, foe: any, t: any): Promise<{ lost: number; raw: number }> {
  const hp = t.hp;
  const raw = foe.prop("atk") * 1.3 * 300 / (300 + t.prop("def"));
  await cast(b, foe, "203_01", t);
  return { lost: hp - t.hp, raw };
}

{
  const { b, d, foe } = await match(3000);
  const { lost, raw } = await basicOn(b, foe, d);
  ok("small hit: blocks 40% of it", near(lost, raw * 0.6), `${lost} of ${raw}`);
}
{
  const { b, d, foe } = await match(60000);
  const { lost, raw } = await basicOn(b, foe, d);
  ok("big hit: blocks 5% of her max HP", near(lost, raw - d.maxHp * 0.05), `${lost} of ${raw}`);
}
{
  const { b, d, ally, foe } = await match();
  const { lost, raw } = await basicOn(b, foe, ally);
  ok("allies are not protected", near(lost, raw), `${lost} of ${raw}`);
  const efr = d.prop("efr"), allyEfr = ally.prop("efr");
  await cast(b, d, "213_01", foe);
  ok("213_01: +10% effect RES on herself", near(d.prop("efr") - efr, 0.1), String(d.prop("efr") - efr));
  await cast(b, d, "213_03", ally);
  ok("213_03: +20% effect RES on allies", near(ally.prop("efr") - allyEfr, 0.2), String(ally.prop("efr") - allyEfr));
}
console.log(`betting-doujo-robe: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
