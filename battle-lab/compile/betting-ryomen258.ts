// compile/betting-ryomen258.ts — 两面佛 (SSR 258, Global "Ryomen") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 258_01..258_03 (+ upgrade lines), buffs 2582_1 雷之怒目 / 2583_1 风之怒目 (-10%
// DEF / ATK at level 1) / 2584_1 风怒状态 / 2585_1 风袭状态 ("回合后造成间接伤害"), tips_2 基础概率, tips_5 间接伤害; vdlonmyoji
// hero/258.json (same text, no awakened skill line); KB AI row 258. kamigame.jp (JP server, read 2026-12-24): 両面仏 —
// same numbers; 間接ダメージ — the damage-over-time state "is always applied, not affected by effect hit / effect RES",
// also lands on debuff-immune targets, and Wind Assault damages "at the end of the turn".
// Before this module both faces struck together on every cast at level-1 ratios (100% + 25% + an immediate 125%
// indirect hit; ultimate 3 x (44% + 11% + 55%)), the wind states were inert, Glaring Eyes (a passive) did nothing.
//   Each attack rolls one face (50% Thunder, 50% Wind):
//   风雷两生 (258_01) · Thunder 125% ATK, or Wind 32% ATK + Wind Fury: 157% ATK indirect at the end of the target's turn.
//   怒目 (258_02, passive, sealed by passive suppression) · every hit: Thunder 100% base chance of -16% DEF, Wind 100%
//        base chance of -16% ATK, 2 of the target's turns (effect hit / RES contest). L5: a Thunder hit on an enemy
//        with less ATK than him pushes it back 8%; wind indirect damage on an enemy with less DEF than him gives him
//        8% action bar.
//   神罪连击 (258_03, 3 onibi) · 3 waves on all enemies, one face per wave: Thunder 55% ATK, or Wind 15% ATK + Wind
//        Assault: 69% ATK indirect at the end of the target's turn.
//   AI   · KB row 258 (ultimate whenever affordable; basic below 20% HP first) compiled correctly, kept.
// Readings (unverified — listed in the coverage note):
//   · Both faces have the same chance; the ultimate rolls once per wave, not per target.
//   · Every wind wave leaves its own Wind Assault: the layers add up, one 69% tick each (user ruling 2026-12-30). Wind Fury
//     (basic) is refreshed; both states tick.
//   · Glaring Eyes lands after the hit (later waves profit); push / bar gain once per hit / per tick, current ATK / DEF.
//   · The ticks use his current ATK and go on after his death (the bar gain needs him alive).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, ensureGlobalHandler, applyContested, entityById, passiveSuppressed,
  shiftBar, untargetableInBetting, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker } from "./betting-scope.ts";

export type Face = "THUNDER" | "WIND";

export const RYOMEN = Object.freeze({
  thunderChance: 0.5,
  basicThunder: 125, basicWind: 32, basicTick: 157,
  ultThunder: 55, ultWind: 15, ultTick: 69, ultHits: 3,
  tickTurns: 1,
  glareChance: 1, glareCut: 0.16, glareTurns: 2,
  push: 0.08, pull: 0.08,
});
export const THUNDER_EYE_ID = "bet:2582_1", WIND_EYE_ID = "bet:2583_1";
export const FURY_ID = "bet:2584_1", ASSAULT_ID = "bet:2585_1";
const PASSIVE = "怒目";

const debuffDef = (id: string, name: string, desc: string): StatusDef => markDef({
  id, name, category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN", dispellable: true, removable: true,
  desc: "【减益、状态】" + desc,
}, StatusBook);
const thunderEyeDef = () => debuffDef(THUNDER_EYE_ID, "雷之怒目", "降低16%防御。");
const windEyeDef = () => debuffDef(WIND_EYE_ID, "风之怒目", "降低16%攻击。");
const furyDef = () => debuffDef(FURY_ID, "风怒状态", "回合后造成两面佛攻击157%的间接伤害。");
const assaultDef = () => debuffDef(ASSAULT_ID, "风袭状态", "回合后造成两面佛攻击69%的间接伤害。");

