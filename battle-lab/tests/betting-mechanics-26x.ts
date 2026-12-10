// tests/betting-mechanics-26x.ts — pool kit 跳跳妹妹 226 Kyonshi Imoto (betting-kyonshi-imoto.ts), MAX (betting) mode:
//   Woof Woof, Charge (Tomato 100% HP / 80% ATK / 100% SPD, Fury 100% on the lowest-HP-ratio enemy, L3 dispel), Follow My
//   Lead while Tomato is on the field (+1 Grow Up Fast, 2 x 125% of Tomato's ATK), Brute Force (occupy + 100% heal, no
//   revive), Tomato targetable / killable, Bad Guys Go Away (2 x 63% + L5 Challenge), I Won't Play Anymore (30% Lolita
//   Justice, revive while Tomato is on the field with a growing cooldown), Tomato's own turns, compiled KB AI, full
//   battle; BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-26x.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { EV, DamageType, StatusCategory } = await import(R + "kernel/types.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { markDef } = await import(R + "compile/betting-shared.ts");
const { bettingKitSkillOf, bettingAiRuleOf } = await import(R + "compile/betting-coverage.ts");
const E = await import(R + "compile/betting-kyonshi-imoto.ts");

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
const IMO = (extra: any = {}) => unit(226, 30000, extra);
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t26x" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = E.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  const k = b.teams[0].members.find((e: any) => E.isKyonshiImoto(e));
  return { b, k, installed, foes: b.teams[1].members as any[], team: b.teams[0].members as any[] };
}
const since = (b: any, mark: number) => (b.trace as any[]).slice(mark);
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const dispatch = async (b: any, code: string, ctx: any, owner: any) => {
  await b.bus.dispatch(code, ctx, owner.id, owner.teamId, (id: number) => b.teamOf(id));
  await b.drainEvents();
};
async function cast(b: any, k: any, id: string, target: any, orbs = 8) {
  const s = sk(k, id);
  b.teams[k.teamId].orbs.orb = orbs;
  const mk = b.trace.length;
  await b.withinResolution({ id: "SKILL:" + s.name, type: "SKILL" }, () => s.execute(b, k, target));
  await dispatch(b, EV.SKILL_END, { battle: b, actor: k, skill: s, target, type: "NORMAL" }, k);
  return since(b, mk);
}
const turnStart = (b: any, a: any) => dispatch(b, EV.TURN_START, { battle: b, actor: a, type: "NORMAL", turn: b.turn }, a);
const turnEnd = (b: any, a: any) => dispatch(b, EV.TURN_END, { battle: b, actor: a, type: "NORMAL" }, a);
const dmgRows = (tr: any[], src: number) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src);
/** Forces the Lolita Justice roll and records the chance asked. */
function forceLolita(b: any, land: boolean | null): { probs: number[] } {
  const seen = { probs: [] as number[] };
  const oHit = (b.rng.__testHit ??= b.rng.testHit.bind(b.rng));
  b.rng.testHit = (p: number) => {
    if (b.rng.pending !== "kyonshi226:lolita") return oHit(p);
    seen.probs.push(p);
    if (land === null) return oHit(p);
    b.rng.pending = null;
    return land;
  };
  return seen;
}
const lj = (e: any) => e.statuses.find((s: any) => s.def.id === E.LJ_ID);
async function kill(b: any, src: any, dst: any) {
  await dealDamage(b, { source: src, target: dst, base: 1e9, rate: 1, type: DamageType.NORMAL });
  await b.drainEvents();
}
const FOES = () => [unit(243, 30000), unit(237, 30000), unit(201, 30000)];

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(E.KIT));
  ok("coverage declares all three skills", ["226_01", "226_02", "226_03"].every(id => bettingKitSkillOf(id)?.module === "betting-kyonshi-imoto.ts"));
  ok("no hand-written AI rule (compiled KB row: no dog ⇒ summon, dog ⇒ Follow My Lead)", bettingAiRuleOf(226) === null);
  const { b, k, installed } = await match([IMO(), unit(243, 30000)], FOES());
  ok("installed once for Kyonshi Imoto", installed.length === 1 && installed[0].entityId === k.id);
  E.KIT.install!(b, b.allEntities());
  ok("second install keeps the handlers (idempotent)", b.bus.hasHandler("betting:226:turn-end:" + k.id) && b.bus.hasHandler("betting:226:revive") && b.bus.hasHandler("betting:226:dog-turn"));
  ok("Bad Guys Go Away compiled 2 x 63% kept", sk(k, "226_01").ir.damage?.[0]?.ratioMax === 63 && sk(k, "226_01").ir.hits === 2);
  ok("Woof Woof, Charge costs 2 (compiled)", sk(k, "226_03").ir.orb?.cost === 2);
}

