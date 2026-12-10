// compile/betting-shiro-mujou.ts — 鬼使白 (SR 210, Global "Shiro Mujou") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 210_01..210_03 (+ upgrade lines), buffs 99_1 中毒 (Poison) / 2104_1 夺命 (Life
// Taker), tips_2 基础概率 / tips_5 间接伤害; data/kb/en-text.json (Global, same meaning); data/kb/ai.json row 210.
// Before this module the compiled IR ran Living Dead without its healing reduction, cast Soul Hunt as an immediate
// 100% indirect hit on every enemy plus a 50% bar shift (the on-death passive misread as a cast effect, no imps), and
// ran Shinigami's Death Claim as 3 × 32% plus an immediate 182% hit with unknown (inert) Poison / Life Taker statuses.
//   活死人 Living Dead (210_01) · 120% ATK (L5, compiled ratio) on the target, then 100% base chance (effect hit / RES
//        contest) of −40% healing received for 2 bearer turns (a recast refreshes it).
//   魂狩 Soul Hunt (210_02, 1 onibi) · passive (sealed by passive suppression): a non-summon enemy is defeated ⇒ +50%
//        bar. [Cast] a white imp at every defeated non-summon enemy's position (one per position): 30% (L5) of his
//        HP, 90% (L5) of his ATK; on its next action it sacrifices itself and deals 100% of its ATK as indirect
//        damage to every enemy. While an imp occupies the position, that enemy cannot be revived.
//   无常夺命 Shinigami's Death Claim (210_03, 3 onibi) · 3 × 32% ATK on every enemy, each hit 100% base chance of a
//        Lv.4 Poison for 1 bearer turn (−10% SPD; indirect damage taken counts as −40 DEF per Poison); then Life Taker
//        on every enemy for 2 (L5) bearer turns: at the end of each of the bearer's turns 182% (L4) of his ATK as
//        indirect damage.
//   AI (KB) · Shinigami's Death Claim whenever affordable, else Living Dead (compiled, kept — the KB rule never picks
//        Soul Hunt's cast); Living Dead target: below 20% HP first (compiled, kept).
// Readings (unverified — listed in the coverage note):
//   · Each Poison hit that lands is one more Poison (max 3 from one Shiro Mujou, refreshed by later hits); the DEF
//     reduction stacks per Poison ("multiple poisons stack in the calculation"), the −10% SPD is applied once.
//   · Healing reduction / Poison / Life Taker count the bearer's turns (+1 when landing in its own turn). Life Taker has
//     no written chance: contested by effect RES like every enemy debuff (betting resist policy); it ticks at the end
//     of the bearer's own turns (not pseudo turns) from his current ATK, also after his death.
//   · Imps: his base SPD, default bar position, no summon slot, no onibi gauge, no crit (summon panel); their damage
//     source is the imp. The occupied-position revive block lasts until the imp leaves (sacrifice or defeat).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import { removeSummon } from "../kernel/summon.ts";
import type { BettingKit, Hook, Installed } from "./betting-m7.ts";
import {
  bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, applyContested,
  stacksOn, shiftBar, entityById, untargetableInBetting, PERSIST, STATUS_TICK_TAG,
} from "./betting-shared.ts";
import { inOwnTurn } from "./betting-scope.ts";

export const SHIRO = Object.freeze({
  basicRatio: 120, healDown: 0.4, healDownP: 1, healDownTurns: 2,
  killBar: 0.5, impHp: 0.3, impAtk: 0.9, impRatio: 100,
  clawRatio: 32, clawHits: 3, poisonP: 1, poisonTurns: 1, poisonLevel: 4, poisonDefPerLevel: 10, poisonSpd: -0.1, poisonCap: 3,
  lifeTakerRatio: 182, lifeTakerTurns: 2,
});
export const HEALDOWN_ID = "bet:210_healdown", POISON_ID = "bet:210_poison", LIFE_TAKER_ID = "bet:2104_1", IMP_BLOCK_ID = "bet:210_imp_block";
export const IMP_NOTE = "shiro210:imp-for=";
const DEF_CONSTANT = 300;

