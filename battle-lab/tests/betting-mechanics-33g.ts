// tests/betting-mechanics-33g.ts — pool kit 天剑韧心鬼切 343 Onikiri Reforged (betting-onikiri-reforged343.ts), MAX (betting) mode:
//   wiring + IR patches, damage reduction, action bar per enemy turn, block (silence, +20% damage, cap 5), Heart Sword / Shadow Slash
//   (control immunity, bar lock, no counter / assist, removal rules), clone attacks, Peril, lethal rule, unique effect, AI, full battle;
//   BASE: nothing.
// Run: node battle-lab/tests/betting-mechanics-33g.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusCategory, EV } = await import(R + "kernel/types.ts");
const { StatusBook, findImmuneStatus } = await import(R + "kernel/status.ts");
const { dealDamage } = await import(R + "kernel/damage.ts");
const { POOL_KITS } = await import(R + "compile/betting-pool.ts");
const { bettingKitSkillOf } = await import(R + "compile/betting-coverage.ts");
const { bettingCostOf } = await import(R + "compile/betting-mechanics.ts");
const { markDef, gainOrbs, drainOrbs, shiftBar } = await import(R + "compile/betting-shared.ts");
const M = await import(R + "compile/betting-onikiri-reforged343.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) { pass++; console.log("  PASS " + n + (x ? "  " + x : "")); } else { fail++; console.log("  FAIL " + n + "  " + x); } };
const sec = (s: string) => console.log("\n" + s);
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

setSkillLevelMode("MAX");
const unit = (shikigamiId: number, hp: number, extra: any = {}, soulIds: number[] = []) => ({
  name: "u" + shikigamiId, shikigamiId,
  stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0, ...extra }, soulIds,
});
async function match(red: any[], blue: any[], seed = 1, startup = true) {
  const A = await assembleGuessingMatch({ _meta: { title: "t33g" }, red, blue } as any, { seed, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  const installed = M.KIT.install!(b, b.allEntities());
  if (startup) await b.runStartup();
  return { b, installed, o: b.teams[0].members.find((e: any) => M.isReforged(e)), foes: b.teams[1].members as any[], allies: b.teams[0].members as any[] };
}
const RED = (extra: any = {}) => [unit(343, 60000, { efh: 10000, ...extra }), unit(200, 30000), unit(203, 30000)];
const FOES = (extra: any = {}) => [unit(203, 900000, { atk: 1, spd: 50, ...extra }), unit(205, 800000, { atk: 1, spd: 50, ...extra }), unit(200, 700000, { atk: 1, spd: 50, ...extra })];
const sk = (e: any, id: string) => e.skills.find((s: any) => s.ir?.id === id);
const basicOf = (e: any) => e.skills.find((s: any) => /_01$/.test(s.ir?.id ?? ""));
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };
/** One action with a forced skill (a real turn when type is NORMAL). */
const act = async (b: any, e: any, skill: any, target: any, type = "NORMAL") => {
  const mark = b.trace.length;
  await b.runPseudoTurn(e, type, { skill, target });
  await b.drainEvents();
  return (b.trace as any[]).slice(mark);
};
const hitsOn = (tr: any[], src: any, dst: any) => tr.filter((t: any) => t.t === "DAMAGE" && t.src === src.id && t.dst === dst.id);
const pct = (t: any, o: any) => Math.round(t.breakdown.base / o.prop("atk") * 1000) / 10;
const pos = (b: any, e: any) => b.timeline.get(e.id).pos as number;
const setPos = (b: any, e: any, p: number) => { b.timeline.get(e.id).pos = p; };
const { GOAL } = await import(R + "kernel/timeline.ts");
const barOf = (b: any, e: any) => pos(b, e) / GOAL;

sec("[0] Wiring");
{
  ok("kit listed in POOL_KITS", POOL_KITS.includes(M.KIT));
  ok("coverage declares all three skills", ["343_01", "343_02", "343_03"].every(id => bettingKitSkillOf(id)?.module === "betting-onikiri-reforged343.ts"));
  const { b, o, installed } = await match(RED(), FOES());
  ok("installed once", installed.length === 1 && installed[0].entityId === o.id);
  const n = b.bus.handlers.length, d = b.bus.dispatch;
  ok("install idempotent", M.KIT.install!(b, b.allEntities()).length === 1 && b.bus.handlers.length === n && b.bus.dispatch === d);
  ok("343_03 costs 3 outside Heart Sword", bettingCostOf(b, o, sk(o, "343_03")) === 3, String(bettingCostOf(b, o, sk(o, "343_03"))));
  ok("343_02: no compiled bar change / silence", sk(o, "343_02").ir.timeline.length === 0 && sk(o, "343_02").ir.controlRefs.length === 0);
}

sec("[1] -30% damage taken; +10% bar per enemy turn until the first Heart Sword");
{
  const { b, o, foes, allies } = await match(RED(), FOES());
  const r = await dealDamage(b, { source: foes[0], target: o, base: 1000, rate: 1, type: "TRUE" });
  ok("1000 true damage => 700", near(r.final, 700), String(r.final));
  const f = await dealDamage(b, { source: foes[0], target: o, base: 1000, rate: 1, type: "FIXED" });
  ok("fixed damage is not reduced", near(f.final, 1000));
  setPos(b, o, 0);
  await act(b, foes[0], basicOf(foes[0]), allies[1]);
  ok("enemy turn: +10%", near(barOf(b, o), 0.1), String(barOf(b, o)));
  await act(b, foes[0], basicOf(foes[0]), allies[1], "PSEUDO_TURN");
  ok("a pseudo turn is no turn", near(barOf(b, o), 0.1));
  setPos(b, o, 0);
  await b.runTurn(allies[1], "NORMAL");
  ok("allied turn: nothing", barOf(b, o) === 0);
  await act(b, o, sk(o, "343_02"), foes[0]);
  setPos(b, o, 0);
  await act(b, foes[1], basicOf(foes[1]), allies[1]);
  ok("after the first Heart Sword: no more turn-end gain", barOf(b, o) === 0);
}

sec("[2] Block: 80% of basic attacks, silence 1 turn, +10% bar, +20% damage each (max 5)");
{
  const { b, o, foes } = await match(RED(), FOES());
  let blocked = 0, silenced = 0;
  for (let i = 0; i < 200; i++) {
    foes[0].statuses.filter((s: any) => s.def.id === "silence").forEach((s: any) => foes[0].expireStatus(s));
    const hp = o.hp = o.maxHp;
    setPos(b, o, 0);
    const tr = await act(b, foes[0], basicOf(foes[0]), o, "PSEUDO_TURN");
    const isBlock = tr.some((t: any) => t.t === "BLOCK" && t.id === o.id);
    if (!isBlock) continue;
    blocked++;
    if (foes[0].hasStatus("silence")) silenced++;
    if (blocked === 1) {
      ok("no damage, +10% bar, 1 stack", o.hp === hp && near(barOf(b, o), 0.1) && M.blockStacks(o) === 1 && near(o.prop("dmgDealtB"), 0.2), `${barOf(b, o)}/${o.prop("dmgDealtB")}`);
    }
  }
  ok("about 80% of 200", blocked > 140 && blocked < 178, String(blocked));
  ok("the attacker is silenced each time", silenced === blocked);
  ok("cap 5: +100% damage", M.blockStacks(o) === 5 && near(o.prop("dmgDealtB"), 1));
  const stun = StatusBook.get("stun") ?? [...StatusBook.values()].find((d: any) => d.preventsAction && !d.immuneTo);
  o.addStatus(stun, foes[1].id, 1, 99);
  let c = 0;
  for (let i = 0; i < 20; i++) { o.hp = o.maxHp; c += (await act(b, foes[0], basicOf(foes[0]), o, "PSEUDO_TURN")).filter((t: any) => t.t === "BLOCK").length; }
  ok("no block while unable to act", c === 0);
}
{
  const { b, o, foes } = await match(RED(), FOES(), 3);
  let turns = -1;
  for (let i = 0; i < 20 && turns < 0; i++) {
    await b.runTurn(foes[0], "NORMAL");   // only target choice is free: aim by hand below
    foes[0].statuses.filter((s: any) => s.def.id === "silence").forEach((s: any) => foes[0].expireStatus(s));
    const tr = await act(b, foes[0], basicOf(foes[0]), o, "NORMAL");
    if (tr.some((t: any) => t.t === "BLOCK")) turns = foes[0].statuses.find((s: any) => s.def.id === "silence")?.remaining ?? 0;
  }
  ok("silence given in the attacker's own turn still covers its next turn", turns === 1, String(turns));
}

sec("[3] 真剑·韧心: Heart Sword, Shadow Slash, +40% bar, one mark");
{
  const { b, o, foes } = await match(RED(), FOES());
  setPos(b, o, 0);
  await act(b, o, sk(o, "343_02"), foes[1], "ACTION_ONLY");
  ok("Heart Sword and Shadow Slash up, +40% bar", M.inHeartSword(o) && M.markedFoe(b, o)?.id === foes[1].id && near(barOf(b, o), 0.4), String(barOf(b, o)));
  ok("immune to control", !!findImmuneStatus(o, StatusBook.get("silence")!, true));
  setPos(b, foes[1], 0);
  shiftBar(b, foes[1], 0.5, "test");
  ok("the marked enemy's bar cannot be changed", pos(b, foes[1]) === 0);
  ok("343_03 costs 1", bettingCostOf(b, o, sk(o, "343_03")) === 1);
  ok("neither Onikiri nor the marked enemy counterattacks", !(await b.counterAttack(o, foes[0].id)) && !(await b.counterAttack(foes[1], o.id)) && await b.counterAttack(foes[0], o.id));
  const tr = await act(b, foes[1], basicOf(foes[1]), o, "PSEUDO_TURN");
  ok("a forced out-of-turn basic (assist / challenge) of the marked enemy does nothing", !tr.some((t: any) => t.t === "SKILL_CAST" || t.t === "DAMAGE"));
  await act(b, o, sk(o, "343_02"), foes[2], "ACTION_ONLY");
  ok("one mark: it moves", M.markedFoe(b, o)?.id === foes[2].id && !foes[1].hasStatus(M.SLASH_ID));
}

sec("[4] Removal: own turn ends count 3, five basics, a basic of the marked enemy, deaths");
{
  const { b, o, foes } = await match(RED(), FOES());
  await act(b, o, sk(o, "343_02"), foes[0]);
  ok("cast turn end: 3 of 5", M.slashCount(o) === 3 && !!M.markedFoe(b, o), String(M.slashCount(o)));
  await act(b, o, sk(o, "343_01"), foes[1]);
  ok("next own turn end: 5 => mark gone, Heart Sword still up", !M.markedFoe(b, o) && M.inHeartSword(o));
  setOrbs(b, o, 0);
  const mark = b.trace.length;
  await b.runTurn(o, "NORMAL");
  ok("next turn start: Heart Sword gone, then 真剑·韧心 again", (b.trace as any[]).slice(mark).some(t => t.t === "STATUS_EXPIRE" && t.status === M.HEART_ID) && M.inHeartSword(o) && !!M.markedFoe(b, o));

  const two = await match(RED(), FOES());
  await act(two.b, two.o, sk(two.o, "343_02"), two.foes[0], "ACTION_ONLY");
  for (let i = 0; i < 4; i++) await act(two.b, two.foes[1], basicOf(two.foes[1]), two.o, "PSEUDO_TURN");
  ok("4 basics (blocked or not): still marked", M.slashCount(two.o) === 4 && !!M.markedFoe(two.b, two.o), String(M.slashCount(two.o)));
  await act(two.b, two.foes[1], basicOf(two.foes[1]), two.o, "PSEUDO_TURN");
  ok("5th basic: gone", !M.markedFoe(two.b, two.o));
  await act(two.b, two.o, sk(two.o, "343_02"), two.foes[0], "ACTION_ONLY");
  await act(two.b, two.foes[0], basicOf(two.foes[0]), two.o);
  ok("one basic of the marked enemy in its own turn: gone", !M.markedFoe(two.b, two.o));
  await act(two.b, two.o, sk(two.o, "343_02"), two.foes[0], "ACTION_ONLY");
  await two.b.damage(two.foes[1], two.o, 1e9, "TRUE"); await two.b.damage(two.foes[1], two.o, 1e9, "TRUE");
  ok("Onikiri defeated: no mark left", two.o.dead && two.foes.every((f: any) => !f.hasStatus(M.SLASH_ID)));
}

sec("[5] Clone: same attack on the marked enemy, own turn only, no souls");
{
  const { b, o, foes } = await match(RED(), FOES({ def: 0 }));
  await act(b, o, sk(o, "343_02"), foes[1], "ACTION_ONLY");
  const basic = await act(b, o, sk(o, "343_01"), foes[0]);
  ok("basic 125% + clone 125% on the marked enemy", hitsOn(basic, o, foes[0]).map(t => pct(t, o)).join() === "125" && hitsOn(basic, o, foes[1]).map(t => pct(t, o)).join() === "125");
  setOrbs(b, o, 8);
  setPos(b, o, 0);
  await act(b, o, sk(o, "343_02"), foes[1], "ACTION_ONLY");
  setPos(b, o, 0);
  const ult = await act(b, o, sk(o, "343_03"), foes[1]);
  ok("天剑·断恶斩 302% twice on a marked target, 1 onibi, +40% bar", hitsOn(ult, o, foes[1]).map(t => pct(t, o)).join() === "302,302" && b.teams[0].orbs.current === 7 && near(barOf(b, o), 0.4),
    hitsOn(ult, o, foes[1]).map(t => pct(t, o)).join() + " orbs " + b.teams[0].orbs.current + " bar " + barOf(b, o));
  await act(b, o, sk(o, "343_02"), foes[1], "ACTION_ONLY");
  const out = await act(b, o, sk(o, "343_01"), foes[0], "ACTION_ONLY");
  ok("out of the own turn: no clone attack", hitsOn(out, o, foes[1]).length === 0);
  // The clone carries no soul effects (kamigame): a soul handler of Onikiri sees only the body's hit.
  let seen = 0;
  b.bus.register({ id: "t33g:soul", ownerId: o.id, code: EV.AFTER_DAMAGE, range: "SELF", priority: 0, passive: true, source: "SOUL", fn: async () => { seen++; } });
  await act(b, o, sk(o, "343_01"), foes[0]);
  ok("soul effects: body hit only", seen === 1, String(seen));
}
{
  const { b, o, foes } = await match(RED(), [unit(200, 900000, { atk: 1 }), ...FOES().slice(0, 2)]);
  await act(b, o, sk(o, "343_02"), foes[0], "ACTION_ONLY");
  const skill = foes[0].skills.find((s: any) => /_03$/.test(s.ir.id));
  setOrbs(b, foes[0], 8);
  const tr = await act(b, foes[0], skill, o);
  ok("the marked enemy uses a skill: 302% x 0.7 on it, Peril", hitsOn(tr, o, foes[0]).map(t => pct(t, o)).join() === "211.4" && M.perilOn(foes[0]) === 3, hitsOn(tr, o, foes[0]).map(t => pct(t, o)).join() + " / " + M.perilOn(foes[0]));
  setOrbs(b, foes[0], 0);
  await act(b, o, sk(o, "343_02"), foes[0], "ACTION_ONLY");
  const short = await act(b, foes[0], skill, foes[0].teamId === 1 ? o : foes[1]);
  ok("onibi-short fallback to the basic is not a skill", hitsOn(short, o, foes[0]).length === 0);
}

sec("[6] Peril: numbers, 3 direct hits pierce shields / sharing / own souls and passives, 1 bearer");
{
  const { b, o, foes, allies } = await match(RED(), FOES());
  setOrbs(b, o, 8);
  await act(b, o, sk(o, "343_03"), foes[0], "ACTION_ONLY");
  const v = foes[0];
  ok("applied after the hit: 3 left, -75% healing, -20 SPD, -20% DEF", M.perilOn(v) === 3 && near(v.prop("healDown"), 0.75) && near(v.prop("spd"), 30) && near(v.prop("def"), 320), `${M.perilOn(v)} ${v.prop("healDown")} ${v.prop("spd")} ${v.prop("def")}`);
  const seen: string[] = [];
  const reg = (id: string, source: any) => b.bus.register({ id, ownerId: v.id, code: EV.AFTER_DAMAGE, range: "ALL", priority: 0, passive: true, source, fn: async (c: any) => { if (c.input.target.id === v.id) seen.push(id); } });
  reg("p", "PASSIVE"); reg("s", "SOUL");
  let shared: boolean | null = null;
  b.bus.register({ id: "t33g:share", ownerId: 0, code: EV.BEFORE_DAMAGE, range: "ALL", priority: 0, passive: false, fn: async (c: any) => { if (c.input.target.id === v.id) shared = c.result.canBeShared; } });
  v.addShield({ value: 1e6, sourceId: v.id });
  const hp = v.hp;
  await b.damage(allies[1], v, 1000, "NORMAL");
  ok("an ally's hit: shield untouched, HP hit, not shared, own soul and passive silent, 2 left", v.shields[0].value === 1e6 && v.hp < hp && shared === false && seen.length === 0 && M.perilOn(v) === 2, `${v.shields[0].value} ${v.hp < hp} ${shared} ${seen}`);
  await dealDamage(b, { source: o, target: v, base: 10, rate: 1, type: "TRUE", skillTag: "soul:test" });
  ok("soul damage uses nothing and hits the shield", M.perilOn(v) === 2 && v.shields[0].value < 1e6);
  await b.damage(allies[1], v, 10, "NORMAL"); await b.damage(allies[1], v, 10, "NORMAL");
  ok("gone after 3, stats back", M.perilOn(v) === 0 && near(v.prop("def"), 400) && near(v.prop("healDown"), 0));
  seen.length = 0;
  await b.damage(allies[1], v, 10, "NORMAL");
  ok("4th hit: normal again", seen.length === 2 && (shared as any) === true);
  setOrbs(b, o, 8);
  await act(b, o, sk(o, "343_03"), foes[0], "ACTION_ONLY");
  ok("applied again once gone", M.perilOn(foes[0]) === 3);
  await act(b, o, sk(o, "343_03"), foes[1], "ACTION_ONLY");
  ok("at most 1 enemy", M.perilOn(foes[0]) === 0 && M.perilOn(foes[1]) === 3);
  const res = await match(RED({ efh: 0 }), FOES({ efr: 1000000 }));
  setOrbs(res.b, res.o, 8);
  await act(res.b, res.o, sk(res.o, "343_03"), res.foes[0], "ACTION_ONLY");
  ok("effect RES can stop it", M.perilOn(res.foes[0]) === 0);
}

sec("[7] Lethal damage: skill 2 on the source, 50% HP, +30% bar, +100% crit RES, once per battle");
{
  const { b, o, foes } = await match(RED(), FOES());
  setPos(b, o, 0);
  await b.damage(foes[2], o, 1e9, "NORMAL"); await b.drainEvents();
  ok("alive at 50%", o.alive && near(o.hp, o.maxHp / 2, 1), o.hp + "/" + o.maxHp);
  ok("mark on the source, Heart Sword, +70% bar, crit RES 100%", M.markedFoe(b, o)?.id === foes[2].id && M.inHeartSword(o) && near(barOf(b, o), 0.7) && near(o.prop("critRes"), 1), barOf(b, o) + " " + o.prop("critRes"));
  await b.runTurn(o, "NORMAL");
  ok("crit RES gone after the own turn", near(o.prop("critRes"), 0));
  await b.damage(foes[2], o, 1e9, "NORMAL");
  ok("second lethal hit kills", o.dead);
}

sec("[8] Passive suppression, unique effect");
{
  const seal = markDef({ id: "t33g:seal", name: "压制", category: StatusCategory.DEBUFF_STATE, suppressPassive: true, dispellable: true, removable: true, desc: "test seal" } as any, StatusBook);
  const { b, o, foes } = await match(RED(), FOES());
  o.addStatus(seal, foes[1].id, 1, 99, [], 1);
  const r = await dealDamage(b, { source: foes[0], target: o, base: 1000, rate: 1, type: "TRUE" });
  let c = 0;
  for (let i = 0; i < 20; i++) c += (await act(b, foes[0], basicOf(foes[0]), o, "PSEUDO_TURN")).filter((t: any) => t.t === "BLOCK").length;
  await b.damage(foes[0], o, 1e9, "NORMAL");
  ok("sealed: no reduction, no block, no lethal rule", near(r.final, 1000) && c === 0 && o.dead);
  const two = await match([unit(343, 60000), unit(343, 60000), unit(200, 30000)], [unit(343, 60000), ...FOES().slice(0, 2)]);
  const [a, z] = two.b.teams[0].members, enemy = two.b.teams[1].members[0];
  const ra = await dealDamage(two.b, { source: two.foes[1], target: a, base: 1000, rate: 1, type: "TRUE" });
  const rz = await dealDamage(two.b, { source: two.foes[1], target: z, base: 1000, rate: 1, type: "TRUE" });
  const re = await dealDamage(two.b, { source: a, target: enemy, base: 1000, rate: 1, type: "TRUE" });
  ok("only the first copy of a side has skill 2; the other side has its own", near(ra.final, 700) && near(rz.final, 1000) && near(re.final, 700));
  ok("the second copy never picks skill 2", M.KIT.gate!(two.b, z, sk(z, "343_02")) !== null && M.KIT.gate!(two.b, a, sk(a, "343_02")) === null);
}

sec("[9] AI and full battle");
{
  const own = (b: any, o: any, from = 0) => (b.trace as any[]).slice(from).filter(x => x.t === "AI_DECISION" && x.actor === o.id);
  const { b, o, foes } = await match(RED(), FOES());
  foes[2].hp = foes[2].maxHp * 0.5;
  setOrbs(b, o, 4);
  let m = b.trace.length;
  await b.runTurn(o, "NORMAL");
  ok("no mark => 真剑·韧心 on the lowest HP ratio", own(b, o, m)[0]?.chosen === "真剑·韧心" && M.markedFoe(b, o)?.id === foes[2].id);
  foes[1].hp = foes[1].maxHp * 0.15;
  m = b.trace.length;
  await b.runTurn(o, "NORMAL");
  ok("mark up => 天剑·断恶斩 on the enemy below 20% HP, clone on the marked one", own(b, o, m)[0]?.chosen === "天剑·断恶斩" && hitsOn(b.trace.slice(m), o, foes[1]).length === 1 && hitsOn(b.trace.slice(m), o, foes[2]).length === 1);
  const picks = new Set<number>();
  foes.forEach(f => { f.hp = f.maxHp; });
  for (let i = 0; i < 40; i++) picks.add(M.KIT.target!(o, sk(o, "343_03").ir, foes)!.target.id);
  ok("nobody below 20%: random (duel note)", picks.size === 3);
  await act(b, o, sk(o, "343_02"), foes[0], "ACTION_ONLY");
  setOrbs(b, o, 0);
  m = b.trace.length;
  await b.runTurn(o, "NORMAL");
  ok("mark up, no onibi => basic", own(b, o, m)[0]?.chosen === "无剑");

  for (const seed of [3, 4, 5]) {
    const g = await match([unit(343, 14000, { spd: 130, cri: 70, crid: 220 }), unit(200, 14000), unit(203, 14000)], [unit(203, 14000), unit(205, 14000), unit(200, 14000)], seed, false);
    await g.b.run();
    const used = new Set(own(g.b, g.o).map(x => x.chosen));
    ok(`seed ${seed}: battle ends, skills 2 and 3 used`, g.b.winner !== null && used.has("真剑·韧心") && used.has("天剑·断恶斩"), [...used].join() + " winner " + g.b.winner);
    ok(`seed ${seed}: no compiled (inert) mark applied`, !(g.b.trace as any[]).some(x => x.t === "STATUS_APPLY" && /^343[345]_1$/.test(String(x.status))));
  }
}

sec("[10] BASE mode: nothing answers");
{
  setSkillLevelMode("BASE");
  const { b, o, installed } = await match(RED(), FOES());
  ok("BASE: nothing installed", installed.length === 0 && !b.bus.handlers.some((h: any) => String(h.id).startsWith("betting:343:")));
  ok("BASE: hooks inert", M.KIT.damageHook!(sk(o, "343_03").ir) === null && M.KIT.ruleSkill!(b, o, () => 0) === null && M.KIT.target!(o, sk(o, "343_03").ir, b.teams[1].members) === null && M.KIT.cost!(b, o, sk(o, "343_03"), 3) === 3);
  setSkillLevelMode("MAX");
}

console.log(`\nbetting-mechanics-33g: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
