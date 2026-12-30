// tests/betting-confusion.ts — Confusion (tips_103), MAX (betting) mode: a Confused unit basic-attacks a random unit of the
// field, allies included, and every unit's basic attack really lands on the ally it is aimed at.
// Run: node battle-lab/tests/betting-confusion.ts
import { setSkillLevelMode } from "../compile/max-level.ts";
import { assembleGuessingMatch } from "../soul/guessing-match.ts";
import { BETTING_AI_RULES, BETTING_KIT_SKILLS } from "../compile/betting-coverage.ts";
import { bearerTurnControl } from "../compile/betting-fengyang.ts";

let pass = 0, fail = 0;
const ok = (name: string, isOk: boolean, info = ""): void => { isOk ? pass++ : fail++; console.log(`  ${isOk ? "PASS" : "FAIL"} ${name}  ${info}`); };
setSkillLevelMode("MAX");
const unit = (shikigamiId: number) => ({ name: "u" + shikigamiId, shikigamiId, soulIds: [] as number[],
  stats: { atk: 3000, hp: 300000, def: 400, spd: 100, cri: 0, crid: 150, efh: 0, efr: 0 } });
async function match(id: number, seed = 3) {
  const { battle: b } = await assembleGuessingMatch({ _meta: { title: "confusion" }, red: [unit(id), unit(202)], blue: [unit(202), unit(202)] } as any,
    { seed, traceLevel: "FULL" }) as any;
  await b.runStartup();
  return { b, a: b.teams[0].members[0], ally: b.teams[0].members[1], foes: b.teams[1].members };
}
const confuse = async (b: any, src: any, e: any): Promise<void> => { e.addStatus(bearerTurnControl("confuse"), src.id, 1, 3, [], 1); await b.drainEvents(); };
const hits = (b: any, from: number, src: number): number[] => b.trace.slice(from).filter((t: any) => t.t === "DAMAGE" && t.src === src).map((t: any) => t.dst);

{
  const seen = new Set<number>();
  let selfHits = 0;
  const { b, a, ally, foes } = await match(202);
  for (let i = 0; i < 40; i++) {
    await confuse(b, foes[0], a);
    const from = b.trace.length;
    await b.runPseudoTurn(a, "NORMAL");
    for (const id of hits(b, from, a.id)) { seen.add(id); if (id === a.id) selfHits++; }
  }
  ok("hits its ally and both enemies, never itself", seen.has(ally.id) && foes.every((f: any) => seen.has(f.id)) && selfHits === 0, [...seen].join(","));
}
{
  const { b, a, foes } = await match(202);
  a.addStatus(bearerTurnControl("taunt"), foes[1].id, 1, 3, [], 1);
  await confuse(b, foes[0], a);
  const from = b.trace.length;
  await b.runPseudoTurn(a, "NORMAL");
  ok("a taunt chooses the target instead", !b.trace.slice(from).some((t: any) => t.t === "PASSIVE_PROC" && t.skill === "混乱"));
}
{
  /** The basic attack deals no direct damage: 576 none at all, 311 leaves a damage-over-time mark. */
  const NO_DAMAGE = new Set([576, 311]);
  /** Every control on 562 becomes her ice sleep: she is never Confused. */
  const NEVER_CONFUSED = new Set([562]);
  /** Own turns to wait for the units that start asleep, in another form or with a locked basic attack. */
  const MAX_WAIT = 8;
  const ids = [...new Set([...Object.keys(BETTING_KIT_SKILLS).map(k => Number(k.split("_")[0])), ...Object.keys(BETTING_AI_RULES).map(Number)])];
  const off: string[] = [];
  for (const id of ids.filter(i => !NO_DAMAGE.has(i) && !NEVER_CONFUSED.has(i))) {
    const { b, a, ally, foes } = await match(id);
    let dst: number[] = [];
    for (let turn = 0; turn <= MAX_WAIT; turn++) {
      await confuse(b, foes[0], a);
      const from = b.trace.length;
      await b.runPseudoTurn(a, "PSEUDO_TURN", { skill: a.skills.find((s: any) => Number(s.cost) === 0), target: ally });
      await b.drainEvents();
      dst = hits(b, from, a.id);
      if (!b.trace.slice(from).some((t: any) => t.t === "ACTION_PREVENTED" || t.t === "SKILL_LOCKED")) break;
      await b.runPseudoTurn(a, "NORMAL");
      // 383 waits for other units: lift what still stops it.
      if (turn === MAX_WAIT - 1) for (const st of [...a.statuses]) if (st.def.preventsAction) a.expireStatus(st);
    }
    if (!dst.includes(ally.id)) off.push(`${id}→${[...new Set(dst)].join("/") || "nobody"}`);
  }
  ok(`${ids.length} units: a basic attack aimed at an ally hits it`, off.length === 0, off.join(" "));
}
console.log(`betting-confusion: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
