// compile/betting-karasu-tengu.ts — 鸦天狗 (R 218, Global "Karasu Tengu") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 218_01..218_03 (+ upgrade lines), tips_10 邀战 (Challenge: "the Challenged ally
// basic-attacks the same enemy target"), tips_1 解除 / tips_3 控制效果; data/kb/en-text.json (Global: Thrust of
// Justice / Feather Purge / Dance of the Crows); data/kb/ai.json row 218 (3技能 when ≥ 2 enemies remain or onibi > 5,
// else basic; 1技能 targets the highest HP ratio first — both compiled correctly, kept).
// Before this module: Thrust of Justice dealt its 100% (kept) but never Challenged, Dance of the Crows hit only the
// chosen enemy once (no per-enemy hits, no Challenge, no bonus), Feather Purge (a passive) did nothing.
//   正义之刺 Thrust of Justice (218_01) · 100% ATK (L4, compiled ratio); then 50% (L5) chance to Challenge the living
//        non-summon ally other than himself with the highest initial ATK: it basic-attacks the same target.
//   羽清 Feather Purge (218_02, passive, sealed by passive suppression) · another ally's basic attack (Challenge and
//        counter basics included) → his action bar +5%. His turn start: 100% (L3) dispel / remove 1 control on
//        himself; L5 also 1 control on 1 random other ally carrying one. L4: when Thrust of Justice / Dance of the
//        Crows Challenges an ally, all its controls are dispelled / removed first. Frostbite (neither dispellable
//        nor removable) is never cleansed. Compiled bar pull / purge slots removed (patch).
//   群鸦乱舞 Dance of the Crows (218_03, 3 onibi) · every living enemy once, in HP-ratio order (lowest first, order
//        fixed at the cast), 143% ATK (L4) × (1 + 20% per non-summon enemy fewer than at the battle start, max +100%);
//        after each hit on a surviving enemy, 50% (L5) chance to Challenge the living non-summon ally (himself
//        included) with the highest initial ATK against that enemy.
// Readings (unverified — listed in the coverage note):
//   · "友方普攻时，增加5%行动条" moves HIS bar (same wording as 215_02, whose Global text says "own"; 218's Global
//     text says "their"); his own basic attacks do not count.
//   · "初始攻击" = the battle-start panel ATK (entity base ATK); ties → team order. Dance of the Crows does not exclude
//     himself (the text drops "除自身外" there): if he has the highest initial ATK he basic-attacks too.
//   · The Dance bonus is re-read at every hit (a kill during the cast raises the later hits); summons do not count.
//   · A Challenged ally still unable to act after the L4 cleanse (e.g. Frostbite) does not attack.
//   · The L5 extra cleanse picks among the other allies carrying a cleansable control (none → nothing).
// Not modelled: an onibi-short fallback basic counting as "Thrust of Justice" is the engine's (it runs 218_01).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, TurnType } from "../kernel/types.ts";
import { isActionPrevented } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, registerOwnerHandler, shiftBar, controlsOn, noteValue, setNote,
  untargetableInBetting, isVictim } from "./betting-shared.ts";

export const KARASU = Object.freeze({ thrustRatio: 100, danceRatio: 143, challenge: 0.5, barPull: 0.05, cleanseChance: 1,
  bonusPer: 0.2, bonusCap: 1 });
const N_START = "karasu218:enemies=";

export const isKarasuTengu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "218_02") && !!skillById(e, "218_03");

const isBasic = (sk: any): boolean => !!sk && Number(sk.cost) === 0 && /_01$/.test(String(sk.ir?.id ?? ""));
const initialAtk = (e: Entity): number => Number((e as any).base?.atk ?? e.prop("atk"));
const enemyShikigami = (battle: any, k: Entity): Entity[] =>
  (battle.teams[k.teamId === 0 ? 1 : 0].members as Entity[]).filter(e => !isSummonUnit(e));
const cleansable = (e: Entity): any[] => controlsOn(e).filter((s: any) => s.def.dispellable || s.def.removable);

/** Dispel / remove up to `max` controls (oldest first) on `e`; Frostbite stays. */
function cleanse(battle: any, k: Entity, e: Entity, max: number, skill: string): number {
  let n = 0;
  for (const st of cleansable(e)) {
    if (n >= max || !e.expireStatus(st)) continue;
    n++;
    const by = st.def.dispellable ? "DISPEL" : "REMOVE";
    battle.trace.push({ t: "STATUS_REMOVE", id: e.id, status: st.def.id, name: st.def.name, by, side: "ALLY", what: "CONTROL", src: k.id, skill });
    battle.queueEvent(EV.STATUS_REMOVE, { battle, entity: e, status: st.def.id, name: st.def.name, by, side: "ALLY", what: "CONTROL", src: k.id, skill }, e.id, e.teamId);
  }
  return n;
}

/** Living non-summon ally with the highest initial ATK (team order on ties). */
function strongestAlly(battle: any, k: Entity, withSelf: boolean): Entity | null {
  let best: Entity | null = null;
  for (const a of battle.teams[k.teamId].members as Entity[]) {
    if (!a.alive || isSummonUnit(a) || (!withSelf && a.id === k.id)) continue;
    if (!best || initialAtk(a) > initialAtk(best)) best = a;
  }
  return best;
}