sec("[1] Woof Woof, Charge: Tomato + Fury on the lowest-HP-ratio enemy, gate");
{
  const { b, k, foes } = await match([IMO(), unit(243, 30000)], FOES());
  foes[1].hp = foes[1].maxHp * 0.5;
  foes[2].hp = foes[2].maxHp * 0.7;
  ok("gate: no Tomato ⇒ allowed", E.KIT.gate!(b, k, sk(k, "226_03")) === null);
  const tr = await cast(b, k, "226_03", foes[0]);
  const d = E.dogOf(b, k);
  ok("Tomato summoned", !!d && d.name === "番茄");
  ok("Tomato HP = 100% of her HP (L4)", d && d.maxHp === Math.round(k.base.hp), d && d.maxHp + " vs " + k.base.hp);
  ok("Tomato ATK = 80% of her ATK (L2)", d && near(d.base.atk, k.base.atk * 0.8, 0.001), d && d.base.atk + " vs " + k.base.atk);
  ok("Tomato SPD = 100% of hers", d && d.base.spd === k.base.spd);
  const fd = dmgRows(tr, d.id);
  ok("immediate Fury: one hit on the lowest-HP-ratio enemy", fd.length === 1 && fd[0].dst === foes[1].id, JSON.stringify(fd.map((r: any) => r.dst)));
  ok("Fury = 100% of Tomato's ATK (4024)", fd.length === 1 && near(fd[0].breakdown.base, d.base.atk * 1.0), String(fd[0]?.breakdown?.base));
  ok("she does not hit with Woof Woof, Charge", dmgRows(tr, k.id).length === 0);
  ok("gate: Tomato on the field ⇒ Follow My Lead allowed", E.KIT.gate!(b, k, sk(k, "226_03")) === null && E.KIT.gate!(b, k, sk(k, "226_03").ir) === null);
  const n0 = b.teams[0].summons.length;
  await E.KIT.afterCast!(b, k, { id: "226_03" });
  ok("re-cast with Tomato present: no second Tomato (Follow My Lead instead)", b.teams[0].summons.length === n0 && E.growthOf(d) === 1);
  ok("afterCast ignores the basic (onibi-short fallback summons nothing)", (await E.KIT.afterCast!(b, k, { id: "226_01" })) === false);
}
{
  const { b, k, team } = await match([IMO(), unit(243, 30000)], FOES());
  b.addSummon(team[1], { tipsId: "t26x", name: "other", hp: { prop: "hp", ratio: 0.1 }, inheritInitialStats: false, noAction: true, suppressSoul: true, suppressPassive: true, immuneTo: [], inherit: [], spdBonus: 0, onDefeatRevive: null, victoryRule: null, oncePerTarget: false, maxEntries: null, evidence: "test" }, { hasSkills: false });
  ok("gate: summon slot full ⇒ gated", /召唤位/.test(String(E.KIT.gate!(b, k, sk(k, "226_03")))));
  ok("gate also reads the skill IR", /召唤位/.test(String(E.KIT.gate!(b, k, sk(k, "226_03").ir))));
  ok("gate: other skills untouched", E.KIT.gate!(b, k, sk(k, "226_01")) === null);
}

sec("[2] Bad Guys Go Away + L5 Challenge, L3 dispel");
{
  const { b, k, foes } = await match([IMO(), unit(243, 30000)], FOES());
  let tr = await cast(b, k, "226_01", foes[2], 0);
  const own = dmgRows(tr, k.id);
  ok("no Tomato: 2 hits of 63% on the target", own.length === 2 && own.every((r: any) => r.dst === foes[2].id && near(r.breakdown.base, k.prop("atk") * 0.63)), String(own[0]?.breakdown?.base));
  ok("no Tomato: no Challenge", !tr.some((t: any) => t.t === "CHALLENGE"));
  const d = E.summonDog(b, k);
  const buff = markDef({ id: "t26x:buff", name: "buff", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true, desc: "test buff" }, StatusBook);
  const keep = markDef({ id: "t26x:keep", name: "keep", category: StatusCategory.BUFF_STATE, durationPolicy: "GLOBAL", dispellable: false, removable: false, desc: "test undispellable" }, StatusBook);
  foes[2].addStatus(buff, foes[2].id, 1, 3, [], 1);
  foes[2].addStatus(keep, foes[2].id, 1, 3, [], 1);
  tr = await cast(b, k, "226_01", foes[2], 0);
  ok("Tomato: still 2 hits of hers", dmgRows(tr, k.id).length === 2);
  ok("L5: Tomato Challenged after her hits", tr.some((t: any) => t.t === "CHALLENGE" && t.actor === d.id && t.target === foes[2].id));
  const fd = dmgRows(tr, d.id);
  ok("Challenge = Fury (100%) on the same target", fd.length === 1 && fd[0].dst === foes[2].id && near(fd[0].breakdown.base, d.base.atk * 1.0));
  const order = tr.filter((t: any) => t.t === "DAMAGE").map((t: any) => t.src);
  ok("Fury comes after her 2 hits", order.join() === [k.id, k.id, d.id].join(), order.join());
  ok("L3: the dispellable buff is dispelled", !foes[2].statuses.some((s: any) => s.def.id === "t26x:buff") && tr.some((t: any) => t.t === "DISPEL" && t.status === "t26x:buff"));
  ok("L3: undispellable buff kept", foes[2].statuses.some((s: any) => s.def.id === "t26x:keep"));
  tr = await cast(b, k, "226_01", foes[2], 0);
  ok("L3: only 1 buff per hit, nothing left ⇒ no dispel row", !tr.some((t: any) => t.t === "DISPEL"));
}

