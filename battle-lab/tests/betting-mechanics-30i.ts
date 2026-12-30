// tests/betting-mechanics-30i.ts — pool kit 海坊主 247 Umibozu (betting-umibozu247.ts), MAX (betting) mode:
//   wiring + IR patch, Blessed Water (100% of each damage instance to the lowest ally, −15% per repeat within one action,
//   shields, seal, soul damage excluded, summons skipped), Huge Wave 3 x 45%, compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-30i.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { EntityType } = await import(R + "kernel/entity.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef, gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-umibozu247.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [] as number[],
});
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
const FOES3 = () => [weak(203, 900000), weak(205, 800000), weak(202, 700000)];
const RED = () => [unit(247, 60000), unit(202, 30000), unit(203, 30000)];
async function match(red: any[] = RED(), blue: any[] = FOES3(), seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t30i" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const allies = b.teams[0].members as any[];
  const u = allies.find((e: any) => M.isUmibozu(e));
  return { b, u, installed, allies, foes: b.teams[1].members as any[] };
}
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** Casts a skill and returns its damage and heal trace rows. */
const cast = async (b: any, e: any, id: string, target: any) => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
  const tr = (b.trace as any[]).slice(mark);
  return { dmg: tr.filter(t => t.t === "DAMAGE" && t.src === e.id), heal: tr.filter(t => t.t === "HEAL" && t.src === e.id) };
};
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["247_01", "247_02", "247_03"].every(id => bettingKitSkillOf(id)?.module === "betting-umibozu247.ts"));
  ok("AI: compiled rules kept", bettingAiRuleOf(247) === null && !M.KIT.ruleSkill && !M.KIT.target);
  const { b, u, installed } = await match();
  ok("installed once", installed.length === 1 && installed[0].entityId === u.id);
  const n = (b.bus as any).handlers.length;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && (b.bus as any).handlers.length === n);
  ok("IR: 247_01 125%", sk(u, "247_01").ir.damage[0].ratioMax === 125);
  ok("IR: 247_02 compiled max-HP heal removed", sk(u, "247_02").ir.heal.length === 0);
  ok("IR: 247_03 3 x 45%, cost 3", sk(u, "247_03").ir.damage[0].ratioMax === 45 && sk(u, "247_03").ir.hits === 3 && sk(u, "247_03").ir.orb.cost === 3);
}

sec("[1] Blessed Water: a basic attack heals the lowest ally for 100% of the damage");
{
  const { b, u, foes, allies } = await match();
  const full = await cast(b, u, "247_01", foes[0]);
  ok("everyone at full HP => no heal", full.dmg.length === 1 && full.heal.length === 0);
  allies[1].hp = allies[1].maxHp * 0.5;
  allies[2].hp = allies[2].maxHp * 0.3;
  const hp1 = allies[1].hp, hp2 = allies[2].hp;
  const r = await cast(b, u, "247_01", foes[0]);
  ok("lowest ratio healed for 100% of the damage", r.heal.length === 1 && near(allies[2].hp - hp2, r.dmg[0].applied) && allies[1].hp === hp1,
    JSON.stringify({ heal: allies[2].hp - hp2, dmg: r.dmg[0]?.applied }));
  u.hp = u.maxHp * 0.1;
  const hpU = u.hp;
  const s = await cast(b, u, "247_01", foes[0]);
  ok("Umibozu itself can be the lowest", near(u.hp - hpU, s.dmg[0].applied));
  ok("each action starts at 100% again", near(s.dmg[0].applied, r.dmg[0].applied));
}

