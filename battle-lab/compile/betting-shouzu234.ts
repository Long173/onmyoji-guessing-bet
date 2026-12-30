// compile/betting-shouzu234.ts — 椒图 (R 234, Global "Shouzu") at max skill level. MAX (betting) mode only.
//
// Sources: data/kb/shikigami.full.json 234_01..234_03 (+ upgrade lines), data/kb/buffs.json 2341_1 水流缠绕 / 2342_1 滋养 /
// 2343_1 生命链接 / 2344_1 细雨, tips_12 传导伤害, tips_19 孤立 (names 涓流: damage taken cannot be shared), data/kb/ai.json
// row 234, data/kb/duiyi.json; vdlonmyoji hero/234.json for the awakened 涓流 (its heal line is absent from the KB).
// Before this module: the slow of 水花弹 landed without any speed change; 润物无声 did nothing; 生命链接 was an inert status;
// the KB cast rows were unresolved, so 涓流 was never cast.
//   水花弹 (234_01) · 125% ATK (L5, compiled, kept), then 30% base chance of 水流缠绕 (-10 SPD) for 2 bearer turns.
//   润物无声 (234_02, passive, sealed by passive suppression) · she takes damage => every ally, 50% each: 滋养, +20% crit
//        damage (L4), 2 turns. She deals damage => 细雨 on herself: +30% effect RES, +30 SPD, 涓流 costs 1 less, 2 turns.
//   涓流 (234_03, 3 onibi) · cast: 生命链接 on every non-summon ally for 2 turns (L2); awakened: a bearer of a cast link heals
//        5% of Shouzu's max HP after its action. Passive part: the first time a non-summon ally other than her drops below 70%
//        HP while no ally is linked, that ally and she are linked for 2 turns (L2), once per battle.
//   生命链接 · damage taken is split evenly between all linked allies, the hit unit included; the parts of the others are
//        conduction damage. 5% less damage taken (L3). A lethal hit is blocked and uses up the link (not while isolated).
//        +20% damage dealt outside the bearer's own turn.
//   AI (KB, hand-written) · no ally linked => 涓流, else 水花弹 (KB target rule <20% HP compiled, kept).
// Readings (unverified):
//   · The split uses the damage after every modifier (DEF, crit, the 5% of the hit unit); the parts are not reduced again. They
//     are never split again, can be absorbed by shields, and count as damage taken by Shouzu (滋养).
//   · Indirect damage (tips_5) and an isolated target are not split; an isolated bearer receives no part either.
//   · A part that would kill its receiver is a lethal hit too: blocked, that receiver loses its link.
//   · The awakened heal goes to the acting bearer (short text: "友方行动后，治疗生命"), after its own real turns only (no
//     counters / assists), Shouzu's casting turn included; ordinary heal, cannot crit. The passive link does not heal.
//   · "回合外" = not in the bearer's own turn; the parts of a split and fixed damage get no +20%.
//   · Every duration counts the bearer's turns; the turn in which it lands does not count. Nothing stacks, reapplying refreshes.
//   · "友方全体" of 滋养 includes herself and summons.
//   · An ally that first drops below 70% while a link exists has used up its "first time"; the battle's one use remains.
//   · The links stay when Shouzu falls. 生命链接 can be dispelled (增益).
import type { Entity } from "../kernel/entity.ts";
import { DamageType, EV, StatusCategory } from "../kernel/types.ts";
import { StatusBook } from "../kernel/status.ts";
import type { StatusDef } from "../kernel/status.ts";
import { dealDamage } from "../kernel/damage.ts";
import { envDamageMultiplier } from "../kernel/environment.ts";
import type { BettingKit, Installed } from "./betting-m7.ts";
import { bettingActive, isSummonUnit, skillById, markDef, registerOwnerHandler, ensureGlobalHandler, setStackedStatus,
  applyContested, noteValue, setNote, entityById } from "./betting-shared.ts";
import { inOwnTurn, installTurnTracker, currentSkillOf } from "./betting-scope.ts";
import { SHARE_TAG, isShareDamage } from "./betting-amezaiku.ts";