sec("[3] Tomato's own turn");
{
  const { b, k, foes } = await match([IMO(), unit(243, 30000)], FOES());
  const d = E.summonDog(b, k);
  foes[0].hp = foes[0].maxHp * 0.3;
  const mk = b.trace.length;
  await turnStart(b, d);
  const fd = dmgRows(since(b, mk), d.id);
  ok("Tomato's turn: Fury on the lowest-HP-ratio enemy", fd.length === 1 && fd[0].dst === foes[0].id, JSON.stringify(fd.map((r: any) => r.dst)));
  const mk2 = b.trace.length;
  await turnStart(b, k);
  ok("her turn start: Tomato does not act", dmgRows(since(b, mk2), d.id).length === 0);
}

sec("[3b] Follow My Lead (Tomato on the field)");
{
  const { b, k, foes } = await match([IMO(), unit(243, 30000)], FOES());
  const d = E.summonDog(b, k);
  const atk0 = d.prop("atk"), cri0 = d.prop("cri"), spd0 = d.prop("spd");
  foes[1].hp = foes[1].maxHp * 0.4;
  const tr = await cast(b, k, "226_03", foes[2]);
  ok("no second Tomato", b.teams[0].summons.filter((s: any) => s.alive).length === 1);
  ok("+1 Grow Up Fast on Tomato", E.growthOf(d) === 1 && d.statuses.some((s: any) => s.def.id === E.GROW_ID && s.def.category === StatusCategory.BUFF_MARK));
  ok("Grow Up Fast: +20% ATK, +20% crit, +10 SPD", near(d.prop("atk"), atk0 * 1.2) && near(d.prop("cri"), cri0 + 0.2, 0.001) && d.prop("spd") === spd0 + 10,
    [d.prop("atk") / atk0, d.prop("cri"), d.prop("spd") - spd0].join(" "));
  const fd = dmgRows(tr, d.id);
  ok("two Tomato hits: designated target, then the lowest-HP-ratio enemy", fd.length === 2 && fd[0].dst === foes[2].id && fd[1].dst === foes[1].id, JSON.stringify(fd.map((r: any) => r.dst)));
  ok("each 125% of Tomato's ATK (after the stack)", fd.every((r: any) => near(r.breakdown.base, d.prop("atk") * 1.25)), fd.map((r: any) => Math.round(r.breakdown.base)).join(","));
  ok("she does not hit (no Challenge)", dmgRows(tr, k.id).length === 0 && !tr.some((t: any) => t.t === "CHALLENGE"));
  for (let i = 0; i < 6; i++) await cast(b, k, "226_03", foes[0]);
  ok("Grow Up Fast capped at 5 stacks", E.growthOf(d) === 5 && near(d.prop("atk"), atk0 * 2), String(E.growthOf(d)));
}

