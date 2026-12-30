// compile/betting-aobouzu273.ts — 青坊主 (SR 273, Global "Aobouzu") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 273_01..273_03 (+ upgrade lines), buff 2732_1 佛光 Buddha Light, tips_11 唯一效果,
// tips_3 控制效果; data/kb/en-text.json (Global: Maha / Immeasurable / Zen Heart, same meaning); data/kb/ai.json row 273;
// vdlonmyoji hero/273.json (awakened line: Zen Heart doubled against summons — the KB text already has it; no sub-skills).
// Before this module: Buddha Light was an inert status put on him by each Zen Heart, so no effect RES at all; Zen Heart was
// a flat 199.8% (222% x 0.9, a fixed 1 layer) and summons took normal damage.
//   摩诃 Maha (273_01) · 125% ATK (L5), KB target rule (an enemy below 20% HP first): compiled, kept.
//   无量 Immeasurable (273_02, passive, sealed by passive suppression; one per side) · Buddha Light: 1 layer at battle
//        start, at least 1, at most 6; +1 whenever an ally (himself included) receives a control effect, -1 at turn end.
//        Each layer: +30% effect RES for himself, +15% for the other allies.
//   禅心 Zen Heart (273_03, 3 onibi) · 222% ATK (L5) on every enemy, -10% per Buddha Light layer, doubled against summons.
//   AI (KB) · Zen Heart whenever affordable, else Maha: compiled, kept (no ruleSkill / target here).
// Readings (unverified — listed in the coverage note):
//   · "回合结束时" = the end of his own turn (new turns included; counters and assists have no turn end).
//   · One layer per ally and per control received, whoever caused it; a resisted or immune control gives none, a control
//     that refreshes a running one gives one.
//   · The layer reduction is additive between layers (1 layer 90% … 6 layers 40% of 222%).
//   · The +15% also covers allied summons (the text excludes nobody), and lasts only while he is alive. Passive suppression
//     stops the gain and the loss of layers, not the effect RES of the mark he already carries.
// Not modelled: nothing PvP-relevant.
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, ensureGlobalHandler, isControlDef, isSummonUnit, markDef, registerOwnerHandler, setStackedStatus,
  skillById, stacksOn, targetableFoes,
} from "./betting-shared.ts";

export const AOBOUZU = Object.freeze({
  minLayers: 1, maxLayers: 6, resSelf: 0.3, resAlly: 0.15,
  zenRatio: 222, damagePerLayer: 0.1, summonFactor: 2,
});
export const LIGHT_ID = "2732_1", LIGHT_ALLY_ID = "bet:2732_1_ally";
const PASSIVE_ID = "273_02", ZEN_ID = "273_03";
const PASSIVE = "无量";

const lightDef = (): StatusDef => markDef({ id: LIGHT_ID, name: "佛光", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "【增益、印记】每层使自身提升30%效果抵抗，其他友方提升15%效果抵抗。（betting: 273）" }, StatusBook);
const allyDef = (): StatusDef => markDef({ id: LIGHT_ALLY_ID, name: "佛光·友方", category: StatusCategory.BUFF_MARK, durationPolicy: "GLOBAL",
  desc: "青坊主的佛光：每层使其他友方提升15%效果抵抗。（betting: 273）" }, StatusBook);

export const isAobouzu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, PASSIVE_ID) && !!skillById(e, ZEN_ID);
export const layersOf = (a: Entity): number => stacksOn(a, LIGHT_ID, a.id);

/** Damage factor of Zen Heart against `v` with `layers` Buddha Light. Exported for the tests. */
export const zenFactor = (layers: number, isSummon: boolean): number =>
  Math.max(0, 1 - AOBOUZU.damagePerLayer * layers) * (isSummon ? AOBOUZU.summonFactor : 1);

// ───────────────────────── 无量 / 佛光 ─────────────────────────

/** Brings the effect RES of every ally (summons and revived units included) in line with his layers. */
function syncAllies(battle: any, a: Entity): void {
  const layers = a.alive ? layersOf(a) : 0;
  for (const m of battle.teams[a.teamId].aliveAll() as Entity[]) {
    if (m.id === a.id || stacksOn(m, LIGHT_ALLY_ID, a.id) === layers) continue;
    setStackedStatus(m, allyDef(), layers, AOBOUZU.maxLayers, a.id, [{ prop: "efr", value: AOBOUZU.resAlly, mode: "FIXED" }]);
  }
}

