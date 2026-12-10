// tests/betting-mechanics-26c.ts — pool kit 小松丸 290 Komatsumaru (betting-komatsumaru.ts), MAX (betting) mode:
//   Rage (4 stomps 187%, random after the first, repeat decay ×0.6, Morph 42% / 20% on the bearer's turns, stacking up
//   to 2), Timidity (25% hide behind the highest-HP ally: damage cancelled, single target ⇒ 80% to the ally + effects
//   moved, AoE ⇒ effects removed, 50% Provoke, one roll per action, no ally / Conduction / Morph ⇒ nothing), compiled
//   KB AI kept, full battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26c.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { M7_PATCHES } = await import(R + "compile/betting-m7.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const { bearerTurnControl } = await import(R + "compile/betting-fengyang.ts");
const { targetModeOf } = await import(R + "compile/skill-compiler.ts");
const E = await import(R + "compile/betting-komatsumaru.ts");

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
const weak = (id: number, hp: number, extra: any = {}) => unit(id, hp, { atk: 1, spd: 50, ...extra });
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26c" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKomatsumaru(e));
  return { b, k, installed, allies: b.teams[0].members as any[], foes: b.teams[1].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const cast = async (b: any, e: any, id: string, target: any) => {
  b.teams[e.teamId].orbs.orb = 8;
  await b.runPseudoTurn(e, "PSEUDO_TURN", { skill: sk(e, id), target });
  await b.drainEvents();
};
const actionEnd = async (b: any, e: any) => {
  await b.bus.dispatch(EV.ACTION_END, { actor: e, type: "NORMAL" }, e.id, e.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
const dmgTo = (b: any, mark: number, src: any, dst: any) => since(b, mark).filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
/** Scripted rolls: `hit(p)` decides every testHit; `picks` feeds rng.pick in order (then the default). */
function script(b: any, hit: (p: number) => boolean, picks: any[] = []) {
  const pick0 = b.rng.pick.bind(b.rng);
  b.rng.testHit = (p: number) => hit(p);
  b.rng.pick = (arr: any[]) => (picks.length ? picks.shift() : pick0(arr));
}
const morphOf = (v: any) => v.statuses.find((s: any) => s.def.id === "morph");
const debuffDef = () => markDef({ id: "t26c:debuff", name: "测试减益", category: StatusCategory.DEBUFF_MARK, durationPolicy: "TARGET_TURN", desc: "test debuff" } as any, StatusBook);

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["290_01", "290_02", "290_03"].every(id => bettingKitSkillOf(id)?.module === "betting-komatsumaru.ts"));
  ok("no hand-written AI rule (compiled KB row kept)", bettingAiRuleOf(290) === null, String(bettingAiRuleOf(290)));
  const p: any = M7_PATCHES;
  ok("patch: 290_03 compiled Morph removed", Array.isArray(p["290_03"]?.patch?.controlRefs) && p["290_03"].patch.controlRefs.length === 0);
  const { b, k, installed } = await match([unit(290, 20000), unit(220, 30000)], [weak(220, 30000)]);
  ok("installed once for Komatsumaru", installed.length === 1 && installed[0].entityId === k.id);
  ok("install idempotent", E.KIT.install!(b, b.allEntities()).length === 1 && b.bus.hasHandler("betting:290:hide:" + k.id));
  ok("IR: 290_01 125%, 290_03 cost 3 / 187% / no compiled Morph",
    sk(k, "290_01").ir.damage[0].ratioMax === 125 && sk(k, "290_03").cost === 3 && sk(k, "290_03").ir.damage[0].ratioMax === 187
    && (sk(k, "290_03").ir.controlRefs ?? []).length === 0);
  ok("damage hook only for Rage", E.KIT.damageHook!(sk(k, "290_03").ir)?.kind === "KOMATSUMARU_RAGE" && E.KIT.damageHook!(sk(k, "290_01").ir) === null);
  ok("stompMul: 1, 0.6, 0.36, 0.216", [0, 1, 2, 3].map(E.stompMul).every((v: number, i: number) => near(v, [1, 0.6, 0.36, 0.216][i], 1e-9)));
}

sec("[1] Rage: 4 stomps, repeat decay, Morph 42% / 20% on the bearer's turns");
{
  const { b, k, foes } = await match([unit(290, 20000)], [weak(220, 500000), weak(261, 500000)]);
  const [a, c] = foes;
  // Baseline single stomp value: Pine Cone Strike 125% vs the same target → stomp = 187/125 of it.
  script(b, () => false);
  let m = b.trace.length;
  await cast(b, k, "290_01", a);
  const basic = dmgTo(b, m, k, a)[0]?.final ?? 0;
  // All 4 stomps on a; chance ≥ 0.4 lands (first 42% yes, repeats 20% no).
  script(b, (p) => p >= 0.4, [a, a, a]);
  m = b.trace.length;
  await cast(b, k, "290_03", a);
  const hits = dmgTo(b, m, k, a).map((t: any) => t.final);
  ok("4 stomps on the same target", hits.length === 4, JSON.stringify(hits.map(Math.round)));
  ok("first stomp 187% (vs 125% basic)", near(hits[0], basic * 187 / 125), hits[0] + " / " + basic);
  ok("repeat stomps ×0.6 each (multiplicative)", near(hits[1], hits[0] * 0.6) && near(hits[2], hits[0] * 0.36) && near(hits[3], hits[0] * 0.216));
  const mo = morphOf(a);
  ok("Morph landed (42%), 1 turn on the bearer's turns", mo?.remaining === 1 && mo?.def.durationPolicy === "TARGET_TURN" && mo?.sourceId === k.id, JSON.stringify({ r: mo?.remaining, pol: mo?.def.durationPolicy }));
  ok("repeat stomps rolled 20% (missed under p ≥ 0.4)", since(b, m).filter((t: any) => t.t === "STATUS_MISS" && t.dst === a.id && t.status === "morph" && near(t.probability, 0.2, 1e-9)).length === 3);
  ok("nothing hit c", dmgTo(b, m, k, c).length === 0);
  for (const s of [...a.statuses]) a.expireStatus(s);
  // Every roll lands: Morph stacks to 2 at most.
  script(b, (p) => p >= 0.15, [a, a, c]);
  m = b.trace.length;
  await cast(b, k, "290_03", a);
  ok("repeat Morph stacks: 3 landings on a ⇒ 2 turns (max)", morphOf(a)?.remaining === 2, String(morphOf(a)?.remaining));
  ok("random stomp on c: full damage, Morph 1 turn", near(dmgTo(b, m, k, c)[0]?.final ?? 0, hits[0]) && morphOf(c)?.remaining === 1,
    JSON.stringify({ c: dmgTo(b, m, k, c).map((t: any) => t.final), mo: morphOf(c)?.remaining, tr: since(b, m).filter((t: any) => t.dst === c.id && t.t !== "DAMAGE").map((t: any) => t.t + ":" + t.status) }));
  ok("damage on a: 1, 0.6, 0.36", dmgTo(b, m, k, a).length === 3 && near(dmgTo(b, m, k, a)[2].final, hits[0] * 0.36));
  ok("Morph: action prevented, passive suppressed, not dispellable", morphOf(a).def.preventsAction && morphOf(a).def.suppressPassive && morphOf(a).def.dispellable === false);
  // A target Morphed by an earlier cast: the first stomp of a new cast does not add a turn.
  for (const s of [...c.statuses]) c.expireStatus(s);
  c.addStatus(bearerTurnControl("morph"), k.id, 1, 1, [], 1);
  script(b, (p) => p >= 0.4, [a, a, a]);
  await cast(b, k, "290_03", c);
  ok("first stomp on an already Morphed target: stays 1 turn", morphOf(c)?.remaining === 1, String(morphOf(c)?.remaining));
}

sec("[2] Timidity: single-target hide");
{
  const { b, k, allies, foes } = await match([unit(290, 20000), unit(220, 40000), unit(306, 30000)], [unit(220, 300000)]);
  const [, x, y] = allies, a = foes[0];
  ok("shelter = highest-HP other ally", E.shelterOf(b, k) === x);
  // Baseline damage from a's basic on her.
  script(b, () => false);
  let hp0 = k.hp;
  await cast(b, a, "220_01", k);
  const full = hp0 - k.hp;
  k.hp = k.maxHp;
  ok("no hide (roll failed): she takes the hit", full > 0, String(full));
  script(b, (p) => p > 0);
  hp0 = k.hp;
  const hx = x.hp, hy = y.hp;
  let m = b.trace.length;
  await cast(b, a, "220_01", k);
  ok("hide: she takes nothing", k.hp === hp0, String(hp0 - k.hp));
  ok("DODGE traced behind the highest-HP ally", since(b, m).some((t: any) => t.t === "DODGE" && t.id === k.id && t.src === a.id && t.behind === x.id));
  ok("the ally takes 80% of the hit", near(hx - x.hp, full * 0.8), (hx - x.hp) + " / " + full);
  ok("the other ally untouched", y.hp === hy);
  ok("DAMAGE_SHARED 80% traced", since(b, m).some((t: any) => t.t === "DAMAGE_SHARED" && t.from === k.id && t.to === x.id && t.ratio === 0.8));
  const pv = a.statuses.find((s: any) => s.def.id === "provoke");
  ok("50% Provoke on the attacker, 1 bearer turn, from her", pv?.remaining === 1 && pv?.sourceId === k.id && pv?.def.durationPolicy === "TARGET_TURN", JSON.stringify({ r: pv?.remaining }));
  ok("Provoke rolled at 50% base chance", since(b, m).some((t: any) => t.t === "STATUS_APPLY" && t.status === "provoke" && t.skill === "胆怯"));
  // One roll per action: further hits of the same action follow it; effects moved at action end.
  for (const s of [...a.statuses]) a.expireStatus(s);
  const old = k.addStatus(debuffDef(), a.id, 1, 3, [], 1);
  script(b, (p) => p > 0);
  m = b.trace.length;
  await dealDamage(b, { source: a, target: k, base: 5000, rate: 1, type: "NORMAL" });
  script(b, () => false);
  hp0 = k.hp;
  await dealDamage(b, { source: a, target: k, base: 5000, rate: 1, type: "NORMAL" });
  ok("same action: the 2nd hit follows the hide (no re-roll)", k.hp === hp0);
  ok("one hide roll for the action", since(b, m).filter((t: any) => t.t === "DODGE").length === 1);
  k.addStatus(bearerTurnControl("stun"), a.id, 1, 1, [], 1);
  const debuff2 = markDef({ id: "t26c:debuff2", name: "测试减益2", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", desc: "test" } as any, StatusBook);
  k.addStatus(debuff2, a.id, 2, 2, [{ prop: "def", value: -0.2, mode: "ADD_RATE" }], 3);
  await actionEnd(b, a);
  ok("action end: Stun moved from her to the ally", !k.hasStatus("stun") && x.hasStatus("stun"));
  const moved = x.statuses.find((s: any) => s.def.id === "t26c:debuff2");
  ok("debuff moved with its turns / stacks / effect", !k.hasStatus("t26c:debuff2") && moved?.remaining === 2 && moved?.stacks === 2 && moved?.effects.length === 1);
  ok("a debuff she had before the hide stays on her", k.statuses.includes(old) && !x.hasStatus("t26c:debuff"));
  hp0 = k.hp;
  await dealDamage(b, { source: a, target: k, base: 5000, rate: 1, type: "NORMAL" });
  ok("next action: new roll (failed ⇒ she is hit)", k.hp < hp0);
  await actionEnd(b, a);
}

sec("[3] Timidity: AoE hide, exclusions");
{
  const { b, k, allies, foes } = await match([unit(290, 20000), unit(220, 40000)], [unit(243, 300000), unit(220, 300000)]);
  const x = allies[1], [w, a] = foes;
  const aoe = sk(w, "243_03");
  ok("precondition: 243_03 is an all-enemy skill", targetModeOf(aoe.ir) === "ENEMY_ALL");
  script(b, (p) => p > 0);
  let hp0 = k.hp, hx = x.hp;
  let m = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + aoe.name, type: "SKILL" }, async () => {
    await b.withinResolution({ id: "HIT:" + aoe.name + "#1", type: "HIT" }, () => dealDamage(b, { source: w, target: k, base: 5000, rate: 1, type: "NORMAL" }));
    k.addStatus(bearerTurnControl("stun"), w.id, 1, 1, [], 1);
  });
  ok("AoE hit: dodged, the ally takes nothing", k.hp === hp0 && x.hp === hx && since(b, m).some((t: any) => t.t === "DODGE"));
  await actionEnd(b, w);
  ok("AoE: the control is removed, not moved", !k.hasStatus("stun") && !x.hasStatus("stun"));
  // Conduction damage never hides.
  hp0 = k.hp;
  m = b.trace.length;
  await dealDamage(b, { source: a, target: k, base: 5000, rate: 1, type: "CONDUCTION" });
  ok("Conduction damage: no hide", k.hp < hp0 && !since(b, m).some((t: any) => t.t === "DODGE"));
  await actionEnd(b, a);
  // Morphed (passive suppressed) ⇒ no hide.
  const mo = k.addStatus(bearerTurnControl("morph"), a.id, 1, 1, [], 1);
  hp0 = k.hp;
  await dealDamage(b, { source: a, target: k, base: 5000, rate: 1, type: "NORMAL" });
  ok("Morphed: passive sealed, no hide", k.hp < hp0);
  k.expireStatus(mo);
  await actionEnd(b, a);
  // No other living ally ⇒ cannot hide.
  x.hp = 0; x.alive = false;
  ok("no shelter when alone", E.shelterOf(b, k) === null);
  hp0 = k.hp;
  m = b.trace.length;
  await dealDamage(b, { source: a, target: k, base: 5000, rate: 1, type: "NORMAL" });
  ok("alone: no hide", k.hp < hp0 && !since(b, m).some((t: any) => t.t === "DODGE"));
}

sec("[4] Full battles (compiled KB AI kept)");
{
  let dodges = 0, morphs = 0, aiOk = true, rageCast = false, provoked = 0, finished = true;
  for (let seed = 1; seed <= 6; seed++) {
    const { b, k } = await match([unit(290, 30000, { spd: 150, efh: 100 }), unit(220, 40000), unit(306, 30000)],
      [unit(220, 30000), unit(306, 30000), unit(328, 30000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    finished &&= b.winner !== undefined && b.winner !== null;
    dodges += tr.filter((t: any) => t.t === "DODGE" && t.id === k.id).length;
    morphs += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.src === k.id && t.status === "morph").length;
    provoked += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.src === k.id && t.status === "provoke").length;
    rageCast ||= tr.some((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === sk(k, "290_03").name && t.hits === 4);
    for (const d of tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === k.id)) {
      const can = d.orbs >= 3;
      if ((can && d.chosen !== sk(k, "290_03").name) || (!can && d.chosen !== sk(k, "290_01").name)) aiOk = false;
    }
  }
  ok("battles finish", finished);
  ok("AI: Rage whenever affordable, else Pine Cone Strike", aiOk);
  ok("Rage cast with 4 stomps", rageCast);
  ok("Morph landed in battle", morphs > 0, String(morphs));
  ok("Timidity hides in battle", dodges > 0, String(dodges));
  ok("Provoke landed in battle", provoked > 0, String(provoked));
}

sec("[5] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, k, installed } = await match([unit(290, 20000), unit(220, 30000)], [weak(220, 20000)]);
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no damage hook", E.KIT.damageHook!(sk(k, "290_03").ir) === null);
  ok("BASE: compiled Morph kept", (sk(k, "290_03").ir.controlRefs ?? []).length === 1);
  ok("BASE: no hide handler", !b.bus.hasHandler("betting:290:hide:" + k.id));
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26c: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