sec("[3c] Brute Force + Tomato is targetable");
{
  const { b, k, foes } = await match([IMO(), unit(243, 30000)], FOES());
  await kill(b, k, foes[0]);
  ok("no Tomato: an enemy death does nothing", !foes[0].statuses.some((s: any) => s.def.id === E.OCCUPY_ID));
  const d = E.summonDog(b, k);
  ok("Tomato is an enemy target (after the shikigami)", b.enemiesOf(foes[1].teamId).includes(d) && b.enemiesOf(foes[1].teamId)[0] !== d);
  d.hp = d.maxHp * 0.3;
  await kill(b, k, foes[1]);
  ok("enemy dies ⇒ Tomato occupies it (revive blocked)", foes[1].statuses.some((s: any) => s.def.id === E.OCCUPY_ID && s.sourceId === d.id) && foes[1].reviveBlocked);
  ok("Brute Force: Tomato back to 100% HP", d.hp === d.maxHp, d.hp + "/" + d.maxHp);
  ok("occupied enemy cannot be revived", (await b.revive(foes[1], 1)) === false && !foes[1].alive);
  await kill(b, k, foes[2]);
  ok("a new occupation frees the previous one", !foes[1].statuses.some((s: any) => s.def.id === E.OCCUPY_ID) && foes[2].statuses.some((s: any) => s.def.id === E.OCCUPY_ID));
  await kill(b, foes[2], d);
  ok("Tomato can die", !d.alive && E.dogOf(b, k) === null);
  ok("Tomato dead ⇒ the occupied enemy is freed", !foes[2].statuses.some((s: any) => s.def.id === E.OCCUPY_ID) && !foes[2].reviveBlocked);
  ok("Tomato dead ⇒ the skill is the summon again (not gated)", E.KIT.gate!(b, k, sk(k, "226_03")) === null);
  await kill(b, foes[2], k);
  ok("Tomato dead ⇒ she is not revived", !k.alive && E.revivesOf(k) === 0);
}
{
  const { b, k, foes } = await match([IMO(), unit(243, 30000)], FOES());
  const d1 = E.summonDog(b, k);
  await kill(b, foes[0], d1);
  ok("Tomato's death does not end the battle", !d1.alive && b.checkVictory() === false && b.winner == null);
  const tr = await cast(b, k, "226_03", foes[0]);
  const d2 = E.dogOf(b, k);
  ok("re-summon after Tomato fell: a new Tomato with a new id", !!d2 && d2.id !== d1.id && tr.some((t: any) => t.t === "SUMMON_CREATE" && t.summon === d2.id));
}

sec("[4] I Won't Play Anymore: Lolita Justice");
{
  const { b, k, team, foes } = await match([IMO(), unit(243, 30000), unit(237, 30000)], FOES());
  const d = E.summonDog(b, k);
  const def0 = team.map((m: any) => m.prop("def"));
  let f = forceLolita(b, true);
  await turnEnd(b, foes[0]);
  ok("an enemy turn end: no roll", f.probs.length === 0);
  await turnEnd(b, team[1]);
  ok("an ally turn end: no roll", f.probs.length === 0);
  await turnEnd(b, k);
  ok("her turn end: rolled at 30%", f.probs.length === 1 && f.probs[0] === 0.3, JSON.stringify(f.probs));
  ok("every non-summon ally gets Lolita Justice", team.every((m: any) => !!lj(m)));
  ok("Tomato not included", !lj(d));
  ok("allies: 2 turns; herself 3 (ticks right after her TURN_END)", lj(team[1]).remaining === 2 && lj(team[2]).remaining === 2 && lj(k).remaining === 3, [lj(k).remaining, lj(team[1]).remaining].join());
  ok("+30% DEF", team.every((m: any, i: number) => near(m.prop("def"), def0[i] * 1.3)), team.map((m: any, i: number) => m.prop("def") + "/" + def0[i]).join(" "));
  ok("buff, dispellable", lj(k).def.category === StatusCategory.BUFF_STATE && lj(k).def.dispellable);
  await turnEnd(b, k);
  ok("re-applied: refreshed, not stacked", team.every((m: any) => m.statuses.filter((s: any) => s.def.id === E.LJ_ID).length === 1));
  for (const m of team) for (const st of [...m.statuses]) if (st.def.id === E.LJ_ID) m.expireStatus(st);
  f = forceLolita(b, false);
  await turnEnd(b, k);
  ok("roll fails: nothing", team.every((m: any) => !lj(m)) && f.probs.length === 1);
  const seal = markDef({ id: "t26x:seal", name: "seal", category: StatusCategory.DEBUFF_STATE, durationPolicy: "GLOBAL", suppressPassive: true, desc: "test seal" }, StatusBook);
  k.addStatus(seal, foes[0].id, 1, 5, [], 1);
  f = forceLolita(b, true);
  await turnEnd(b, k);
  ok("passive suppressed: no roll", f.probs.length === 0 && team.every((m: any) => !lj(m)));
}