sec("[2] Huge Wave: 9 hits of 45%, 15% decay per repeat on the same ally");
{
  ok("repeat factors 100 / 85 / 70 ... 0%", near(M.repeatFactor(0), 1) && near(M.repeatFactor(1), 0.85) && near(M.repeatFactor(6), 0.1) && M.repeatFactor(7) === 0);
  const { b, u, foes, allies } = await match();
  setOrbs(b, u, 8);
  allies[1].hp = allies[1].maxHp * 0.1;
  const before = allies[1].hp;
  const r = await cast(b, u, "247_03", foes[0]);
  ok("9 damage instances (3 waves x 3 enemies)", r.dmg.length === 9);
  const want = sum(r.dmg.map((d, i) => d.applied * Math.max(0, 1 - 0.15 * i)));
  ok("heals: sum of damage x (1 - 0.15 n)", r.heal.length === 7 && near(allies[1].hp - before, want, 1e-3), JSON.stringify({ got: allies[1].hp - before, want }));
  const basic = await cast(b, u, "247_01", foes[0]);
  ok("ratio 45 / 125 against the basic attack", near(r.dmg[0].applied / basic.dmg[0].applied, 45 / 125, 1e-6));
  // two nearly equal allies: the heal moves to whoever is lowest, each keeps its own decay
  setOrbs(b, u, 8);
  allies[1].hp = allies[1].maxHp * 0.1;
  allies[2].hp = allies[2].maxHp * 0.1 + 1;
  const h1 = allies[1].hp, h2 = allies[2].hp;
  const t = await cast(b, u, "247_03", foes[0]);
  ok("second heal goes to the other ally at 100%", t.heal[0]?.dst === allies[1].id && t.heal[1]?.dst === allies[2].id
    && allies[1].hp > h1 && allies[2].hp > h2 && near(t.heal[1].hpAfter - t.heal[1].hpBefore, t.dmg[1].applied, 2), JSON.stringify(t.heal.slice(0, 2)));
}

sec("[3] Shields, overkill, onibi-short fallback");
{
  const { b, u, foes, allies } = await match();
  allies[1].hp = 1000;
  foes[0].addShield({ value: 1e6, sourceId: foes[0].id, dispellable: true, tag: "t30i" });
  let hp = allies[1].hp;
  const r = await cast(b, u, "247_01", foes[0]);
  ok("damage absorbed by a shield counts", r.dmg[0].absorbed > 0 && r.dmg[0].applied === 0 && near(allies[1].hp - hp, r.dmg[0].absorbed));
  foes[1].hp = 100;
  hp = allies[1].hp;
  await cast(b, u, "247_01", foes[1]);
  ok("overkill does not count", near(allies[1].hp - hp, 100), String(allies[1].hp - hp));
  setOrbs(b, u, 0);
  hp = allies[1].hp;
  const f = await cast(b, u, "247_03", foes[2]);
  ok("onibi short: the fallback basic heals too", f.dmg.length === 1 && near(allies[1].hp - hp, f.dmg[0].applied));
}

sec("[4] What does not heal");
{
  const { b, u, foes, allies } = await match();
  allies[1].hp = 1000;
  await b.damage(u, foes[0], 5000, DamageType.NORMAL, 1, null);
  ok("damage outside a skill", allies[1].hp === 1000);
  await b.withinResolution({ id: "SKILL:水龙卷", type: "SKILL" }, () =>
    dealDamage(b, { source: u, target: foes[0], base: 5000, rate: 1, type: DamageType.TRUE, skillTag: "soul:针女" }));
  ok("soul damage inside the skill", allies[1].hp === 1000);
  await cast(b, allies[2], "203_01", foes[0]);
  ok("an ally's attack", allies[1].hp === 1000);
  const type = allies[1].type;
  allies[1].type = EntityType.SUMMON;
  ok("summons are never picked", M.lowestAlly(b, u) === null);
  allies[1].type = type;
  const seal = markDef({ id: "t30i:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  u.addStatus(seal, foes[1].id, 1, 5, [], 1);
  await cast(b, u, "247_01", foes[0]);
  ok("passive suppression seals it", allies[1].hp === 1000);
}

sec("[5] Full battle and compiled KB AI");
{
  const { b, u } = await match([unit(247, 60000, { spd: 130 }), unit(202, 60000, { atk: 5000 }), unit(203, 60000)],
    [unit(203, 50000), unit(205, 50000), unit(202, 50000)], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  const dec = tr.filter(x => x.t === "AI_DECISION" && x.actor === u.id);
  ok("AI: Huge Wave whenever affordable, else Water Tornado", dec.length > 0 && dec.every(x => x.chosen === (x.orbs >= 3 ? "巨浪" : "水龙卷")),
    dec.map(x => x.orbs + ":" + x.chosen).join(" ").slice(0, 120));
  const tgt = tr.filter(x => x.t === "AI_TARGET" && x.actor === u.id && x.skill === "水龙卷");
  ok("AI: basic targets below 20% HP first", tgt.length > 0 && tgt.every(x => x.rule === "优先选择血量低于20%的单位"));
  ok("Blessed Water heals in battle", tr.some(x => x.t === "PASSIVE_PROC" && x.actor === u.id && x.skill === "祝福之水"));
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, u, installed } = await match();
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.hasHandler("betting:247:blessed-water:" + u.id));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-30i: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
