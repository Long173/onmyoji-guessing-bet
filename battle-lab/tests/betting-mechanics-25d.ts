// tests/betting-mechanics-25d.ts — pool kit 星熊童子 342 Hoshiguma Doji (betting-hoshiguma.ts), MAX (betting) mode:
//   Hear Me Out (empowered 40% Confusion, Confused target attacks at once without using up its Confusion), Spare Them
//   (Confusion immunity, 45% dodge + Confusion on the attacker, +10% / +20% bar when Confusion disappears), The Enemy Is
//   at the Wine Bowl! (5 Target of All on a random enemy, 40% Confusion on all, empowers the next basic), Target of All
//   (+20% normal-attack damage, −1 per action, Confused units' priority, counter on allied attackers), AI, patches,
//   full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-25d.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType } = await import(R + "kernel/types.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { applyContested } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const E = await import(R + "compile/betting-hoshiguma.ts");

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
  const A = await assembleGuessingMatch({ _meta: { title: "t25d" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const h = b.teams[0].members.find((e: any) => E.isHoshiguma(e));
  return { b, h, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const basicOf = (e: any) => e.skills.find((s: any) => (Number(s.cost) || 0) === 0);
const confusion = () => bearerTurnControl("confuse");
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
/** Active cast as the engine runs it: execute, then SKILL_END, then the events. */
const cast = async (b: any, self: any, id: string, target: any) => {
  b.teams[self.teamId].orbs.orb = 8;
  const s = sk(self, id);
  await b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, self, target));
  await dispatch(b, EV.SKILL_END, { battle: b, actor: self, skill: s, target, type: "NORMAL" }, self);
};
/** A normal-attack hit of `base` from src on dst inside src's basic SKILL scope. */
const basicHit = async (b: any, src: any, dst: any, base: number, n = 1) => {
  const s = basicOf(src);
  await b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, async () => {
    for (let i = 0; i < n; i++) await b.withinResolution({ id: "HIT:t#" + i, type: "HIT" }, () => b.damage(src, dst, base, DamageType.NORMAL, 1, null));
  });
  await b.drainEvents();
};
const endAction = (b: any, a: any) => dispatch(b, EV.ACTION_END, { actor: a, type: "NORMAL" }, a);
const dmgRows = (tr: any[], src: number, dst?: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src && (dst === undefined || t.dst === dst));
const confRolls = (tr: any[], src: number) => tr.filter((t: any) => (t.t === "STATUS_APPLY" || t.t === "STATUS_MISS" || t.t === "RESIST" || t.t === "STATUS_RESIST") && t.src === src && t.status === "confuse");

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["342_01", "342_02", "342_03"].every(id => bettingKitSkillOf(id)?.module === "betting-hoshiguma.ts"));
  const p: any = M7_PATCHES;
  ok("patches: 342_02 bar rows removed, 342_03 mark slots + control removed",
    p["342_02"]?.patch?.timeline?.length === 0 && p["342_03"]?.patch?.controlRefs?.length === 0
    && JSON.stringify(p["342_03"]?.patch?.statusRefConditionOnly) === "[0,1]");
  const { h, installed } = await match([unit(342, 20000)], [unit(328, 30000)]);
  ok("installed once for Hoshiguma", installed.length === 1 && installed[0].entityId === h.id);
  ok("IR after patches: 342_02 no timeline, 342_03 no control rows", sk(h, "342_02").ir.timeline.length === 0 && (sk(h, "342_03").ir.controlRefs ?? []).length === 0);
  ok("342_01 compiled 100% kept", sk(h, "342_01").ir.damage[0]?.ratio === 100);
}

