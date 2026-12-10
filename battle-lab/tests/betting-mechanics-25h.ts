// tests/betting-mechanics-25h.ts — pool kit 待宵姑获鸟 354 Guardian Ubume (betting-ubume354.ts), MAX (betting) mode:
//   Ink Wind 125% + normal-attack counter (2 at start, every 4th = Ink Shadow Sword Light, full damage), Ink Shadow
//   +2 Feather Grant per turn start, ally's first basic per turn ⇒ assist (1 Grant) + Feather Thought (+5% ATK, max 5),
//   Sword Light 130% all + 3 x 74% (retarget highest HP, L5 +10%/crit +15%/kill), compiled KB AI, full battle;
//   BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-25h.ts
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
const E = await import(R + "compile/betting-ubume354.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t25h" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const u = b.teams[0].members.find((e: any) => E.isUbume354(e));
  return { b, u, installed, foes: b.teams[1].members as any[], team: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const stOf = (e: any, id: string) => e.statuses.find((s: any) => s.def.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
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
/** An ally's normal attack as seen by the passive (SKILL_END of its basic). */
async function allyBasic(b: any, a: any, v: any) {
  const s = a.skills.find((x: any) => /_01$/.test(String(x.ir?.id)));
  const mk = b.trace.length;
  await dispatch(b, EV.SKILL_END, { battle: b, actor: a, skill: s, target: v, type: "NORMAL" }, a);
  return since(b, mk);
}

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["354_01", "354_02", "354_03"].every(id => bettingKitSkillOf(id)?.module === "betting-ubume354.ts"));
  ok("no hand-written AI rule (compiled KB row kept)", bettingAiRuleOf(354) === null);
  const p = (M7_PATCHES as any)["354_02"]?.patch?.statusRefConditionOnly;
  ok("patch: 354_02 compiled 3542_1 slot removed", Array.isArray(p) && p.join() === "0", JSON.stringify(p));
  const { u, installed } = await match([unit(354, 30000)], [unit(328, 30000)]);
  ok("installed once for Ubume", installed.length === 1 && installed[0].entityId === u.id);
  ok("counter starts at 2", E.basicsOf(u) === 2);
  const two = await match([unit(354, 30000), unit(354, 30000)], [unit(354, 30000)]);
  ok("唯一效果: one Ink Shadow per side", two.installed.length === 2 && new Set(two.installed.map((r: any) => two.b.allEntities().find((e: any) => e.id === r.entityId).teamId)).size === 2);
}

sec("[1] Ink Wind 125% and the normal-attack counter");
{
  const { b, u, foes } = await match([unit(354, 30000)], [unit(328, 90000), unit(328, 90000), unit(328, 90000)]);
  const r = await ref(b, u, foes[0]);
  let tr = await cast(b, u, "354_01", foes[0]);
  let d = dmgRows(tr, u.id);
  ok("1st normal attack: one hit of 125% on the target", d.length === 1 && d[0].dst === foes[0].id && near(Number(d[0].final), 1.25 * r), `${d[0]?.final} ref ${r}`);
  ok("counter 2 → 3", E.basicsOf(u) === 3);
  const orbs0 = b.teams[0].orbs.orb;
  tr = await cast(b, u, "354_01", foes[1]);
  d = dmgRows(tr, u.id);
  ok("2nd normal attack replaced: 3 Ink Shadow hits + 3 sword qi = 6 hits", d.length === 6, String(d.length));
  ok("Ink Shadow 130% on every enemy (no −30% at L5)", foes.every((f: any) => d.some((x: any) => x.dst === f.id && near(Number(x.final), 1.3 * r))));
  ok("sword qi 3 x 74% on the selected target", d.filter((x: any) => x.dst === foes[1].id && near(Number(x.final), 0.74 * r)).length === 3);
  ok("replacement traced, no onibi spent", tr.some((t: any) => t.t === "PASSIVE_PROC" && /替换/.test(String(t.effect))) && b.teams[0].orbs.orb === orbs0);
  ok("counter reset to 0", E.basicsOf(u) === 0);
  for (let i = 0; i < 3; i++) await cast(b, u, "354_01", foes[0]);
  ok("3 plain attacks ⇒ counter 3", E.basicsOf(u) === 3);
  tr = await cast(b, u, "354_01", foes[0]);
  ok("the 4th is Sword Light again", dmgRows(tr, u.id).length === 6 && E.basicsOf(u) === 0);
  await cast(b, u, "354_03", foes[0]);
  ok("the real Sword Light cast does not touch the counter", E.basicsOf(u) === 0);
}

sec("[2] Ink Shadow Sword Light: numbers, retarget, L5 bonuses");
{
  const { b, u, foes } = await match([unit(354, 30000)], [unit(328, 90000), unit(328, 90000), unit(328, 90000)]);
  const r = await ref(b, u, foes[0]);
  let tr = await cast(b, u, "354_03", foes[2]);
  let d = dmgRows(tr, u.id);
  ok("130% to every enemy, then 3 x 74% to the selected target", d.length === 6 && d.slice(0, 3).every((x: any) => near(Number(x.final), 1.3 * r)) && d.slice(3).every((x: any) => x.dst === foes[2].id && near(Number(x.final), 0.74 * r)), d.map((x: any) => x.dst + ":" + Math.round(x.final)).join(","));
  // Ink Shadow defeats the selected target ⇒ sword qi on the highest-HP enemy, +15% per kill.
  foes[0].hp = 100; foes[1].hp = 50000; foes[2].hp = 80000;
  tr = await cast(b, u, "354_03", foes[0]);
  d = dmgRows(tr, u.id);
  const qi = d.slice(-3);
  ok("selected target defeated by Ink Shadow", !foes[0].alive);
  ok("sword qi hits the highest-HP enemy", qi.length === 3 && qi.every((x: any) => x.dst === foes[2].id), qi.map((x: any) => x.dst).join(","));
  ok("L5: +15% per Ink Shadow kill", qi.every((x: any) => near(Number(x.final), 0.74 * 1.15 * r)), `${qi[0]?.final} vs ${0.74 * 1.15 * r}`);
  ok("retarget traced", tr.some((t: any) => t.t === "PASSIVE_PROC" && /生命最高/.test(String(t.effect))));
}
{
  const { b, u, foes } = await match([unit(354, 30000, { cri: 100 })], [unit(328, 90000), unit(328, 90000), unit(328, 90000)]);
  const tr = await cast(b, u, "354_03", foes[1]);
  const d = dmgRows(tr, u.id);
  const ink = Number(d[0].final), qi = d.slice(3);
  ok("L5: 3 Ink Shadow crits ⇒ sword qi +30% (qi / ink = 0.74 x 1.3 / 1.3)", qi.length === 3 && qi.every((x: any) => near(Number(x.final) / ink, 0.74)), `${qi[0]?.final} / ${ink}`);
}

sec("[3] Ink Shadow: Feather Grant, assists, Feather Thought");
{
  const { b, u, team, foes } = await match([unit(354, 30000), unit(220, 30000), unit(306, 30000)], [unit(328, 90000), unit(328, 90000)]);
  const [, a1, a2] = team;
  ok("no compiled 3542_1 on her", !stOf(u, "3542_1"));
  await turnStart(b, u);
  ok("turn start: +2 Feather Grant", E.grantsOf(u) === 2);
  const tick = markDef({ id: "t25h:tick", name: "tick", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", desc: "test" }, StatusBook);
  u.addStatus(tick, u.id, 1, 2, [], 1);
  const atk1 = a1.prop("atk");
  let tr = await allyBasic(b, a1, foes[0]);
  ok("ally's first basic ⇒ assist on the same enemy", tr.some((t: any) => t.t === "ASSIST" && t.actor === u.id && t.ally === a1.id && t.target === foes[0].id) && dmgRows(tr, u.id, foes[0].id).length === 1);
  ok("1 Feather Grant consumed", E.grantsOf(u) === 1);
  ok("ally +1 Feather Thought: +5% ATK", E.thoughtsOf(a1, u) === 1 && near(a1.prop("atk"), atk1 * 1.05), `${a1.prop("atk")} vs ${atk1}`);
  ok("the assist counts as a normal attack (counter 2 → 3)", E.basicsOf(u) === 3);
  ok("her pseudo turn did not tick her statuses", stOf(u, "t25h:tick")?.remaining === 2, String(stOf(u, "t25h:tick")?.remaining));
  tr = await allyBasic(b, a1, foes[0]);
  ok("same ally, same turn: no second assist", !tr.some((t: any) => t.t === "ASSIST") && E.grantsOf(u) === 1);
  tr = await allyBasic(b, a2, foes[1]);
  ok("other ally: assist (the 4th normal attack = Sword Light)", tr.some((t: any) => t.t === "ASSIST") && dmgRows(tr, u.id).length === 5 && E.basicsOf(u) === 0, String(dmgRows(tr, u.id).length));
  ok("Grants exhausted", E.grantsOf(u) === 0 && E.thoughtsOf(a2, u) === 1);
  b.turn++;
  tr = await allyBasic(b, a1, foes[0]);
  ok("no Feather Grant ⇒ no assist", !tr.some((t: any) => t.t === "ASSIST"));
  // Feather Thought cap 5
  await turnStart(b, u); await turnStart(b, u); await turnStart(b, u);
  ok("Grants carry over (no cap)", E.grantsOf(u) === 6);
  for (let i = 0; i < 6; i++) { b.turn++; await allyBasic(b, a1, foes[0]); }
  ok("Feather Thought capped at 5 (+25% ATK)", E.thoughtsOf(a1, u) === 5 && near(a1.prop("atk"), atk1 * 1.25), `${E.thoughtsOf(a1, u)} ${a1.prop("atk")}`);
  ok("6 assists used 6 Grants", E.grantsOf(u) === 0);
  // Controlled: no assist, no Grant used
  await turnStart(b, u);
  u.addStatus(bearerTurnControl("stun"), foes[0].id, 1, 1, [], 1);
  b.turn++;
  tr = await allyBasic(b, a2, foes[0]);
  ok("stunned Ubume: no assist, Grants kept", !tr.some((t: any) => t.t === "ASSIST") && E.grantsOf(u) === 2);
  u.expireStatus(stOf(u, "stun"));
  // Target already dead
  b.turn++;
  foes[1].hp = 0; foes[1].alive = false;
  tr = await allyBasic(b, a2, foes[1]);
  ok("target already defeated: no assist, Grants kept", !tr.some((t: any) => t.t === "ASSIST") && E.grantsOf(u) === 2);
  // Enemy basic: nothing
  b.turn++;
  tr = await allyBasic(b, foes[0], a1);
  ok("enemy normal attacks do not trigger it", !tr.some((t: any) => t.t === "ASSIST"));
}

sec("[4] KB AI (compiled): Sword Light whenever affordable (highest HP), else Ink Wind (<20% HP first)");
{
  const { b, u, foes } = await match([unit(354, 30000)], [unit(328, 40000), unit(328, 90000), unit(328, 60000)]);
  b.teams[0].orbs.orb = 8;
  const p = b.skillSelector(b, u, b.enemiesOf(u.teamId));
  ok("8 onibi ⇒ Ink Shadow Sword Light", p?.ir?.id === "354_03", String(p?.ir?.id));
  const t3 = p?.pickTarget?.(b, u, b.enemiesOf(u.teamId));
  ok("Sword Light target: highest absolute HP", t3?.id === foes[1].id, String(t3?.id));
  b.teams[0].orbs.orb = 2;
  const p1 = b.skillSelector(b, u, b.enemiesOf(u.teamId));
  ok("2 onibi ⇒ Ink Wind", p1?.ir?.id === "354_01", String(p1?.ir?.id));
  foes[2].hp = foes[2].maxHp * 0.1;
  const t1 = p1?.pickTarget?.(b, u, b.enemiesOf(u.teamId));
  ok("Ink Wind target: an enemy below 20% HP first", t1?.id === foes[2].id, String(t1?.id));
}

sec("[5] Full battle");
{
  let assists = 0, replaced = 0, lights = 0, finished = 0, thoughtsOk = true;
  for (let seed = 1; seed <= 4; seed++) {
    const { b, u, team } = await match([unit(354, 30000, { spd: 130 }), unit(220, 30000), unit(306, 30000)], [unit(220, 30000), unit(306, 30000), unit(328, 30000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    assists += tr.filter((t: any) => t.t === "ASSIST" && t.actor === u.id).length;
    replaced += tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.actor === u.id && /替换/.test(String(t.effect))).length;
    lights += tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === u.id && t.skill === "墨影剑光").length;
    if (team.some((a: any) => E.thoughtsOf(a, u) > 5)) thoughtsOk = false;
  }
  ok("battles finish", finished === 4, String(finished));
  ok("Ubume assists her allies", assists > 0, String(assists));
  ok("normal attacks get replaced by Sword Light", replaced > 0, String(replaced));
  ok("Ubume casts Sword Light", lights > 0, String(lights));
  ok("Feather Thought never above 5", thoughtsOk);
}

sec("[6] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(354, 30000)], [unit(220, 20000)]);
  const u = b.teams[0].members[0];
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no damage hooks", E.KIT.damageHook!({ id: "354_01" }) === null && E.KIT.damageHook!({ id: "354_03" }) === null);
  ok("BASE: no assist handler", !b.bus.hasHandler("betting:354:assist:" + u.id) && !b.bus.hasHandler("betting:354:grant:" + u.id));
  ok("BASE: no coverage entry", bettingKitSkillOf("354_02") === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-25h: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