export const SHOUZU = Object.freeze({
  slowChance: 0.3, slowSpd: -10, nourishChance: 0.5, nourishCrid: 0.2, drizzleEfr: 0.3, drizzleSpd: 30, drizzleCost: 1,
  turns: 2, linkReduction: -0.05, linkOffTurn: 0.2, linkHeal: 0.05, lowHp: 0.7,
});
export const SLOW_ID = "2341_1", NOURISH_ID = "2342_1", LINK_ID = "2343_1", DRIZZLE_ID = "2344_1";
const TRICKLE = "涓流", LINK = "生命链接", PASSIVE = "润物无声", ISOLATION = "孤立";
/** Attacks whose own text counts them as isolated ("此次攻击视为孤立"). */
const ISOLATED_SKILLS: ReadonlySet<string> = new Set(["334_03"]);
/** The split runs on the settled damage, before the other DAMAGE handlers. */
const FIRST = 1000;
/** Shouzu whose cast gave the link: its bearer heals after acting. */
const N_HEALER = "shouzu234:healer=";
const N_LOW = "shouzu234:low=";
const N_RESCUE = "shouzu234:rescue=";

const slowDef = (): StatusDef => markDef({ id: SLOW_ID, name: "水流缠绕", category: StatusCategory.DEBUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【减益、状态】降低10点速度。" }, StatusBook);
const nourishDef = (): StatusDef => markDef({ id: NOURISH_ID, name: "滋养", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】提升20%暴击伤害。" }, StatusBook);
const drizzleDef = (): StatusDef => markDef({ id: DRIZZLE_ID, name: "细雨", category: StatusCategory.BUFF_STATE, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, desc: "【增益、状态】提升30%效果抵抗、30点速度，释放「涓流」时鬼火消耗减少1点。（椒图234）" }, StatusBook);
const linkDef = (): StatusDef => markDef({ id: LINK_ID, name: LINK, category: StatusCategory.BUFF_MARK, durationPolicy: "TARGET_TURN",
  dispellable: true, removable: true, preventsLethal: "FULL",
  desc: "【增益、印记】受到伤害时，将平均分担给其他同样拥有此印记的友方，减伤5%。未孤立时受到致命伤害，失去生命链接并抵挡该次伤害。回合外造成伤害提高20%。" }, StatusBook);

type Effect = { prop: string; value: number; mode: "FIXED" | "ADD_RATE" };

export const isShouzu = (e: Entity): boolean => !isSummonUnit(e) && !!skillById(e, "234_02") && !!skillById(e, "234_03");
const linkOf = (e: Entity) => e.statuses.find(s => s.def.id === LINK_ID);
export const isLinked = (e: Entity): boolean => !!linkOf(e);
const isIsolated = (e: Entity): boolean => e.statuses.some(s => s.def.name === ISOLATION);
const isOffField = (e: Entity): boolean => (e.notes ?? []).some(n => n.startsWith("offField:form:"));
const teamMembers = (battle: any, teamId: number): Entity[] =>
  (battle.teams[teamId].members as Entity[]).filter(v => v.alive && !v.hpZero && !isSummonUnit(v) && !isOffField(v));
const dealtSomething = (res: any): boolean => Number(res?.applied ?? 0) > 0 || Number(res?.absorbed ?? 0) > 0;

/** Applies or refreshes a buff for `SHOUZU.turns` turns of its bearer. */
function grantBuff(battle: any, src: Entity, dst: Entity, def: StatusDef, effects: Effect[], skill: string): void {
  const duration = SHOUZU.turns + (inOwnTurn(battle, dst) ? 1 : 0);
  setStackedStatus(dst, def, 1, 1, src.id, effects, duration);
  battle.trace.push({ t: "STATUS_APPLY", src: src.id, dst: dst.id, status: def.id, name: def.name, category: def.category, duration, ref: def.id, known: true, skill });
}

function grantLink(battle: any, s: Entity, dst: Entity, isCast: boolean): void {
  grantBuff(battle, s, dst, linkDef(), [{ prop: "dmgTakenD", value: SHOUZU.linkReduction, mode: "FIXED" }], TRICKLE);
  setNote(dst, N_HEALER, isCast ? s.id : null);
}

// ───────────────────────── life link ─────────────────────────

const isIsolatedHit = (battle: any, ctx: any): boolean =>
  isIsolated(ctx.input.target) || ISOLATED_SKILLS.has(String(currentSkillOf(battle, ctx.input.source)?.ir?.id ?? ""));

/** The modifiers dealDamage applies to conduction damage; they are already in the amount being split. */
function modifierProduct(battle: any, src: Entity, dst: Entity): number {
  const def = Math.max(0, Number(dst.prop("def") ?? 0));
  return (300 / (300 + def)) * (1 + src.prop("dmgDealtB")) * (1 + dst.prop("dmgTakenB")) * (1 + dst.prop("dmgTakenD"))
    * envDamageMultiplier(battle.environment);
}

/** Settled damage on a linked unit: an equal part for every linked ally, conduction damage for the others. */
async function splitDamage(battle: any, ctx: any): Promise<void> {
  const v: Entity | undefined = ctx?.input?.target, src: Entity | undefined = ctx?.input?.source, res = ctx?.result;
  const link = v ? linkOf(v) : undefined;
  if (!bettingActive() || !v || !src || !res || !link) return;
  const isolated = isIsolatedHit(battle, ctx);
  // The lethal block does not work while isolated: the bearer's own copy of the definition is switched.
  link.def = isolated ? { ...linkDef(), preventsLethal: null } : linkDef();
  if (isolated || !(res.final > 0) || res.canBeShared === false || res.type === DamageType.FORM_DESTROY || isShareDamage(ctx)) return;
  const others = teamMembers(battle, v.teamId).filter(m => m.id !== v.id && isLinked(m) && !isIsolated(m));
  if (!others.length) return;
  const part = res.final / (others.length + 1);
  res.final = part;
  for (const m of others) {
    if (!m.alive || m.hpZero) continue;
    battle.trace.push({ t: "DAMAGE_SHARED", src: src.id, from: v.id, to: m.id, ratio: 1 / (others.length + 1), amount: Math.round(part), skill: LINK });
    const product = modifierProduct(battle, src, m);
    await dealDamage(battle, { source: src, target: m, base: product > 0 ? part / product : part, rate: 1, type: DamageType.CONDUCTION, skillTag: SHARE_TAG + LINK });
  }
}

/** +20% damage dealt outside the bearer's own turn. */
function boostOffTurn(battle: any, ctx: any): void {
  const src: Entity | undefined = ctx?.input?.source, res = ctx?.result;
  if (!bettingActive() || !src || !res || res.ignoresModifiers || isShareDamage(ctx)) return;
  if (isLinked(src) && !inOwnTurn(battle, src)) res.final *= 1 + SHOUZU.linkOffTurn;
}

/** Awakened: the bearer of a cast link heals after its action. */
async function healAfterAction(battle: any, ctx: any): Promise<void> {
  const a: Entity | undefined = ctx?.actor;
  if (!bettingActive() || !a?.alive || a.hpZero || !isLinked(a) || (ctx.type !== "NORMAL" && ctx.type !== "NEW_TURN")) return;
  const id = noteValue(a, N_HEALER);
  const s = id === null ? null : entityById(battle, Number(id));
  if (s) await battle.heal(s, a, s.maxHp * SHOUZU.linkHeal, { crit: false });
}

function installLink(battle: any): void {
  installTurnTracker(battle);
  ensureGlobalHandler(battle, "betting:234:off-turn", EV.BEFORE_DAMAGE, (ctx: any) => boostOffTurn(battle, ctx));
  ensureGlobalHandler(battle, "betting:234:heal", EV.ACTION_END, (ctx: any) => healAfterAction(battle, ctx));
  if (battle.bus.hasHandler("betting:234:split")) return;
  battle.bus.register({ id: "betting:234:split", ownerId: 0, code: EV.DAMAGE, range: "ALL", priority: FIRST, passive: false,
    fn: async (ctx: any) => { await splitDamage(battle, ctx); } });
}

// ───────────────────────── passives ─────────────────────────

/** 润物无声: damage taken => 滋养 on the allies; damage dealt => 细雨 on herself. */
function onDamage(battle: any, s: Entity, ctx: any): void {
  if (!bettingActive() || !s.alive || s.hpZero || !dealtSomething(ctx?.result)) return;
  if (ctx.input.target?.id === s.id) {
    for (const v of (battle.teams[s.teamId].aliveAll() as Entity[]).filter(a => !isOffField(a))) {
      battle.rng.expect("shouzu234:nourish");
      if (!battle.rng.testHit(SHOUZU.nourishChance)) continue;
      grantBuff(battle, s, v, nourishDef(), [{ prop: "crid", value: SHOUZU.nourishCrid, mode: "FIXED" }], PASSIVE);
    }
  }
  if (ctx.input.source?.id === s.id) {
    grantBuff(battle, s, s, drizzleDef(), [{ prop: "efr", value: SHOUZU.drizzleEfr, mode: "FIXED" }, { prop: "spd", value: SHOUZU.drizzleSpd, mode: "FIXED" }], PASSIVE);
  }
}

/** 涓流, passive part: the first drop of an ally below 70% HP links it with Shouzu, once per battle. */
function rescue(battle: any, s: Entity, v: Entity | undefined): void {
  if (!bettingActive() || !v?.alive || v.hpZero || !s.alive || s.hpZero || v.id === s.id || v.teamId !== s.teamId || isSummonUnit(v)) return;
  if (!(v.hp < v.maxHp * SHOUZU.lowHp) || noteValue(v, N_LOW) !== null) return;
  setNote(v, N_LOW, 1);
  if (noteValue(s, N_RESCUE) !== null || teamMembers(battle, s.teamId).some(isLinked)) return;
  setNote(s, N_RESCUE, "used");
  battle.trace.push({ t: "PASSIVE_PROC", actor: s.id, skill: TRICKLE, target: v.id, effect: "友方生命首次低于70%：与椒图获得生命链接" });
  for (const m of [v, s]) grantLink(battle, s, m, false);
}

// ───────────────────────── hooks ─────────────────────────

async function afterCast(battle: any, self: Entity, x: any, target?: Entity): Promise<boolean> {
  if (!bettingActive() || !isShouzu(self)) return false;
  if (x?.id === "234_01") {
    if (target?.alive && target.teamId !== self.teamId) {
      await applyContested(battle, self, target, slowDef(), SHOUZU.slowChance, SHOUZU.turns + (inOwnTurn(battle, target) ? 1 : 0),
        target.statuses.some(st => st.def.id === SLOW_ID && st.sourceId === self.id) ? [] : [{ prop: "spd", value: SHOUZU.slowSpd, mode: "FIXED" }],
        { skill: x.name });
    }
    return true;
  }
  if (x?.id !== "234_03") return false;
  for (const v of teamMembers(battle, self.teamId)) grantLink(battle, self, v, true);
  return true;
}

function cost(_battle: any, self: Entity, sk: any, base: number): number {
  if (!bettingActive() || (sk?.ir ?? sk)?.id !== "234_03" || !isShouzu(self)) return base;
  return self.statuses.some(s => s.def.id === DRIZZLE_ID) ? Math.max(0, base - SHOUZU.drizzleCost) : base;
}

/** KB AI rows of 234. */
function ruleSkill(battle: any, self: Entity, costOf: (sk: any) => number): { skill: any; rule: string } | null {
  if (!bettingActive() || !isShouzu(self)) return null;
  const basic = skillById(self, "234_01"), ult = skillById(self, "234_03");
  const linked = teamMembers(battle, self.teamId).some(isLinked);
  if (!linked && battle.teams[self.teamId].orbs.canPay(costOf(ult))) return { skill: ult, rule: "椒图: 友方单位均无生命链接 → 涓流 (KB AI)" };
  return basic ? { skill: basic, rule: linked ? "椒图: 友方单位存在生命链接 → 普攻 (KB AI)" : "椒图: 鬼火不足 → 普攻" } : null;
}

function install(battle: any, entities: Entity[]): Installed {
  const out: Installed = [];
  if (!bettingActive()) return out;
  for (const s of entities.filter(isShouzu)) {
    installLink(battle);
    registerOwnerHandler(battle, "betting:234:damage:" + s.id, s.id, EV.AFTER_DAMAGE, (ctx: any) => {
      onDamage(battle, s, ctx);
      rescue(battle, s, ctx?.input?.target);
    }, "ALL");
    registerOwnerHandler(battle, "betting:234:loss:" + s.id, s.id, EV.HP_LOSS, (ctx: any) => rescue(battle, s, ctx?.target), "ALL");
    out.push({ entityId: s.id, mechanic: "水花弹 30% -10 SPD · 润物无声 滋养 +20% crit damage / 细雨 · 涓流 生命链接 (split, lethal block, -5%, +20% off-turn, 5% heal), 70% rescue link · KB AI hand-written" });
  }
  return out;
}

export const KIT: BettingKit = {
  patches: Object.freeze({
    "234_01": { note: "水花弹: 水流缠绕 runs in betting-shouzu234.ts (the compiled status had no speed change and expired on her turns)", patch: { statusRefConditionOnly: [0] } },
    "234_02": { note: "润物无声: both buffs run in betting-shouzu234.ts", patch: { statusRefConditionOnly: [0, 1] } },
    "234_03": { note: "涓流: the cast link and the 70% link run in betting-shouzu234.ts (the compiled status was inert)", patch: { statusRefConditionOnly: [0, 1, 2], targeting: ["非召唤物的友方全体"] } },
  }),
  cost,
  afterCast,
  ruleSkill,
  install,
};
