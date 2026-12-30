// tests/betting-disarm.ts — disarm rule (betting-disarm.ts) in a battle without Kujaku-Myoo, MAX (betting) mode:
//   no basic attack (own turn, taunted, counterattack, direct execute, onibi-short fallback), onibi skills stay castable,
//   the dispel penalty, and BASE mode unchanged.
// Run: node battle-lab/tests/betting-disarm.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { StatusBook } = await import(R + "kernel/status.ts");
const { gainOrbs, drainOrbs } = await import(R + "compile/betting-shared.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) pass++; else fail++; console.log((c ? "  PASS " : "  FAIL ") + n + (x ? "  " + x : "")); };

const unit = (shikigamiId: number, hp: number) => ({
  name: "u" + shikigamiId, shikigamiId, stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0 }, soulIds: [] as number[],
});
async function match() {
  const A = await assembleGuessingMatch({ _meta: { title: "disarm" }, red: [unit(203, 900000), unit(251, 900000)], blue: [unit(205, 900000), unit(202, 900000)] } as any,
    { seed: 1, traceLevel: "FULL" });
  const b: any = A.battle;
  b.rules.damageFloat = 0;
  await b.runStartup();
  b.rng.next = () => 0.999;
  const a = b.teams[0].members[0], foe = b.teams[1].members[0];
  return { b, a, foe };
}
const basicOf = (e: any) => e.skills.find((s: any) => Number(s.cost) === 0);
const costly = (e: any) => e.skills.find((s: any) => Number(s.cost) > 0 && s.ir.damage.length > 0);
const disarm = (a: any, src: any) => a.addStatus(StatusBook.get("disarm"), src.id, 1, 9, [], 1);
const casts = (b: any, mark: number, id: number) => b.trace.slice(mark).filter((t: any) => t.t === "SKILL_CAST" && t.actor === id);
const dealt = (b: any, mark: number, src: number) => b.trace.slice(mark).filter((t: any) => t.t === "DAMAGE" && t.src === src).reduce((s: number, t: any) => s + t.breakdown.final, 0);
const setOrbs = (b: any, e: any, n: number) => { drainOrbs(b, e, e.teamId, 99, "test"); if (n > 0) gainOrbs(b, e, e.teamId, n, "test"); };

setSkillLevelMode("MAX");
{
  const { b, a, foe } = await match();
  b.skillSelector = (_b: any, e: any) => basicOf(e);
  let mk = b.trace.length;
  await b.runTurnInner(a, "NORMAL"); await b.drainEvents();
  ok("control: basic lands without disarm", casts(b, mk, a.id).length > 0);
  disarm(a, foe);
  mk = b.trace.length;
  await b.runTurnInner(a, "NORMAL"); await b.drainEvents();
  ok("own turn: basic chosen, action lost", casts(b, mk, a.id).length === 0);
  mk = b.trace.length;
  await b.counterAttack(a, foe.id); await b.drainEvents();
  ok("no counterattack", casts(b, mk, a.id).length === 0);
  mk = b.trace.length;
  await basicOf(a).execute(b, a, foe); await b.drainEvents();
  ok("no assist / follow-up (direct execute)", casts(b, mk, a.id).length === 0);
  a.addStatus(StatusBook.get("taunt"), foe.id, 1, 9, [], 1);
  mk = b.trace.length;
  await b.runTurnInner(a, "NORMAL"); await b.drainEvents();
  ok("taunted: forced basic is lost too", casts(b, mk, a.id).length === 0);
}
{
  const { b, a, foe } = await match();
  const user = b.teams[0].members[1], skill = costly(user);
  disarm(user, foe);
  setOrbs(b, user, 8);
  let mk = b.trace.length;
  await b.runTurnInner(user, "NORMAL", { skill, target: foe }); await b.drainEvents();
  ok("onibi skill stays castable", casts(b, mk, user.id).some((t: any) => t.skill === skill.name) && dealt(b, mk, user.id) > 0);
  setOrbs(b, user, 0);
  mk = b.trace.length;
  await b.runTurnInner(user, "NORMAL", { skill, target: foe }); await b.drainEvents();
  ok("onibi short: the fallback basic is lost", !casts(b, mk, user.id).some((t: any) => t.skill === basicOf(user).name) && dealt(b, mk, user.id) === 0);
}
{
  const { b, a, foe } = await match();
  const hit = async () => { const m = b.trace.length; await b.runPseudoTurn(a, "PSEUDO_TURN", { skill: basicOf(a), target: foe }); await b.drainEvents(); return dealt(b, m, a.id); };
  const before = await hit();
  b.queueEvent("STATUS_REMOVE", { battle: b, entity: a, status: "disarm", name: "disarm", by: "DISPEL", src: a.id }, a.id, a.teamId);
  await b.drainEvents();
  const after = await hit();
  ok("dispelled disarm: basic x0.8", before > 0 && Math.abs(after / before - 0.8) < 1e-3, (after / before).toFixed(4));
}
setSkillLevelMode("BASE");
{
  const { b, a, foe } = await match();
  disarm(a, foe);
  const mk = b.trace.length;
  await basicOf(a).execute(b, a, foe);
  ok("BASE mode: rule off", casts(b, mk, a.id).length === 1);
}
console.log(`betting-disarm: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