sec("[5] I Won't Play Anymore: revive while Tomato is on the field");
{
  const { b, k, foes } = await match([IMO(), unit(243, 30000)], FOES());
  await kill(b, foes[0], k);
  ok("no Tomato: she stays dead", !k.alive && E.revivesOf(k) === 0);
}
{
  const { b, k, foes } = await match([IMO(), unit(243, 30000)], FOES());
  E.summonDog(b, k);
  await kill(b, foes[0], k);
  ok("Tomato on the field: revived at once", k.alive && !k.dead);
  ok("revived at 100% HP", k.hp === k.maxHp, k.hp + "/" + k.maxHp);
  ok("first revive: next cooldown 1", E.revivesOf(k) === 1 && E.reviveCdOf(k) === 1);
  await kill(b, foes[0], k);
  ok("cooldown 1 not elapsed: stays dead", !k.alive);
}
{
  const { b, k, foes } = await match([IMO(), unit(243, 30000)], FOES());
  E.summonDog(b, k);
  await kill(b, foes[0], k);
  forceLolita(b, false);
  await turnEnd(b, foes[0]);
  ok("an enemy turn end does not count", E.reviveCdOf(k) === 1);
  await turnEnd(b, k);
  ok("her turn end: cooldown 1 → 0", E.reviveCdOf(k) === 0);
  await kill(b, foes[0], k);
  ok("second revive", k.alive && E.revivesOf(k) === 2 && E.reviveCdOf(k) === 2);
  await turnEnd(b, k);
  await kill(b, foes[0], k);
  ok("cooldown 2: one turn is not enough", !k.alive);
}

sec("[6] AI (compiled KB row) + full battle");
{
  let finished = 0, summons = 0, follows = 0, castWithDog = 0, challenges = 0, dogTurns = 0, ljs = 0, revives = 0, dispels = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const { b, k } = await match([IMO({ spd: 130 }), unit(243, 30000), unit(237, 30000)], [unit(243, 30000), unit(237, 30000), unit(201, 30000), unit(262, 30000)], seed, false);
    await b.run();
    const tr = b.trace as any[];
    if (b.winner !== undefined && b.winner !== null) finished++;
    summons += tr.filter((t: any) => t.t === "SUMMON_CREATE" && t.tipsId === "226_tomato").length;
    const dec = tr.filter((t: any) => t.t === "AI_DECISION" && t.actor === k.id);
    follows += tr.filter((t: any) => t.t === "SUBCAST" && t.skill === "跟我学").length;
    void dec;
    const casts = tr.filter((t: any) => t.t === "SKILL_CAST" && t.actor === k.id && t.skill === "汪汪出击");
    castWithDog += Math.max(0, casts.length - tr.filter((t: any) => t.t === "SUMMON_CREATE" && t.tipsId === "226_tomato").length);
    challenges += tr.filter((t: any) => t.t === "CHALLENGE" && t.src === k.id).length;
    dogTurns += tr.filter((t: any) => t.t === "SUBCAST" && t.skill === "愤怒" && /番茄的回合/.test(t.clause)).length;
    ljs += tr.filter((t: any) => t.t === "STATUS_APPLY" && t.status === E.LJ_ID).length;
    revives += tr.filter((t: any) => t.t === "PASSIVE_PROC" && t.actor === k.id && t.skill === "不玩了啦").length;
    dispels += tr.filter((t: any) => t.t === "DISPEL" && t.skill === "汪汪出击").length;
  }
  ok("battles finish", finished === 4, String(finished));
  ok("Tomato summoned in every battle", summons >= 4, String(summons));
  ok("with Tomato on the field the AI casts Follow My Lead (没狗放狗，有狗技能)", castWithDog > 0 && follows > 0, castWithDog + " / " + follows);
  ok("L5 Challenges happen", challenges > 0, String(challenges));
  ok("Tomato acts on its own turns", dogTurns > 0, String(dogTurns));
  ok("Lolita Justice applied", ljs > 0, String(ljs));
  ok("revives happen", revives > 0, String(revives));
  ok("L3 dispels happen", dispels > 0, String(dispels));
}

sec("[7] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, installed } = await match([unit(226, 30000)], [unit(237, 20000)]);
  const k = b.teams[0].members[0];
  ok("BASE: nothing installed", installed.length === 0);
  ok("BASE: no handlers", !b.bus.hasHandler("betting:226:turn-end:" + k.id) && !b.bus.hasHandler("betting:226:revive"));
  ok("BASE: afterCast ignored", (await E.KIT.afterCast!(b, k, { id: "226_03" })) === false);
  ok("BASE: no damage hook", E.KIT.damageHook!({ id: "226_01" }) === null);
  ok("BASE: no gate", E.KIT.gate!(b, k, sk(k, "226_03")) === null);
  ok("BASE: no coverage entry", bettingKitSkillOf("226_02") === null);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-26x: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