/** One attack skill: face ratios, tick state and number of waves. */
interface Attack { readonly thunder: number; readonly wind: number; readonly hits: number; readonly all: boolean; readonly state: () => StatusDef }
const ATTACKS: Readonly<Record<string, Attack>> = Object.freeze({
  "258_01": { thunder: RYOMEN.basicThunder, wind: RYOMEN.basicWind, hits: 1, all: false, state: furyDef },
  "258_03": { thunder: RYOMEN.ultThunder, wind: RYOMEN.ultWind, hits: RYOMEN.ultHits, all: true, state: assaultDef },
});
const TICKS: ReadonlyMap<string, number> = new Map([[FURY_ID, RYOMEN.basicTick], [ASSAULT_ID, RYOMEN.ultTick]]);

export const isRyomen = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "258_02") && !!skillById(e, "258_03");

// ───────────────────────── attacks ─────────────────────────

function rollFace(battle: any): Face {
  battle.rng.expect("ryomen258:face");
  return battle.rng.testHit(RYOMEN.thunderChance) ? "THUNDER" : "WIND";
}

/** The indirect-damage state of a wind hit: always lands (no chance written, kamigame). Wind Assault adds a layer, Wind Fury is refreshed. */
function applyWindState(battle: any, r: Entity, v: Entity, def: StatusDef, skill: string): void {
  if (!v.alive) return;
  v.addStatus(def, r.id, 1, RYOMEN.tickTurns, [], def.id === ASSAULT_ID ? null : 1);
  battle.trace.push({ t: "STATUS_APPLY", src: r.id, dst: v.id, status: def.id, name: def.name, category: def.category, duration: RYOMEN.tickTurns, ref: "buff_" + def.id.slice(4), known: true, skill });
}

/** 怒目: the debuff of the face, then (Thunder, L5) the push of an enemy with less ATK. */
async function glare(battle: any, r: Entity, v: Entity, face: Face): Promise<void> {
  if (!v.alive || !r.alive || !isRyomen(r) || passiveSuppressed(r)) return;
  const thunder = face === "THUNDER";
  const def = thunder ? thunderEyeDef() : windEyeDef();
  const turns = RYOMEN.glareTurns + (inOwnTurn(battle, v) ? 1 : 0);
  // addStatus appends the effects it receives: a refresh keeps the single -16%.
  const held = v.statuses.some(s => s.def.id === def.id && s.sourceId === r.id);
  await applyContested(battle, r, v, def, RYOMEN.glareChance, turns,
    held ? [] : [{ prop: thunder ? "def" : "atk", value: -RYOMEN.glareCut, mode: "ADD_RATE" }],
    { skill: PASSIVE, ref: thunder ? "buff_2582_1" : "buff_2583_1" });
  if (thunder && v.teamId !== r.teamId && v.prop("atk") < r.prop("atk")) shiftBar(battle, v, -RYOMEN.push, PASSIVE);
}

async function strike(battle: any, r: Entity, v: Entity, face: Face, a: Attack, x: any): Promise<void> {
  const ratio = (face === "THUNDER" ? a.thunder : a.wind) / 100;
  await battle.damage(r, v, r.prop("atk") * ratio, DamageType.NORMAL, 1, x.lifesteal ?? null);
  if (face === "WIND") applyWindState(battle, r, v, a.state(), x.name);
  await glare(battle, r, v, face);
}