/** 50% Challenge: the chosen ally (L4: controls cleansed first) basic-attacks `target`. */
async function challenge(battle: any, k: Entity, target: Entity, withSelf: boolean, skill: string): Promise<void> {
  if (!target.alive || !k.alive || untargetableInBetting(target)) return;
  const ally = strongestAlly(battle, k, withSelf);
  if (!ally) return;
  battle.rng.expect("karasu218_challenge");
  if (!battle.rng.testHit(KARASU.challenge)) return;
  cleanse(battle, k, ally, Infinity, "羽清·L4");
  const basic = ally.skills.find((s: any) => Number(s.cost) === 0);
  if (!basic || isActionPrevented(ally.statusDefs())) return;
  battle.trace.push({ t: "CHALLENGE", src: k.id, actor: ally.id, target: target.id, skill });
  await battle.runPseudoTurn(ally, TurnType.PSEUDO_TURN, { skill: basic, target });
}

const hitOnce = (battle: any, k: Entity, v: Entity, ratio: number, mul: number, id: string) =>
  battle.withinResolution({ id, type: "HIT" }, () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, mul, null));

function thrust(x: any): Hook {
  const name = x.name ?? "正义之刺";
  return {
    kind: "KARASU218_THRUST",
    run: async (battle, k, hurt, primary) => {
      const v = primary?.alive && isVictim(k, primary) ? primary : (battle.enemiesOf(k.teamId) as Entity[]).find(e => e.alive);
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      await hitOnce(battle, k, v, Number(x.damage?.[0]?.ratioMax ?? KARASU.thrustRatio) / 100, 1, "HIT:" + name + "#1");
      if (isKarasuTengu(k)) await challenge(battle, k, v, false, name);
    },
  };
}

/** Dance of the Crows multiplier: +20% per non-summon enemy fewer than at the battle start (max +100%). */
export function danceMul(battle: any, k: Entity): number {
  const start = Number(noteValue(k, N_START) ?? enemyShikigami(battle, k).length);
  const alive = enemyShikigami(battle, k).filter(e => e.alive).length;
  return 1 + Math.min(KARASU.bonusCap, KARASU.bonusPer * Math.max(0, start - alive));
}

function dance(x: any): Hook {
  const name = x.name ?? "群鸦乱舞";
  return {
    kind: "KARASU218_DANCE",
    run: async (battle, k, hurt) => {
      const ratio = Number(x.damage?.[0]?.ratioMax ?? KARASU.danceRatio) / 100;
      const order = (battle.enemiesOf(k.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e))
        .map((e, i) => ({ e, i, r: e.hp / Math.max(1, e.maxHp) })).sort((a, b) => a.r - b.r || a.i - b.i).map(o => o.e);
      let h = 0;
      for (const v of order) {
        if (!k.alive) return;
        if (!v.alive) continue;
        if (!hurt.includes(v)) hurt.push(v);
        await hitOnce(battle, k, v, ratio, danceMul(battle, k), "HIT:" + name + "#" + (++h));
        if (isKarasuTengu(k)) await challenge(battle, k, v, true, name);
      }
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === "218_01") return thrust(x);
  if (x?.id === "218_03") return dance(x);
  return null;
}

/** Turn start: 1 control on himself, L5 1 control on a random other ally carrying one. */
function turnStart(battle: any, k: Entity, ctx: any): void {
  if (!bettingActive() || ctx?.actor?.id !== k.id || !k.alive) return;
  battle.rng.expect("karasu218_cleanse");
  if (battle.rng.testHit(KARASU.cleanseChance)) cleanse(battle, k, k, 1, "羽清");
  const pool = (battle.teams[k.teamId].members as Entity[]).filter(a => a.alive && a.id !== k.id && cleansable(a).length > 0);
  if (!pool.length) return;
  battle.rng.expect("karasu218_cleanse_ally");
  cleanse(battle, k, battle.rng.pick(pool), 1, "羽清·L5");
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const k of entities.filter(isKarasuTengu)) {
    if (noteValue(k, N_START) === null) setNote(k, N_START, enemyShikigami(battle, k).length);
    registerOwnerHandler(battle, "betting:218:turn-start:" + k.id, k.id, EV.TURN_START, (ctx: any) => turnStart(battle, k, ctx), "SELF");
    registerOwnerHandler(battle, "betting:218:ally-basic:" + k.id, k.id, EV.SKILL_START, (ctx: any) => {
      const a: Entity | undefined = ctx?.actor;
      if (!bettingActive() || !a || a.id === k.id || a.teamId !== k.teamId || !k.alive || !isBasic(ctx?.skill)) return;
      shiftBar(battle, k, KARASU.barPull, "羽清");
    }, "ALL");
    out.push({ entityId: k.id, mechanic: "羽清 ally basic +5% bar, turn-start cleanse self + L5 random ally, L4 cleanse on Challenge · 正义之刺 50% Challenge · 群鸦乱舞 every enemy 143% ×(1+20%/fallen) + 50% Challenge per hit" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "218_02": { note: "羽清: the ally-basic bar pull and the turn-start cleanses run from betting-karasu-tengu.ts (compiled slots of the passive removed)", patch: { timeline: [], purge: [] } },
  }),
  damageHook,
  install,
};