sec("[1] Wine Bowl: 5 Target of All, 40% Confusion on every enemy, empowers the next basic");
{
  const { b, h, foes } = await match([unit(342, 20000, { efh: 500 })], [unit(328, 30000), unit(220, 30000), unit(306, 30000)]);
  const mk = b.trace.length;
  await cast(b, h, "342_03", foes[1]);
  const tr = since(b, mk);
  ok("5 stacks on the target", E.markStacks(foes[1]) === 5, String(E.markStacks(foes[1])));
  ok("others unmarked", E.markStacks(foes[0]) === 0 && E.markStacks(foes[2]) === 0);
  ok("one Confusion roll per enemy", new Set(confRolls(tr, h.id).map((t: any) => t.dst)).size === 3, JSON.stringify(confRolls(tr, h.id).map((t: any) => t.t)));
  ok("high effect hit ⇒ all Confused (bearer-turn policy, 1 turn)", foes.every((f: any) => f.statuses.some((s: any) => s.def.id === "confuse" && s.def.durationPolicy === "TARGET_TURN" && s.remaining === 1)));
  ok("no compiled SOURCE_TURN Confusion", !foes.some((f: any) => f.statuses.some((s: any) => s.def.id === "confuse" && s.def.durationPolicy === "SOURCE_TURN")));
  ok("next 听咱一言 empowered", E.isEmpowered(h));
  await cast(b, h, "342_03", foes[1]);
  ok("recast adds 5 more", E.markStacks(foes[1]) === 10);
  let landed = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const m = await match([unit(342, 20000)], [unit(328, 30000)], seed);
    await cast(m.b, m.h, "342_03", m.foes[0]);
    if (E.isConfused(m.foes[0])) landed++;
  }
  ok("0 effect hit ⇒ about 40%", landed >= 3 && landed <= 14, landed + "/20");
  const t = await match([unit(342, 20000)], [unit(328, 30000), unit(220, 30000), unit(306, 30000)], 2);
  const pick = E.KIT.target!(t.h, sk(t.h, "342_03").ir, t.foes);
  ok("Wine Bowl target: a random enemy", !!pick && t.foes.includes(pick.target), pick?.rule ?? "");
  ok("no target rule for 听咱一言", E.KIT.target!(t.h, sk(t.h, "342_01").ir, t.foes) === null);
}

sec("[2] Hear Me Out: empowered Confusion, Confused target attacks at once");
{
  const { b, h, foes } = await match([unit(342, 20000, { efh: 500 })], [unit(328, 30000), unit(220, 30000)]);
  const v = foes[0];
  await cast(b, h, "342_03", foes[1]);   // foes[1] marked; everyone likely Confused
  for (const f of foes) for (const s of f.statuses.filter((x: any) => x.def.id === "confuse")) f.expireStatus(s);
  const mk = b.trace.length;
  await cast(b, h, "342_01", v);
  const tr = since(b, mk);
  ok("empowered: Confusion rolled on the target", confRolls(tr, h.id).some((t: any) => t.dst === v.id));
  ok("empowerment consumed", !E.isEmpowered(h));
  ok("target Confused", E.isConfused(v));
  ok("Confused target attacked at once (pseudo turn)", tr.some((t: any) => t.t === "TURN_TYPE" && t.actor === v.id && t.type === "PSEUDO_TURN"));
  ok("…its Target of All ally first", dmgRows(tr, v.id, foes[1].id).length > 0 && dmgRows(tr, v.id, h.id).length === 0);
  ok("its Confusion is not used up by the extra attack", v.statuses.find((s: any) => s.def.id === "confuse")?.remaining === 1);
  const mk2 = b.trace.length;
  for (const s of v.statuses.filter((x: any) => x.def.id === "confuse")) v.expireStatus(s);
  await cast(b, h, "342_01", v);
  const tr2 = since(b, mk2);
  ok("not empowered ⇒ no Confusion roll", confRolls(tr2, h.id).length === 0);
  ok("not Confused ⇒ no extra attack", !tr2.some((t: any) => t.t === "TURN_TYPE" && t.actor === v.id));
}

sec("[3] Spare Them: Confusion immunity, action bar on Confusion gone");
{
  const { b, h, foes } = await match([unit(342, 20000)], [unit(328, 30000, { efh: 5 })]);
  const f = foes[0];
  const mk = b.trace.length;
  await applyContested(b, f, h, confusion(), 1, 1, [], { skill: "t" });
  await b.drainEvents();
  ok("Hoshiguma not Confused", !E.isConfused(h));
  ok("IMMUNE row from 刀下留人", since(b, mk).some((t: any) => t.t === "IMMUNE" && t.dst === h.id && t.by === "刀下留人"));
  ok("immunity is not a 'Confusion disappeared' event", !since(b, mk).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === h.id));
  f.addStatus(confusion(), h.id, 1, 1, [], 1);
  const mk2 = b.trace.length;
  await dispatch(b, EV.STATUS_EXPIRE, { battle: b, entity: f, status: "confuse", name: "混乱", reason: "DURATION" }, f);
  const s1 = since(b, mk2).find((t: any) => t.t === "TIMELINE_SHIFT" && t.id === h.id);
  ok("Confusion expired ⇒ +10% bar", s1?.percent === 0.1, JSON.stringify(s1));
  const mk3 = b.trace.length;
  await dispatch(b, EV.STATUS_REMOVE, { battle: b, entity: f, status: "confuse", name: "混乱", by: "DISPEL" }, f);
  const s2 = since(b, mk3).find((t: any) => t.t === "TIMELINE_SHIFT" && t.id === h.id);
  ok("Confusion dispelled ⇒ +20% bar", s2?.percent === 0.2, JSON.stringify(s2));
  const mk4 = b.trace.length;
  await dispatch(b, EV.STATUS_REMOVE, { battle: b, entity: f, status: "confuse", name: "混乱", by: "REMOVE" }, f);
  ok("Confusion removed (not dispelled) ⇒ +10%", since(b, mk4).find((t: any) => t.t === "TIMELINE_SHIFT" && t.id === h.id)?.percent === 0.1);
  const mk5 = b.trace.length;
  await dispatch(b, EV.STATUS_EXPIRE, { battle: b, entity: f, status: "stun", name: "眩晕", reason: "DURATION" }, f);
  ok("other control ⇒ nothing", !since(b, mk5).some((t: any) => t.t === "TIMELINE_SHIFT" && t.id === h.id));
}

