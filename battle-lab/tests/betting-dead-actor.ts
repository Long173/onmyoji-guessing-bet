// tests/betting-dead-actor.ts — a unit defeated at its own turn start does not act (kernel/battle.ts runTurnInner).
// Run: node battle-lab/tests/betting-dead-actor.ts
const R = new URL("../", import.meta.url).href;
const { setSkillLevelMode } = await import(R + "compile/max-level.ts");
const { assembleGuessingMatch } = await import(R + "soul/guessing-match.ts");
const { DamageType, EV } = await import(R + "kernel/types.ts");
const { ensureGlobalHandler } = await import(R + "compile/betting-shared.ts");

let pass = 0, fail = 0;
const ok = (n: string, c: boolean, x = "") => { if (c) pass++; else fail++; console.log((c ? "  PASS " : "  FAIL ") + n + (x ? "  " + x : "")); };
const unit = (id: number, hp = 20000) => ({ name: "u" + id, shikigamiId: id, stats: { atk: 3000, hp, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0 }, soulIds: [] as number[] });

setSkillLevelMode("MAX");
for (const lethal of [false, true]) {
  const { battle: b }: any = await assembleGuessingMatch({ _meta: { title: "dead" }, red: [unit(203), unit(205)], blue: [unit(205, 900000), unit(202, 900000)] } as any, { seed: 1, traceLevel: "FULL" });
  await b.runStartup();
  const a = b.teams[0].members[0], foe = b.teams[1].members[0];
  ensureGlobalHandler(b, "test:turn-start-damage", EV.TURN_START, async (ctx: any) => {
    if (lethal && ctx?.actor?.id === a.id) await b.damage(foe, a, 1e9, DamageType.INDIRECT, 1, null);
  });
  const mark = b.trace.length;
  await b.runTurnInner(a, "NORMAL"); await b.drainEvents();
  const casts = b.trace.slice(mark).filter((t: any) => t.t === "SKILL_CAST" && t.actor === a.id).length;
  if (lethal) ok("killed at turn start: no action", !a.alive && casts === 0, "alive " + a.alive + ", casts " + casts);
  else ok("control: acts normally", a.alive && casts > 0, "casts " + casts);
}
console.log(`betting-dead-actor: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