function damageHook(x: any): Hook | null {
  const a = ATTACKS[String(x?.id)];
  if (!bettingActive() || !a) return null;
  return {
    kind: "RYOMEN_FACES",
    run: async (battle, r, hurt, primary) => {
      const foes = a.all ? (battle.enemiesOf(r.teamId) as Entity[]).filter(v => !untargetableInBetting(v)) : primary ? [primary] : [];
      for (const v of foes) if (!hurt.includes(v)) hurt.push(v);
      for (let h = 1; h <= a.hits; h++) {
        if (!r.alive || !foes.some(v => v.alive)) return;
        const face = rollFace(battle);
        battle.trace.push({ t: "PASSIVE_PROC", actor: r.id, skill: x.name, effect: (face === "THUNDER" ? "雷神" : "风神") + "攻击（第" + h + "次）", face });
        await battle.withinResolution({ id: "HIT:" + x.name + "#" + h, type: "HIT" }, async () => {
          for (const v of foes) if (v.alive && r.alive) await strike(battle, r, v, face, a, x);
        });
      }
    },
  };
}

// ───────────────────────── wind states ─────────────────────────

/** End of the bearer's own turn: every layer of the wind states deals its indirect damage; L5 bar gain on lower-DEF enemies. */
async function tickWinds(battle: any, v: Entity): Promise<void> {
  const layers = v.statuses.filter(s => TICKS.has(s.def.id)).flatMap(s => Array.from({ length: s.stacks }, () => s));
  for (const st of layers) {
    const r = entityById(battle, st.sourceId);
    if (!r || !v.alive) continue;
    const lowerDef = v.teamId !== r.teamId && v.prop("def") < r.prop("def");
    const res = await dealDamage(battle, {
      source: r, target: v, base: r.prop("atk") * TICKS.get(st.def.id)! / 100, rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "258",
    });
    if (lowerDef && res.final > 0 && r.alive && !passiveSuppressed(r)) shiftBar(battle, r, RYOMEN.pull, PASSIVE);
  }
}

// ───────────────────────── install ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isRyomen);
  if (!units.length) return [];
  installTurnTracker(battle);
  // Global: the states stay on their bearers after his death and while his passive is sealed.
  ensureGlobalHandler(battle, "betting:258:winds", EV.TURN_END, async (ctx: any) => {
    if (ctx?.actor?.alive && (ctx.type === "NORMAL" || ctx.type === "NEW_TURN")) await tickWinds(battle, ctx.actor);
  });
  return units.map(r => ({ entityId: r.id, mechanic: "50/50 face per attack · 风雷两生: Thunder 125% or Wind 32% + 157% indirect at the target's turn end · 神罪连击 3 waves on all: Thunder 55% or Wind 15% + 69% indirect per wind wave · 怒目: -16% DEF / -16% ATK 2 turns, Thunder pushes lower-ATK enemies 8%, wind indirect on lower-DEF enemies +8% bar" }));
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "258_01": { note: "风雷两生: one random face per attack, run by betting-ryomen258.ts damageHook (compiled: both faces plus an immediate indirect hit at level 1; inert 2584_1 slot removed). Slots carry the L5 numbers",
      patch: { damage: [{ ratio: RYOMEN.basicThunder, type: "NORMAL", base: "atk" }, { ratio: RYOMEN.basicWind, type: "NORMAL", base: "atk" }, { ratio: RYOMEN.basicTick, type: "INDIRECT", base: "atk" }], statusRefConditionOnly: [0] } },
    "258_02": { note: "怒目: rolled after each hit by betting-ryomen258.ts at L5 numbers (compiled level-1 slots made condition-only)", patch: { statusRefConditionOnly: [0, 1] } },
    "258_03": { note: "神罪连击: 3 waves with one random face each, run by betting-ryomen258.ts damageHook (compiled: both faces plus an immediate indirect hit on every wave at level 1; inert 2585_1 slot removed). Slots carry the L5 numbers",
      patch: { damage: [{ ratio: RYOMEN.ultThunder, type: "NORMAL", base: "atk" }, { ratio: RYOMEN.ultWind, type: "NORMAL", base: "atk" }, { ratio: RYOMEN.ultTick, type: "INDIRECT", base: "atk" }], statusRefConditionOnly: [0] } },
  }),
  damageHook,
  install,
};