sec("[4] Spare Them: 45% dodge of enemy normal attacks + Confusion on the attacker");
{
  let dodged = 0, hitsOk = true, confOk = true, cleanOk = true, once = true;
  for (let seed = 1; seed <= 40; seed++) {
    const { b, h, foes } = await match([unit(342, 20000)], [unit(328, 30000)], seed);
    const f = foes[0];
    const hp0 = h.hp;
    const mk = b.trace.length;
    await basicHit(b, f, h, 1000, 2);
    const tr = since(b, mk);
    const d = tr.filter((t: any) => t.t === "DODGE" && t.id === h.id);
    if (d.length > 1) once = false;
    if (d.length) {
      dodged++;
      if (h.hp !== hp0) hitsOk = false;
      if (!confRolls(tr, h.id).some((t: any) => t.dst === f.id)) confOk = false;
      await endAction(b, f);
      if (h.statuses.some((s: any) => s.def.id === E.DODGE_ID)) cleanOk = false;
    } else if (h.hp === hp0) hitsOk = false;
  }
  ok("about 45% dodged", dodged >= 10 && dodged <= 28, dodged + "/40");
  ok("one roll per attack; dodge covers every hit of it", once && hitsOk);
  ok("dodge ⇒ Confusion roll on the attacker", confOk);
  ok("dodge window closed at the attacker's action end", cleanOk);
  // debuffs carried by a dodged attack are blocked
  let seedD = 1, m: any = null;
  for (; seedD <= 40; seedD++) {
    m = await match([unit(342, 20000)], [unit(328, 30000)], seedD);
    await basicHit(m.b, m.foes[0], m.h, 1000);
    if (m.h.statuses.some((s: any) => s.def.id === E.DODGE_ID)) break;
  }
  const stun = StatusBook.get("stun");
  ok("dodged attack's control is blocked", !(await applyContested(m.b, m.foes[0], m.h, stun, 1, 1, [], { skill: "t" })));
  // not a basic / unable to act ⇒ no dodge
  let skillDodge = 0, stunnedDodge = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const x = await match([unit(342, 20000)], [unit(328, 30000)], seed);
    const s3 = x.foes[0].skills.find((s: any) => Number(s.cost) > 0);
    const mk = x.b.trace.length;
    await x.b.withinResolution({ id: "SKILL:" + s3.name, type: "SKILL" }, () => x.b.damage(x.foes[0], x.h, 1000, DamageType.NORMAL, 1, null));
    if (since(x.b, mk).some((t: any) => t.t === "DODGE")) skillDodge++;
    x.h.addStatus(stun, x.foes[0].id, 1, 1, [], 1);
    const mk2 = x.b.trace.length;
    await basicHit(x.b, x.foes[0], x.h, 1000);
    if (since(x.b, mk2).some((t: any) => t.t === "DODGE")) stunnedDodge++;
  }
  ok("skills (cost > 0) are never dodged", skillDodge === 0);
  ok("unable to act ⇒ no dodge", stunnedDodge === 0);
}