const healDownDef = () => markDef({ id: HEALDOWN_ID, name: "减疗", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "活死人：受到的治疗效果降低40%，持续2回合。" } as any, StatusBook);
const poisonDef = () => markDef({ id: POISON_ID, name: "中毒", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】4级中毒：降低10%速度，受到间接伤害时，视同降低40点防御，多个中毒可叠加计算。" } as any, StatusBook);
const lifeTakerDef = () => markDef({ id: LIFE_TAKER_ID, name: "夺命", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】回合后造成鬼使白攻击182%的间接伤害。" } as any, StatusBook);
const impBlockDef = () => markDef({ id: IMP_BLOCK_ID, name: "小鬼占位", category: StatusCategory.DEBUFF_MARK, durationPolicy: "GLOBAL",
  blocksRevive: true, desc: "魂狩：被小鬼占位的敌方无法被复活。" } as any, StatusBook);

export const isShiroMujou = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "210_02") && !!skillById(e, "210_03");
export const isImp = (e: Entity): boolean => isSummonUnit(e) && (e.notes ?? []).some(n => n.startsWith(IMP_NOTE));
export const poisonsOn = (e: Entity): number => e.statuses.filter(s => s.def.id === POISON_ID).reduce((n, s) => n + (s.stacks ?? 1), 0);

const livingEnemies = (battle: any, k: Entity): Entity[] =>
  (battle.enemiesOf(k.teamId) as Entity[]).filter(e => e.alive && !untargetableInBetting(e));
const turnsFor = (battle: any, v: Entity, n: number): number => (inOwnTurn(battle, v) ? n + 1 : n);

/** Contested debuff that never doubles its effects: a re-application only refreshes / adds stacks. */
async function applyOnce(battle: any, k: Entity, v: Entity, def: any, p: number | null, turns: number,
                         effects: Array<{ prop: string; value: number; mode: "FIXED" | "ADD_RATE" }>, skill: string, cap = 1): Promise<boolean> {
  const had = v.statuses.some(s => s.def.id === def.id && s.sourceId === k.id);
  return applyContested(battle, k, v, def, p, turnsFor(battle, v, turns), had ? [] : effects, { skill, ref: def.id, cap });
}

// ───────────────────────── Living Dead ─────────────────────────

function livingDead(x: any): Hook {
  const name = x.name ?? "活死人";
  return {
    kind: "SHIRO210_LIVING_DEAD",
    run: async (battle, k, hurt, primary) => {
      const ratio = Number(x.damage?.[0]?.ratioMax ?? x.damage?.[0]?.ratio ?? SHIRO.basicRatio) / 100;
      const v = primary?.alive && primary.teamId !== k.teamId ? primary : livingEnemies(battle, k)[0];
      if (!v) return;
      if (!hurt.includes(v)) hurt.push(v);
      await battle.withinResolution({ id: "HIT:" + name + "#1", type: "HIT" },
        () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null));
      if (isShiroMujou(k) && v.alive && k.alive) {
        await applyOnce(battle, k, v, healDownDef(), SHIRO.healDownP, SHIRO.healDownTurns, [{ prop: "healDown", value: SHIRO.healDown, mode: "FIXED" }], name);
      }
    },
  };
}

// ───────────────────────── Shinigami's Death Claim ─────────────────────────

function deathClaim(x: any): Hook {
  const name = x.name ?? "无常夺命";
  return {
    kind: "SHIRO210_DEATH_CLAIM",
    run: async (battle, k, hurt) => {
      const ratio = Number(x.damage?.[0]?.ratio ?? SHIRO.clawRatio) / 100;
      const mine = isShiroMujou(k);
      for (let h = 1; h <= SHIRO.clawHits && k.alive; h++) {
        for (const v of livingEnemies(battle, k)) {
          if (!hurt.includes(v)) hurt.push(v);
          await battle.withinResolution({ id: "HIT:" + name + "#" + h, type: "HIT" },
            () => battle.damage(k, v, k.prop("atk") * ratio, DamageType.NORMAL, 1, null));
          if (mine && v.alive && k.alive) {
            await applyOnce(battle, k, v, poisonDef(), SHIRO.poisonP, SHIRO.poisonTurns, [{ prop: "spd", value: SHIRO.poisonSpd, mode: "ADD_RATE" }], name, SHIRO.poisonCap);
          }
        }
      }
      if (!mine || !k.alive) return;
      for (const v of livingEnemies(battle, k)) await applyOnce(battle, k, v, lifeTakerDef(), null, SHIRO.lifeTakerTurns, [], name);
    },
  };
}

function damageHook(x: any): Hook | null {
  if (!bettingActive()) return null;
  if (x?.id === "210_01") return livingDead(x);
  if (x?.id === "210_03") return deathClaim(x);
  return null;
}

/** Life Taker ratio of the source (IR at max level, else the constant). */
function lifeTakerRatio(src: Entity): number {
  return Number(skillById(src, "210_03")?.ir?.damage?.[1]?.ratio ?? SHIRO.lifeTakerRatio) / 100;
}

/** Indirect damage on a poisoned unit: −40 DEF per Poison (betting-momiji.ts recompute). */
function onPoisonedIndirect(ctx: any): void {
  const dst: Entity | undefined = ctx?.input?.target;
  const res = ctx?.result;
  if (!dst || !res || res.type !== DamageType.INDIRECT || res.ignoresModifiers) return;
  const n = poisonsOn(dst);
  const old = Number(res.defenseMultiplier);
  if (!(n > 0) || !(old > 0)) return;
  const next = DEF_CONSTANT / (DEF_CONSTANT + Math.max(0, dst.prop("def") - SHIRO.poisonDefPerLevel * SHIRO.poisonLevel * n));
  res.final *= next / old;
  res.defenseMultiplier = next;
}

// ───────────────────────── Soul Hunt imps ─────────────────────────

const impFor = (battle: any, d: Entity): Entity | null =>
  ((battle.teams as any[]).flatMap(t => t.summons ?? []) as Entity[]).find(s => s.alive && (s.notes ?? []).includes(IMP_NOTE + d.id)) ?? null;

/** Dead non-summon enemies whose position no imp occupies yet. */
export const huntable = (battle: any, k: Entity): Entity[] =>
  (battle.teams as any[]).filter((t: any) => t !== battle.teams[k.teamId]).flatMap((t: any) => t.members as Entity[])
    .filter(e => !e.alive && e.dead && !isSummonUnit(e) && !impFor(battle, e));

export function summonImps(battle: any, k: Entity, skill: string): Entity[] {
  const made: Entity[] = [];
  const team = battle.teams[k.teamId];
  for (const d of huntable(battle, k)) {
    const slots = team.summonSlots ?? 1;
    team.summonSlots = slots + 1;   // imps do not take the summon slot
    let imp: Entity | null = null;
    try {
      imp = battle.addSummon(k, {
        tipsId: "210_imp", name: "白色小鬼", hp: { prop: "hp", ratio: SHIRO.impHp }, inheritInitialStats: false,
        noAction: false, suppressSoul: true, suppressPassive: true, immuneTo: [], inherit: [{ prop: "atk", ratio: SHIRO.impAtk }], spdBonus: 0,
        evidence: "210_02：小鬼继承鬼使白30%生命值、90%攻击（L5），下次行动时牺牲并攻击敌方全体，造成攻击100%间接伤害",
      }, { hasSkills: false });
    } finally {
      team.summonSlots = slots;
    }
    if (!imp) continue;
    imp.caps.occupiesSummonSlot = false;
    imp.caps.advancesOrbGauge = false;
    imp.notes.push(IMP_NOTE + d.id);
    d.addStatus(impBlockDef(), imp.id, 1, PERSIST, [], 1);
    made.push(imp);
    battle.trace.push({ t: "SUBCAST", actor: k.id, ref: "210_02", skill, target: imp.id, clause: "在阵亡敌方位置召唤白色小鬼（占位 " + d.id + "，无法被复活）" });
  }
  return made;
}

/** The imp leaves: the occupied enemy can be revived again. */
function liftBlock(battle: any, imp: Entity): void {
  const n = (imp.notes ?? []).find(s => s.startsWith(IMP_NOTE));
  const d = n ? entityById(battle, Number(n.slice(IMP_NOTE.length))) : null;
  for (const st of [...(d?.statuses ?? [])]) if (st.def.id === IMP_BLOCK_ID && st.sourceId === imp.id) d!.expireStatus(st);
}

async function impTurn(battle: any, imp: Entity): Promise<void> {
  battle.trace.push({ t: "PASSIVE_PROC", actor: imp.id, skill: "魂狩", effect: "白色小鬼牺牲并攻击敌方全体，造成攻击100%间接伤害" });
  const base = imp.prop("atk") * SHIRO.impRatio / 100;
  await battle.withinResolution({ id: "SKILL:魂狩·小鬼", type: "SKILL" }, async () => {
    for (const v of livingEnemies(battle, imp)) {
      await battle.withinResolution({ id: "HIT:魂狩·小鬼#1", type: "HIT" }, () => battle.damage(imp, v, base, DamageType.INDIRECT, 1, null));
    }
  });
  await removeSummon(battle, imp, "IMP_SACRIFICE");
  liftBlock(battle, imp);
}

// ───────────────────────── kit hooks ─────────────────────────

function afterCast(battle: any, self: Entity, x: any): boolean {
  if (!bettingActive() || x?.id !== "210_02" || !isShiroMujou(self)) return false;
  summonImps(battle, self, x.name ?? "魂狩");
  return true;
}

const realTurn = (ctx: any): boolean => ctx?.type === "NORMAL" || ctx?.type === "NEW_TURN";

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  const units = entities.filter(isShiroMujou);
  if (!units.length) return out;
  ensureGlobalHandler(battle, "betting:210:poison-def", EV.BEFORE_DAMAGE, (ctx: any) => onPoisonedIndirect(ctx));
  // Life Taker: end of each of the bearer's own turns (outlives Shiro Mujou: the status keeps its source).
  ensureGlobalHandler(battle, "betting:210:life-taker", EV.TURN_END, async (ctx: any) => {
    const v: Entity | undefined = ctx?.actor;
    if (!v?.alive || !realTurn(ctx)) return;
    for (const st of v.statuses.filter(s => s.def.id === LIFE_TAKER_ID)) {
      const src = entityById(battle, st.sourceId);
      if (!src || !v.alive) continue;
      await dealDamage(battle, { source: src, target: v, base: src.prop("atk") * lifeTakerRatio(src), rate: 1, type: DamageType.INDIRECT, skillTag: STATUS_TICK_TAG + "210" } as any);
    }
  });
  ensureGlobalHandler(battle, "betting:210:imp-turn", EV.TURN_START, async (ctx: any) => {
    const a: Entity | undefined = ctx?.actor;
    if (a?.alive && isImp(a)) await impTurn(battle, a);
  });
  ensureGlobalHandler(battle, "betting:210:imp-killed", EV.KILLED, (ctx: any) => {
    const v: Entity | undefined = ctx?.target;
    if (v && isImp(v)) liftBlock(battle, v);
  });
  for (const k of units) {
    registerOwnerHandler(battle, "betting:210:kill-bar:" + k.id, k.id, EV.KILLED, (ctx: any) => {
      const v: Entity | undefined = ctx?.target;
      if (!v || v.teamId === k.teamId || isSummonUnit(v) || !k.alive) return;
      battle.trace.push({ t: "PASSIVE_PROC", actor: k.id, skill: "魂狩", effect: "非召唤物的敌方阵亡时，增加50%行动条", target: v.id });
      shiftBar(battle, k, SHIRO.killBar, "魂狩");
    }, "ALL", { passive: true });
    out.push({ entityId: k.id, mechanic: "活死人 120% + 100% base −40% healing 2 turns · 魂狩 (enemy death +50% bar; cast: imps at dead enemy positions, 30% HP / 90% ATK, sacrifice for 100% indirect on all, block revive) · 无常夺命 3 × 32% all + Lv.4 Poison per hit, Life Taker 182% indirect at the bearer's turn end for 2 turns · KB AI (compiled)" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "210_02": { note: "魂狩: the +50% bar on an enemy death and the imps run in betting-shiro-mujou.ts (compiled cast-time 100% indirect hit on every enemy and 50% bar shift removed)", patch: { damage: [], timeline: [] } },
    "210_03": { note: "无常夺命: 3 × 32% hits, per-hit Poison and the Life Taker DoT run in betting-shiro-mujou.ts (compiled immediate 182% hit replaced by the damage hook; inert 99_1 / 2104_1 slots removed)", patch: { statusRefConditionOnly: [0, 1] } },
  }),
  damageHook,
  afterCast,
  install,
};
