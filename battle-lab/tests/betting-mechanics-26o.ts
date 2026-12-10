// tests/betting-mechanics-26o.ts — pool kit 姑获鸟 262 Ubume (betting-ubume.ts), MAX (betting) mode:
//   Umbrella Sword 96% ignoring 20% DEF, Assist 30% (60% with Feather Origin) on an ally's normal attack, Feather Origin
//   (highest ATK among allies: +100% damage), Soaring Crane Slash 3 x 41% all + 108% cleave (200% below 60% HP / last
//   enemy), compiled KB AI, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26o.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-ubume.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, tol = 0.01) => Math.abs(a / b - 1) < tol;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra },
  soulIds: [],
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26o" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const u = b.teams[0].members.find((e: any) => E.isUbume262(e));
  return { b, u, installed, foes: b.teams[1].members as any[], team: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
/** 100% ATK reference hit (same modifiers as a real hit, no DEF ignore). */
const ref = async (b: any, src: any, dst: any) => {
  const hp = dst.hp;
  const r = await dealDamage(b, { source: src, target: dst, base: src.prop("atk"), rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
  dst.hp = hp;
  return r.final;
};
const dmgRows = (tr: any[], src: number, dst?: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && (dst === undefined || t.dst === dst));
async function cast(b: any, k: any, id: string, target: any) {
  const s = sk(k, id);
  b.teams[k.teamId].orbs.orb = 8;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, k, target));
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: s, target, type: "NORMAL" }, k);
  return since(b, mk);
}
const turnStart = (b: any, u: any) => dispatch(b, EV.TURN_START, { battle: b, actor: u, type: "NORMAL", turn: b.turn }, u);
async function allyBasic(b: any, a: any, v: any, id = "_01") {
  const s = a.skills.find((x: any) => String(x.ir?.id).endsWith(id));
  const mk = b.trace.length;
  await dispatch(b, EV.SKILL_END, { battle: b, actor: a, skill: s, target: v, type: "NORMAL" }, a);
  return since(b, mk);
}
/** Forces the next assist rolls (records the chance asked for). */
function forceRolls(b: any, hit: boolean): number[] {
  const seen: number[] = [];
  const orig = (b.rng.__testHit ??= b.rng.testHit.bind(b.rng));
  b.rng.testHit = (p: number) => {
    if (b.rng.pending !== "ubume262_assist") return orig(p);
    b.rng.pending = null;
    seen.push(p);
    return hit;
  };
  return seen;
}
const defMul = (def: number, ignore: number) => 300 / (300 + def * (1 - ignore));

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["262_01", "262_02", "262_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ubume.ts"));
  ok("no hand-written AI rule (compiled KB row kept)", bettingAiRuleOf(262) === null);
  const p = (M7_PATCHES as any)["262_02"]?.patch?.statusRefConditionOnly;
  ok("patch: 262_02 compiled 2622_1 slot removed", Array.isArray(p) && p.join() === "0", JSON.stringify(p));
  const { b, u, installed } = await match([unit(262, 30000), unit(243, 30000, { atk: 2000 })], [unit(237, 30000)]);
  ok("installed once for Ubume", installed.length === 1 && installed[0].entityId === u.id);
  ok("second install adds nothing new (idempotent handlers)", (E.KIT.install!(b, b.allEntities()), b.bus.hasHandler("betting:262:assist:" + u.id)));
  ok("not installed for Guardian Ubume 354", !E.isUbume262(b.teams[1].members[0]) && (await match([unit(354, 30000)], [unit(237, 30000)])).installed.length === 0);
}

sec("[1] Umbrella Sword: 96% ignoring 20% DEF");
{
  const { b, u, foes } = await match([unit(262, 30000)], [unit(237, 90000), unit(243, 90000)]);
  const r = await ref(b, u, foes[0]);
  const def = foes[0].prop("def");
  const tr = await cast(b, u, "262_01", foes[0]);
  const d = dmgRows(tr, u.id);
  const want = 0.96 * r * defMul(def, 0.2) / defMul(def, 0);
  ok("one hit on the target", d.length === 1 && d[0].dst === foes[0].id, String(d.length));
  ok("96% ATK with 20% DEF ignored", near(Number(d[0]?.final), want), `${d[0]?.final} vs ${want} (plain 96% = ${0.96 * r})`);
  const r2 = await ref(b, u, foes[1]);
  ok("the reference hit (not Umbrella Sword) keeps full DEF", near(r2, r, 0.05));
  const tr3 = await cast(b, u, "262_03", foes[1]);
  const w = dmgRows(tr3, u.id)[0];
  ok("Soaring Crane Slash does not ignore DEF", near(Number(w?.final), 0.41 * r), `${w?.final} vs ${0.41 * r}`);
}