function setLayers(battle: any, a: Entity, n: number, reason: string): void {
  if (!a.alive) return;
  const before = layersOf(a), next = Math.max(AOBOUZU.minLayers, Math.min(AOBOUZU.maxLayers, n));
  if (next !== before) {
    setStackedStatus(a, lightDef(), next, AOBOUZU.maxLayers, a.id, [{ prop: "efr", value: AOBOUZU.resSelf, mode: "FIXED" }]);
    battle.trace.push(next > before
      ? { t: "STATUS_APPLY", src: a.id, dst: a.id, status: LIGHT_ID, name: "佛光", category: StatusCategory.BUFF_MARK, duration: null, stacks: next, cap: AOBOUZU.maxLayers, ref: LIGHT_ID, known: true, skill: PASSIVE, reason }
      : { t: "STATUS_EXPIRE", id: a.id, status: LIGHT_ID, name: "佛光", reason, left: next });
  }
  syncAllies(battle, a);
}

function onStatusAdded(battle: any, a: Entity, ctx: any): void {
  const e: Entity | undefined = ctx?.entity;
  if (!e || e.teamId !== a.teamId) return;
  const def = StatusBook.get(String(ctx.status ?? ""));
  if (def && isControlDef(def)) setLayers(battle, a, layersOf(a) + 1, "ALLY_CONTROLLED");
}

// ───────────────────────── 禅心 ─────────────────────────

function zenHeart(x: any): Hook {
  const ratio = Number(x.damage?.[0]?.ratioMax ?? AOBOUZU.zenRatio) / 100;
  return {
    kind: "AOBOUZU273_ZEN",
    run: async (battle, a, hurt) => {
      const layers = layersOf(a);   // the layers at the cast count for every target
      for (const v of targetableFoes(battle, a)) if (!hurt.includes(v)) hurt.push(v);
      await battle.withinResolution({ id: "HIT:" + x.name + "#1", type: "HIT" }, async () => {
        for (const v of hurt) {
          if (!v.alive) continue;
          await battle.damage(a, v, a.prop("atk") * ratio * zenFactor(layers, isSummonUnit(v)), DamageType.NORMAL, 1, x.lifesteal ?? null);
        }
      });
    },
  };
}

// ───────────────────────── installation ─────────────────────────

function install(battle: any, entities: Entity[]): Installed {
  if (!bettingActive()) return [];
  const units = entities.filter(isAobouzu);
  const owners = units.filter((a, i) => units.findIndex(u => u.teamId === a.teamId) === i);   // tips_11: one per side
  return owners.map(a => {
    const key = "betting:273:" + a.id + ":";
    // The starting layer and the "at least 1" floor (a revived Aobouzu gets it back).
    ensureGlobalHandler(battle, key + "start", EV.BATTLE_START, () => { setLayers(battle, a, layersOf(a), "BATTLE_START"); });
    ensureGlobalHandler(battle, key + "revive", EV.REVIVE, () => { setLayers(battle, a, layersOf(a), "REVIVE"); });
    // Summons that joined, allies that came back, his own death.
    for (const code of [EV.TURN_START, EV.SKILL_END, EV.ACTION_END, EV.DEATH]) {
      ensureGlobalHandler(battle, key + "sync:" + code, code, () => syncAllies(battle, a));
    }
    registerOwnerHandler(battle, key + "control", a.id, EV.STATUS_ADD, ctx => onStatusAdded(battle, a, ctx), "ALL");
    registerOwnerHandler(battle, key + "turn-end", a.id, EV.TURN_END, ctx => {
      if (ctx?.actor?.id === a.id) setLayers(battle, a, layersOf(a) - 1, "TURN_END");
    });
    return { entityId: a.id, mechanic: "佛光 1-6 layers (+1 per control received by an ally, -1 at his turn end): +30% / +15% effect RES each · 禅心 222% x (1 - 10% per layer), x2 on summons" };
  });
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    [PASSIVE_ID]: { note: "无量: Buddha Light runs in betting-aobouzu273.ts (compiled: three inert status slots)", patch: { statusRefConditionOnly: [0, 1, 2] } },
    [ZEN_ID]: {
      note: "禅心: real Buddha Light layers and the x2 on summons run in betting-aobouzu273.ts, so the full 222% replaces the fixed 199.8% (1 layer baked in); its Buddha Light reference is a factor, not a gain",
      patch: { statusRefConditionOnly: [0], damage: [{ ratio: 185, type: "NORMAL", base: "atk", ratioMax: AOBOUZU.zenRatio }] },
    },
  }),
  damageHook: x => (bettingActive() && x?.id === ZEN_ID ? zenHeart(x) : null),
  install,
};