sec("[5] Target of All: +20% normal-attack damage, −1 per action, Confused priority, allied counter");
{
  const { b, h, foes } = await match([unit(342, 20000)], [unit(328, 30000), unit(220, 30000)]);
  const [v, w] = foes;
  await basicHit(b, h, v, 1000);
  const ref = v.maxHp - v.hp;
  v.hp = v.maxHp;
  await endAction(b, h);
  await cast(b, h, "342_03", v);
  ok("5 stacks", E.markStacks(v) === 5);
  await basicHit(b, h, v, 1000, 2);
  ok("+20% normal-attack damage taken", near(v.maxHp - v.hp, 2 * ref * 1.2), (v.maxHp - v.hp) + " vs " + 2 * ref * 1.2);
  ok("two hits in one action ⇒ one stack", E.markStacks(v) === 4);
  await endAction(b, h);
  await basicHit(b, h, v, 1000);
  ok("next action ⇒ another stack", E.markStacks(v) === 3);
  await endAction(b, h);
  v.hp = v.maxHp;
  const s3 = sk(h, "342_03");
  await b.withinResolution({ id: "SKILL:" + s3.name, type: "SKILL" }, () => b.damage(h, v, 1000, DamageType.NORMAL, 1, null));
  ok("skill damage: no bonus, no stack", near(v.maxHp - v.hp, ref) && E.markStacks(v) === 3);
  // Confused units go for the bearer
  for (const s of w.statuses.filter((x: any) => x.def.id === "confuse")) w.expireStatus(s);
  ok("not Confused ⇒ no target rule", E.KIT.target!(w, basicOf(w).ir, [h]) === null);
  w.addStatus(confusion(), h.id, 1, 1, [], 1);
  ok("Confused ⇒ attacks the Target of All bearer (its ally)", E.KIT.target!(w, basicOf(w).ir, [h])?.target === v);
  // allied counter
  v.hp = v.maxHp * 0.3; w.hp = w.maxHp;
  const mk = b.trace.length;
  await basicHit(b, w, v, 1000);
  ok("no counter before the attacker's action ends", !since(b, mk).some((t: any) => t.t === "COUNTER"));
  await endAction(b, w);
  const tr = since(b, mk);
  ok("lower HP ratio ⇒ counterattacks its ally", tr.some((t: any) => t.t === "COUNTER" && t.actor === v.id && t.target === w.id) && dmgRows(tr, v.id, w.id).length > 0);
  ok("the counter does not answer back", !tr.some((t: any) => t.t === "COUNTER" && t.actor === w.id));
  v.hp = v.maxHp; w.hp = w.maxHp * 0.3;
  const mk2 = b.trace.length;
  await basicHit(b, w, v, 1000);
  await endAction(b, w);
  ok("higher HP ratio ⇒ no counter", !since(b, mk2).some((t: any) => t.t === "COUNTER"));
  const mk3 = b.trace.length;
  v.hp = v.maxHp * 0.1;
  await basicHit(b, h, v, 100);
  await endAction(b, h);
  ok("enemy attacker ⇒ no counter", !since(b, mk3).some((t: any) => t.t === "COUNTER"));
  while (E.markStacks(v) > 0) { await basicHit(b, h, v, 1); await endAction(b, h); }
  ok("last stack ⇒ mark gone", !v.statuses.some((s: any) => s.def.id === E.MARK_ID));
}

sec("[6] Full battle (KB AI: Wine Bowl whenever affordable)");
{
  const { b, h } = await match([unit(342, 30000, { spd: 130, efh: 1 }), unit(220, 30000)], [unit(220, 30000, { atk: 800 }), unit(306, 30000, { atk: 800 }), unit(328, 30000, { atk: 800 })], 3, false);
  await b.run();
  const tr = b.trace as any[];
  ok("battle finishes", b.winner !== undefined && b.winner !== null, String(b.winner));
  ok("Hoshiguma casts 敌在酒碗处！", tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === h.id && t.skill === "敌在酒碗处！"));
  ok("Target of All applied", tr.some((t: any) => t.t === "STATUS_APPLY" && t.src === h.id && t.status === E.MARK_ID));
  ok("Confusion applied by Hoshiguma", tr.some((t: any) => t.t === "STATUS_APPLY" && t.src === h.id && t.status === "confuse"));
  const castAt = tr.findIndex((t: any) => t.t === "SKILL_CAST" && t.actor === h.id && t.skill === "敌在酒碗处！");
  ok("AI decision for the cast is the KB rule", tr.slice(0, castAt).reverse().find((t: any) => t.t === "AI_DECISION" && t.actor === h.id) !== undefined);
  ok("no compiled SOURCE_TURN Confusion from Hoshiguma", !tr.some((t: any) => t.t === "STATUS_APPLY" && t.src === h.id && t.status === "confuse" && String(t.ref ?? "").startsWith("CONTROL:")));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { h, foes, installed } = await match([unit(342, 20000)], [unit(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no target rule", E.KIT.target!(h, sk(h, "342_03").ir, foes) === null);
  ok("BASE: compiled 342_03 control kept", (sk(h, "342_03").ir.controlRefs ?? []).length === 1);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-25d: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