sec("[2] Feather Origin: highest ATK among allied non-summon units ⇒ +100% damage");
{
  const { b, u, team, foes } = await match([unit(262, 30000), unit(243, 30000, { atk: 2000 })], [unit(237, 90000)]);
  const ally = team[1];
  ok("highest ATK at battle start ⇒ Feather Origin", E.hasFeather(u) && u.prop("dmgDealtB") === 1, String(u.prop("dmgDealtB")));
  const r1 = await ref(b, u, foes[0]);
  ally.base.atk = 5000;
  ok("ally stronger (before re-check): still held", E.hasFeather(u));
  await turnStart(b, ally);
  ok("re-checked at a turn start ⇒ lost", !E.hasFeather(u) && u.prop("dmgDealtB") === 0, String(u.prop("dmgDealtB")));
  const r0 = await ref(b, u, foes[0]);
  ok("damage halves without it (+100% damage dealt)", near(r1, 2 * r0), `${r1} vs ${r0}`);
  ok("loss traced", (b.trace as any[]).some((t: any) => t.t === "PASSIVE_PROC" && t.actor === u.id && /失去羽初/.test(String(t.effect))));
  ally.base.atk = u.prop("atk");
  await dispatch(b, EV.SKILL_START, { battle: b, actor: foes[0], type: "NORMAL" }, foes[0]);
  ok("tie counts as highest (re-checked at any skill start)", E.hasFeather(u), `${ally.prop("atk")} vs ${u.prop("atk")}`);
  ally.base.atk = 9000; ally.hp = 0; ally.alive = false;
  await turnStart(b, u);
  ok("dead allies are not compared", E.hasFeather(u));
  const seal = markDef({ id: "t26o:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, durationPolicy: "GLOBAL", suppressPassive: true, desc: "test seal" }, StatusBook);
  u.addStatus(seal, foes[0].id, 1, 5, [], 1);
  await turnStart(b, foes[0]);
  ok("passive suppression removes it", !E.hasFeather(u));
}

sec("[3] Assist: 30% / 60% Umbrella Sword on the ally's target");
{
  const { b, u, team, foes } = await match([unit(262, 30000), unit(243, 30000, { atk: 5000 }), unit(237, 30000, { atk: 2000 })], [unit(237, 90000), unit(243, 90000)]);
  const [, a1, a2] = team;
  ok("not the highest ATK ⇒ no Feather Origin", !E.hasFeather(u));
  const tick = markDef({ id: "t26o:tick", name: "tick", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", desc: "test" }, StatusBook);
  u.addStatus(tick, u.id, 1, 2, [], 1);
  let rolls = forceRolls(b, true);
  let tr = await allyBasic(b, a1, foes[1]);
  ok("ally normal attack ⇒ one roll at 30%", rolls.length === 1 && rolls[0] === 0.3, JSON.stringify(rolls));
  ok("assist: Umbrella Sword on the same enemy", tr.some((t: any) => t.t === "ASSIST" && t.actor === u.id && t.ally === a1.id && t.target === foes[1].id) && dmgRows(tr, u.id, foes[1].id).length === 1);
  const r = await ref(b, u, foes[1]);
  const hit = Number(dmgRows(tr, u.id, foes[1].id)[0]?.final);
  ok("assist hit = 96% with 20% DEF ignored", near(hit, 0.96 * r * defMul(foes[1].prop("def"), 0.2) / defMul(foes[1].prop("def"), 0)), `${hit}`);
  ok("her pseudo turn did not tick her statuses", u.statuses.find((s: any) => s.def.id === "t26o:tick")?.remaining === 2);
  tr = await allyBasic(b, a1, foes[1]);
  ok("every normal attack rolls (no per-turn limit)", rolls.length === 2 && tr.some((t: any) => t.t === "ASSIST"));
  // Feather Origin ⇒ 60%
  a1.base.atk = 1000;
  rolls = forceRolls(b, false);
  tr = await allyBasic(b, a2, foes[0]);
  ok("with Feather Origin (checked at the roll) ⇒ 60%; failed roll ⇒ no assist", rolls[0] === 0.6 && E.hasFeather(u) && !tr.some((t: any) => t.t === "ASSIST"), JSON.stringify(rolls));
  rolls = forceRolls(b, true);
  tr = await allyBasic(b, a2, foes[0], "_03");
  ok("ally's non-basic skill: no roll", rolls.length === 0 && !tr.some((t: any) => t.t === "ASSIST"));
  tr = await allyBasic(b, foes[0], a1);
  ok("enemy normal attack: no roll", rolls.length === 0);
  tr = await allyBasic(b, u, foes[0]);
  ok("her own normal attack: no roll", rolls.length === 0);
  u.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  tr = await allyBasic(b, a1, foes[0]);
  ok("stunned: no assist", rolls.length === 0 && !tr.some((t: any) => t.t === "ASSIST"));
  u.expireStatus(u.statuses.find((s: any) => s.def.id === "stun"));
  foes[0].hp = 0; foes[0].alive = false;
  tr = await allyBasic(b, a1, foes[0]);
  ok("target already defeated: no assist", rolls.length === 0);
  const seal = markDef({ id: "t26o:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, durationPolicy: "GLOBAL", suppressPassive: true, desc: "test seal" }, StatusBook);
  u.addStatus(seal, foes[1].id, 1, 5, [], 1);
  tr = await allyBasic(b, a1, foes[1]);
  ok("passive suppressed: no assist", rolls.length === 0 && !tr.some((t: any) => t.t === "ASSIST"));
}

sec("[4] Soaring Crane Slash: 3 x 41% all + 108% cleave, 200% below 60% HP or last enemy");
{
  const { b, u, foes } = await match([unit(262, 30000)], [unit(237, 90000), unit(243, 90000), unit(201, 90000)]);
  const r = await ref(b, u, foes[0]);
  let tr = await cast(b, u, "262_03", foes[1]);
  let d = dmgRows(tr, u.id);
  ok("10 hits: 3 waves x 3 enemies + 1 cleave", d.length === 10, String(d.length));
  ok("waves: 41% on every enemy, 3 times each", foes.every((f: any) => d.slice(0, 9).filter((x: any) => x.dst === f.id && near(Number(x.final), 0.41 * r)).length === 3));
  ok("cleave 108% on the target", d[9]?.dst === foes[1].id && near(Number(d[9].final), 1.08 * r), `${d[9]?.final} vs ${1.08 * r}`);
  foes[2].hp = foes[2].maxHp * 0.55;
  tr = await cast(b, u, "262_03", foes[2]);
  d = dmgRows(tr, u.id);
  ok("target below 60% HP ⇒ cleave 200%", d[9]?.dst === foes[2].id && near(Number(d[9].final), 2 * r), `${d[9]?.final}`);
  ok("boost traced", tr.some((t: any) => t.t === "PASSIVE_PROC" && /200%/.test(String(t.effect))));
  foes[0].hp = 100;
  tr = await cast(b, u, "262_03", foes[0]);
  d = dmgRows(tr, u.id);
  const cleave = d[d.length - 1];
  ok("target defeated by the waves ⇒ cleave on another living enemy", !foes[0].alive && cleave && cleave.dst !== foes[0].id && tr.some((t: any) => t.t === "PASSIVE_PROC" && /随机/.test(String(t.effect))), String(cleave?.dst));
}
{
  const { b, u, foes } = await match([unit(262, 30000)], [unit(237, 90000)]);
  const r = await ref(b, u, foes[0]);
  const tr = await cast(b, u, "262_03", foes[0]);
  const d = dmgRows(tr, u.id);
  ok("last enemy standing (full HP) ⇒ cleave 200%", d.length === 4 && near(Number(d[3].final), 2 * r), `${d[3]?.final} vs ${2 * r}`);
}

sec("[5] KB AI (compiled): Soaring Crane Slash whenever affordable, else Umbrella Sword (<20% HP first)");
{
  const { b, u, foes } = await match([unit(262, 30000)], [unit(237, 40000), unit(243, 90000), unit(201, 60000)]);
  b.teams[0].orbs.orb = 8;
  ok("8 onibi ⇒ Soaring Crane Slash", b.skillSelector(b, u, b.enemiesOf(u.teamId))?.ir?.id === "262_03");
  b.teams[0].orbs.orb = 2;
  const p1 = b.skillSelector(b, u, b.enemiesOf(u.teamId));
  ok("2 onibi ⇒ Umbrella Sword", p1?.ir?.id === "262_01", String(p1?.ir?.id));
  foes[2].hp = foes[2].maxHp * 0.1;
  ok("Umbrella Sword target: an enemy below 20% HP first", p1?.pickTarget?.(b, u, b.enemiesOf(u.teamId))?.id === foes[2].id);
}

sec("[6] Full battle");
{
  let assists = 0, slashes = 0, finished = 0, boosted = 0, featherSeen = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const { b, u } = await match([unit(262, 30000, { spd: 130 }), unit(243, 30000, { atk: 2000 }), unit(237, 30000, { atk: 2000 })], [unit(243, 30000), unit(237, 30000), unit(201, 30000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    assists += tr.filter((t: any) => t.t === "ASSIST" && t.actor === u.id).length;
    slashes += tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === u.id && t.skill === "天翔鹤斩").length;
    boosted += tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.actor === u.id && /200%/.test(String(t.effect))).length;
    featherSeen += tr.some((t: any) => t.t === "STATUS_APPLY" && t.status === E.FEATHER_ID && t.dst === u.id) ? 1 : 0;
  }
  ok("battles finish", finished === 4, String(finished));
  ok("Ubume assists her allies", assists > 0, String(assists));
  ok("Ubume casts Soaring Crane Slash", slashes > 0, String(slashes));
  ok("the L5 200% cleave happens", boosted > 0, String(boosted));
  ok("Feather Origin applied in every battle", featherSeen === 4, String(featherSeen));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(262, 30000)], [unit(237, 20000)]);
  const u = b.teams[0].members[0];
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no damage hooks", E.KIT.damageHook!({ id: "262_01" }) === null && E.KIT.damageHook!({ id: "262_03" }) === null);
  ok("BASE: no handlers", !b.bus.hasHandler("betting:262:assist:" + u.id) && !b.bus.hasHandler("betting:262:pierce:" + u.id));
  ok("BASE: no Feather Origin", !E.hasFeather(u));
  ok("BASE: no coverage entry", bettingKitSkillOf("262_02") === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26o: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
