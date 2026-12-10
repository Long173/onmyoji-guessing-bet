// compile/betting-coverage.ts — what the hand-written betting modules (compile/betting-*.ts) really cover.
//
// Read-only declarations for the reports (web readiness panel, Fidelity, unit tiles). Nothing here changes a
// battle. Every query answers for MAX (betting) mode only: in BASE mode the betting modules are not installed,
// so every query returns "nothing hand-written".
//
//   · bettingAiRuleOf(id)     — the unit's skill choice is decided by a hand-written betting rule
//                               (bettingPreferredSkill in betting-mechanics.ts returns a decision for it).
//   · bettingKitSkillOf(id)   — a betting module implements this skill's mechanics (FULL = everything the
//                               skill text states runs; PARTIAL = hand-written, with the riders listed as not
//                               modelled in the module header still missing).
//   · bettingNeverCastOf(id)  — the betting AI provably never casts this skill: derived from the gates
//                               themselves (ungaikyoGate / senhimeGate / nyunaiGate), not a second list.
//
// Anti-drift: battle-lab/tests/g135-betting-coverage.ts checks that every declared AI rule really returns a
// decision in a MAX battle (and that undeclared units get none), that every kit skill id is referenced by the
// module named here, and that every never-cast skill is refused by bettingGate.
import { skillLevelMode } from "./max-level.ts";
import { ungaikyoGate } from "./betting-ungaikyo.ts";
import { senhimeGate } from "./betting-senhime.ts";
import { nyunaiGate } from "./betting-nyunai.ts";
import { fengyangGate } from "./betting-fengyang.ts";

export type KitLevel = "FULL" | "PARTIAL";
export interface KitSkill { level: KitLevel; module: string; note: string }

const isMax = (): boolean => skillLevelMode() === "MAX";

/** Shikigami whose skill choice is a hand-written betting rule (module that holds the rule). */
export const BETTING_AI_RULES: Readonly<Record<number, string>> = Object.freeze({
  220: "betting-ai-rules.ts", 306: "betting-ai-rules.ts", 328: "betting-ai-rules.ts", 593: "betting-ai-rules.ts",
  280: "betting-kaguya.ts", 367: "betting-hana.ts", 369: "betting-shokurei.ts", 388: "betting-momiji.ts",
  331: "betting-hannya.ts", 365: "betting-nyunai.ts", 259: "betting-shishio.ts",
  575: "betting-fengyang.ts", 376: "betting-suzuhiko.ts", 355: "betting-otakemaru.ts", 372: "betting-inaba.ts",
  321: "betting-okuribito.ts",
  // Match 7 (wired through betting-m7.ts)
  341: "betting-shuten.ts",
  554: "betting-enmusubi.ts", 279: "betting-hana279.ts",
  298: "betting-kaoru.ts", 572: "betting-enenra.ts",
  591: "betting-yuki.ts",
  // Match 8 (wired through betting-m8.ts)
  200: "betting-momo.ts", 330: "betting-shiranui.ts", 201: "betting-yukionna.ts",
  // Match 9 (wired through betting-m9.ts)
  323: "betting-tenjo.ts", 287: "betting-hako.ts",
  356: "betting-senhime356.ts",
  // Match 10 (wired through betting-m10.ts)
  285: "betting-chin.ts", 595: "betting-hakuzosu.ts", 347: "betting-enmusubi347.ts",
  390: "betting-susabi390.ts", 346: "betting-seawatch.ts", 371: "betting-kawazaru.ts",
  // Match 11 (wired through betting-m11.ts)
  300: "betting-tamamo.ts",
  // Match 12 (wired through betting-m12.ts)
  551: "betting-shishio551.ts", 580: "betting-hiyoribou580.ts",
  // Match 13 (wired through betting-m13.ts)
  257: "betting-yumekui.ts",
  // Match 14 (wired through betting-m14.ts)
  211: "betting-kuromujou.ts", 233: "betting-kyonshiani.ts",
  // Match 15 (wired through betting-m15.ts)
  237: "betting-yamausagi.ts", 272: "betting-ichimokuren.ts",
  // Match 16 (wired through betting-m16.ts)
  602: "betting-suzuhiko602.ts",
  // Match 17 Red (wired through betting-m17.ts)
  304: "betting-miketsu.ts",
  // Pool (wired through betting-pool.ts)
  392: "betting-ki.ts",
  206: "betting-koi.ts",
  221: "betting-kamikui.ts",
  293: "betting-dodomeki.ts",
  261: "betting-kamaitachi.ts",
  327: "betting-azurestorm.ts",
  360: "betting-nezuko.ts",
  393: "betting-zenungaikyo.ts",
  363: "betting-taishakuten.ts",
  379: "betting-fukengaku.ts",
  366: "betting-void-menreiki.ts",
  377: "betting-ninja-yamausagi.ts",
  353: "betting-kinnara.ts",
  352: "betting-lovebound-kiyohime.ts",
  362: "betting-frosty-yuki-onna.ts",
  563: "betting-hatsune-miku.ts",
  383: "betting-fallen-god-orochi.ts",
  569: "betting-nekogawa.ts",
  215: "betting-mouba.ts",
  267: "betting-sakura.ts",
});

const F = (module: string, note: string): KitSkill => ({ level: "FULL", module, note });
const P = (module: string, note: string): KitSkill => ({ level: "PARTIAL", module, note });

/** Skill id → hand-written implementation. Only skills whose module header documents the mechanics. */
export const BETTING_KIT_SKILLS: Readonly<Record<string, KitSkill>> = Object.freeze({
  // Kingyo 282 / Mishige 370 / Blazing Tamamonomae 339 (betting-mechanics.ts)
  "282_01": F("betting-mechanics.ts", "Fan Dance heals and buffs the Goldfish"),
  "282_02": F("betting-mechanics.ts", "Goldfish counter-rage every 8 enemy turns (damage, silence, push-back)"),
  "282_03": F("betting-mechanics.ts", "summons the Goldfish; not cast while a summon occupies the slot"),
  "370_02": F("betting-mechanics.ts", "food stacks gained per ally / enemy turn"),
  "370_03": F("betting-mechanics.ts", "unlocks at 6 stacks; highest-HP target, random hits, stack cost; 10-stack form"),
  "339_03": F("betting-mechanics.ts", "independent random target per hit with the repeat-hit decay"),
  // Inugami 220, Mushishi 306, Yoto Hime Scarlet Nightedge 593
  "220_02": F("betting-inugami.ts", "Guard marks and counters; the active part is never chosen by the betting AI"),
  "220_03": F("betting-inugami.ts", "5 hits, new random target per hit, repeat-hit decay, cost discount"),
  "306_02": F("betting-mushishi.ts", "25% damage immunity, Mark of Mushi, evolved heal"),
  "306_03": F("betting-ai-rules.ts", "dispel up to 4 allies, reduced heal on dispelled allies"),
  "593_02": F("betting-yoto.ts", "Bounty, Initiative cast, SPD and isolation riders"),
  "593_03": F("betting-yoto.ts", "6 hits, Bounty extra hit, kill scaling, free recast"),
  "593_04": F("betting-yoto.ts", "damage reduction, control immunity, counter once per turn"),
  // Senhime Resurgent 562, Ungaikyo 344
  "562_02": F("betting-senhime.ts", "passive part (control → ice sleep, shields, Night Whale on death); the active part is never cast"),
  "562_03": F("betting-senhime.ts", "Initiative illusion, cost reduction, Sea Frost storage, Day Whales"),
  "344_04": F("betting-ungaikyo.ts", "Yin/Yang form at battle start, split HP pools, Yang skill table"),
  "344_05": F("betting-ungaikyo.ts", "split HP pools, Yang Mirror Blessing at battle start; the skill itself is never cast"),
  "344_06": F("betting-ungaikyo.ts", "Yin AoE and Black Lotus hits per 30% HP lost (Yang form: its own skill table)"),
  // Kaguya 280, Virtuoso Hana 367, Shokurei 369, Inferno Ibaraki 322, Vampira 253
  "280_01": F("betting-kaguya.ts", "10% onibi removal from the enemy team"),
  "280_02": F("betting-kaguya.ts", "40% onibi on being attacked (allies too while the illusion is up)"),
  "280_03": F("betting-kaguya.ts", "illusion: DEF / RES, onibi chance, overdraft casting"),
  "367_02": F("betting-hana.ts", "Ink aura: healing received, RES, max HP, bar on painting end"),
  "367_03": P("betting-hana.ts", "painting, transfer damage, Blossom Rain heals; not modelled: summon-slot occupation, 1200% cap"),
  "369_01": F("betting-shokurei.ts", "vulnerability outside his turn"),
  "369_02": P("betting-shokurei.ts", "+50% damage outside own turn, assist; not modelled: L3 +30% assist chance"),
  "369_03": F("betting-shokurei.ts", "meal, protection, team heal, delayed feast damage"),
  "322_02": P("betting-ibaraki.ts", "+10% per extra enemy (max 50%); not modelled: L5 overkill carry-over, retarget"),
  "253_01": F("betting-vampira.ts", "sacrifices 10% current HP before the attack"),
  "253_02": F("betting-vampira.ts", "+4% damage per 1% HP lost"),
  // Garuda 378, Heartseeker Momiji 388, Vengeful Hannya 331, Nyunai-suzume 365 (match 5)
  "378_01": F("betting-garuda.ts", "consumes Feather Mark on hit"),
  "378_02": F("betting-garuda.ts", "shield bonus, Feather Mark chance, evolved heal (10% max HP; replay 4855 = 10% × Lineup HP × 2.42 HP scale), free ultimate (KB-only 10-attack removal not modelled)"),
  "378_03": F("betting-garuda.ts", "guaranteed Feather Mark on every enemy"),
  "388_01": F("betting-momiji.ts", "Leaf Blade form in Woods (bounces to the most-stacked enemy)"),
  "388_02": F("betting-momiji.ts", "Leaf Ember stacks, debuff / bar riders, crit reduction"),
  "388_03": F("betting-momiji.ts", "Woods stacks, Leaf Guard, Initiative cast"),
  "331_01": F("betting-hannya.ts", "field branch: 2 hits with 15% lifesteal"),
  "331_02": F("betting-hannya.ts", "9-stack cost, Seal Barrier, masks, closing debuff"),
  "331_03": F("betting-hannya.ts", "field branch: second AoE, L5 extra hits"),
  "365_01": F("betting-nyunai.ts", "DEF true damage, 40% / 100% assist"),
  "365_02": F("betting-nyunai.ts", "Initiative possession, lethal negation, Rotten Blood; the active part is never cast"),
  "365_03": F("betting-nyunai.ts", "max-HP corruption into Rotten Blood, per-ally SPD / RES / reduction"),
  // Kannazuki 596, Luminary Oitsuki 395, Shishio 259, Yato no Kami 373 (match 4)
  "596_02": F("betting-kannazuki.ts", "damage reduction for her and dream bearers"),
  "596_03": P("betting-kannazuki.ts", "dream stacks reduce onibi costs; not modelled: Dream God bonus, Sweet Dream, L2/L3/L5 riders"),
  "395_02": F("betting-oitsuki.ts", "gauge cells, Moonlight stacks on turn end and overflow, Initiative cells"),
  "395_03": F("betting-oitsuki.ts", "Gathered Light marks, Flowing Light, Faded Colour"),
  "259_02": F("betting-shishio.ts", "Endless Life stacks, control reflect, bar on enemy onibi skills"),
  "259_03": F("betting-shishio.ts", "push-back, stun, extra hits per stack"),
  "373_01": F("betting-yato.ts", "bats feed Dance stacks"),
  "373_02": F("betting-yato.ts", "lifesteal, Dance stacks, 7-stack strike"),
  "373_03": F("betting-yato.ts", "Shelter, Night Wedge (7 wedges), reset strikes"),
  // Fengyang 575, Suzuhikohime 376, Monumental Otakemaru 355, Inaba Kaguya Hime 372, Chocho 241, Peach Maki 310,
  // Kuro 277, Okuribito 321 (match 6)
  "575_01": F("betting-fengyang.ts", "style variants: Cold Snow 2 hits with Deep Freeze, Clear Sky 3 hits"),
  "575_02": P("betting-fengyang.ts", "styles, 50% reduction, Shelter, +100% bar, Wanted; not modelled: L3 push counter, L4 SPD"),
  "575_03": F("betting-fengyang.ts", "style variants: Snow Shadow freeze AoE, Bright Sun 25/35/180% AoE, style costs"),
  "376_02": F("betting-suzuhiko.ts", "Divine Fire, ally-turn heals, cast heals, Undying Flame (DEF + Crit RES 100% / allies 40%)"),
  "376_03": F("betting-suzuhiko.ts", "repeat loop on HP / onibi / Wish Power, kill restore, DEF-ignore stacks"),
  "355_01": F("betting-otakemaru.ts", "Foot Erosion that turns into Foot Pressure after the bearer's turn"),
  "355_02": F("betting-otakemaru.ts", "Upper Hand Soul Command form, Foot Marsh, death heal, Returned Bones form"),
  "355_03": F("betting-otakemaru.ts", "L5 buff dispel, Foot Erosion in Soul Command form, Foot Marsh cost"),
  "372_02": P("betting-inaba.ts", "Upper Hand illusion, Wish Power, Wish Blessing; not modelled: L2 soul onibi conversion"),
  "372_03": F("betting-inaba.ts", "Challenge, next-cast discount, Wish Power riders, L4 ignore, L5 rabbit"),
  "241_02": F("betting-chocho.ts", "SPD stacks from the lowest ally HP ratio, 4-stack cost reduction"),
  "241_03": F("betting-chocho.ts", "Butterfly Dance heal after damage (once per turn)"),
  "310_02": F("betting-chocho.ts", "30% chance to halve damage taken"),
  "277_02": F("betting-kuro.ts", "free Chain Slash on hit (cooldown 2, not on the lethal hit), Upper Hand Soul Return counted on his own turns only"),
  "277_03": F("betting-kuro.ts", "extra hits per 30% HP lost, free follow-up after a kill"),
  "321_02": F("betting-okuribito.ts", "Soul Rift stacks and their indirect damage, removal by a normal attack"),
  "321_03": F("betting-okuribito.ts", "Orie stats, counters after enemy turns with the onibi bonus, cooldown"),
  // Oitsuki 295, Doujo 213 (match-5 replay review)
  "295_02": F("betting-oitsuki295.ts", "Initiative +4 onibi-gauge cells, L5 partial Clear Moonlight paid with gauge cells"),
  "295_03": F("betting-oitsuki295.ts", "Moon's Blessing: other allies +20 SPD / +20% ATK, +1 gauge cell per ally turn end, until her next turn end"),
  "213_03": F("betting-doujo.ts", "sacrifices 20% current HP, heals other allies 10% of it (replay-calibrated), self heal below 30%"),
  // Match 7 (wired through betting-m7.ts): Demoniac Shuten Doji 341, Mannendake 275
  "341_01": F("betting-shuten.ts", "125%; in Demon King stance Torch the Sky 245% + 40% TRUE splash (no souls)"),
  "341_02": P("betting-shuten.ts", "control/banish immunity, heal −30%, Great Yokai Power damage / reduction per HP lost (×2 on himself); reduction cap 75% is an assumption"),
  "341_03": F("betting-shuten.ts", "40% push, 2 buffs dispelled, stance: ally turn-start burn 24%, damage guard, L3 recover, L5 control removal"),
  "275_01": F("betting-mannendake.ts", "125%, 30% Challenge of a random ally on the same target"),
  "275_02": F("betting-mannendake.ts", "turn-end Leaf Barrier; counters 60% (100% when he is hit), one per enemy action"),
  "275_03": F("betting-mannendake.ts", "Leaf Barrier + 15% of his ATK to every ally, sustained 1 of his turns"),
  // Bondweaver Enmusubi 554, Hana 279 (match 7)
  "554_01": F("betting-enmusubi.ts", "L5 +1 Divine Power"),
  "554_02": F("betting-enmusubi.ts", "Red bond on the highest-ATK ally, 2 Divine Power, recast dissolve + full cleanse, +30% bar both ways, her bar immunity / bonded ally's push immunity"),
  "554_03": F("betting-enmusubi.ts", "heal 8% own max HP (others at 3+ stacks), Worldly Bond red extra turn -2 cost / blue cleanse + 50% DR, L2 onibi, L3 Shelter, L4 shield, L5 crit-damage share"),
  "279_01": P("betting-hana279.ts", "1-3 birds, 40% per bird, 80% heal per hit; not modelled: bird cost of counterattacks"),
  "279_02": F("betting-hana279.ts", "30% +30% bar on action end, 30% bird-consuming control block"),
  "279_03": F("betting-hana279.ts", "12% team heal, Fragrance 11% / 10% before the next two turns"),
  // Kaoru 298, Nostalgic Enenra 572 (match 7)
  "298_01": F("betting-kaoru.ts", "L5: 15% push-back on a target with 4+ buffs"),
  "298_02": F("betting-kaoru.ts", "Play/Alert switch at every turn start (Alert +15 SPD / +60% RES), L5 +10% ally damage in Play"),
  "298_03": F("betting-kaoru.ts", "Owl's Guard on one ally (absorb + record, 60% HP loss on removal, cap 200% Kaoru HP, Upper Hand), 1 dispel per ally, Owl's Dance in Alert, +4 onibi"),
  "572_02": F("betting-enenra.ts", "Smoke Formlessness: entries on hit (max 2 per own turn), blocks one enemy skill, +15% bar, L3 hit shields, cast shield 25% max HP, Upper Hand"),
  "572_03": F("betting-enenra.ts", "2x51% AoE + 131% final ignoring souls/passives, Smoke Phantom morph 58%/72%, 49% burst on expiry"),
  // Yuki Gozen 591 (match 7)
  "591_02": F("betting-yuki.ts", "Gentian Glass: battle-start / cast / on-kill summon at the victim's bar, 360% initial ATK HP (no betting HP scale), re-summon +39% x3 and full heal, 50% max-HP strike on the lowest-HP enemy, untargetable and never countered (no expiry in the text), Yuki damage-immune while it lives, Snowy Edge stacks"),
  "591_03": F("betting-yuki.ts", "9 x 27% slashes, 2 Snowy Edge -> first slash is a 108% Snow Burst on all enemies (+50% on the target), L5 retarget to the lowest-HP enemy"),
  // Match 8 (wired through betting-m8.ts): Hitotsume 230, Momo 200, Amaterasu 556
  "230_02": F("betting-hitotsume.ts", "Diamond Sutra on every ally when he takes damage: +20% effect RES, 20% FIXED reflection, 1 turn"),
  "200_02": F("betting-momo.ts", "25% of her max HP to the lowest-HP-ratio ally (can crit), 30% of the requested heal splashed to the others, In Bloom +30% damage on everyone healed"),
  "200_03": P("betting-momo.ts", "generic revive + 25% of her max HP, then the 30% splash and In Bloom; not modelled: the wiki's 2-turn cooldown"),
  "556_02": F("betting-amaterasu.ts", "70% echo of the Heavenly Radiance bearer's skill hits during Amaterasu's turn, Light Cleansing on attackers (-40% damage to her, -150 DEF), L5 kill +50% bar"),
  "556_03": F("betting-amaterasu.ts", "highest-HP target; Heavenly Radiance to the other ally with the highest initial panel ATK (-15% ATK, +20% bar, 1-HP save), sustained 2 turns"),
  "330_01": F("betting-shiranui.ts", "2 × 60%; in Parting Sorrow Final Dance 2 × 72% with Parting Fire (double damage on a marked target)"),
  "330_02": P("betting-shiranui.ts", "dance (5% current HP → ally +80% RES, 100% in the barrier), lethal → Parting Sorrow stance (wiki numbers); active cast never chosen by the AI"),
  "330_03": F("betting-shiranui.ts", "Sparkfire Barrier 2 of her turns (+10% dmg, +25 SPD, 10% DR, +2%/onibi), extra basic attack (ignore 200 DEF, 30% lifesteal), Upper Hand (opens at the first turn start); stance: Blazing Flame 144% AOE, -1 cost per KO'd ally"),
  "555_01": F("betting-kusa.ts", "120% on an enemy, then spends 200% initial ATK of Dandelion Force as TRUE damage to the same target"),
  "555_02": F("betting-kusa.ts", "Dandelion Force from overflow heals (1800% cap per window), Seeds (L5 Upper Hand, turn end self + L4 allies, every removed seed heals 35% ATK (can crit), indirect-damage conversion), L2 DEF/SPD, L3 ATK, pursuits 30% per 345% ATK (max 3)"),
  "555_03": F("betting-kusa.ts", "183% to all enemies, 340% (+120%/skill use, L5, max +360%) initial ATK of force split evenly, heal all allies 35% ATK (can crit)"),
  "201_01": F("betting-yukionna.ts", "120%, 50% base chance slow -10 SPD for 2 turns (one slow per source, refreshed)"),
  "201_02": F("betting-yukionna.ts", "turn-end Ice Armor Shield on self + the 2 highest-crit-damage allies, 12% of her max HP, replaced each of her turns; 50% base slow on attackers; +40% initial ATK vs Frozen / Deep Frozen"),
  "201_03": F("betting-yukionna.ts", "3 waves x 36% on every enemy; per hit 8% base Freeze (+10 points on the final chance vs a slowed target), 30% Deep Freeze conversion on a Frozen target, 16% base slow"),
  // Match 9 (wired through betting-m9.ts): Tenjo Kudari 323, Hako Shoujo 287
  "323_02": F("betting-tenjo.ts", "Rain Shelter: +25% effect RES on non-summon allies (+50% self), L5 heal 5% of the ally's max HP at its turn start; sealed by passive suppression"),
  "323_03": P("betting-tenjo.ts", "awake yokai house (own turn, or Joy Mark + actionable) +20% damage on non-summon allies; 3 Joy Marks: +1 onibi and +25% action bar per other ally turn end; not modelled: fandom +75% self RES while awake"),
  "287_02": F("betting-hako.ts", "8% max-HP shield (2 turns, replaced) + 1 random buff before each ally acts; evolved: 1 random debuff (contested) on enemy attackers, once per action"),
  "287_03": F("betting-hako.ts", "records allies' HP for 2 of her turns, recovers to 60% of the record on expiry; lethal hit on a recorded ally ⇒ immune + takes effect now; cooldown 2"),
  // Match 9: Senhime 356 (base SSR; not Senhime Resurgent 562)
  "356_01": P("betting-senhime356.ts", "L5: +1 Tidal Sound while the halberd is present (the 125% hit is the generic path)"),
  "356_02": F("betting-senhime356.ts", "passive +10% action bar after each non-summon enemy turn; Tide Dream (halberd present, contested): -3 onibi after the bearer acts, L5 Deep Freeze at 0 onibi"),
  "356_03": P("betting-senhime356.ts", "halberd (kernel summon, 30% presence heal) + L2 30% DR, L3 Tidal Sound per onibi paid, L5 3 stacks, 7 stacks = +3 onibi / +15% team damage (max 5); fandom Tide of Eternity (2 onibi, 120% + 100%/Dirge, pulls the halberd); L4 read as immunity while unplanted"),
  // Match 9: Aoandon 266, Dreambound Chocho 594
  "266_01": F("betting-aoandon.ts", "120%, 30% chance to drain 1 onibi from the enemy side to hers (no unconditional +1 onibi)"),
  "266_02": P("betting-aoandon.ts", "Bright Lantern at another allied shikigami's turn start (40% − 3%/onibi): free skills that turn, +5% damage per onibi, removed when she dies; not modelled: fandom-only Candlelight overflow counter"),
  "266_03": F("betting-aoandon.ts", "190% to all enemies, 30% drain per enemy hit, one TRUE hit per onibi of lead (5% max HP, cap 100% initial ATK), L5 Bright Lantern (free skills, 1 turn) on the top-ATK ally"),
  "594_02": P("betting-chocho594.ts", "Dream Cocoon 20% max HP (2 turns, max 2, +20% damage, L3 excess-damage immunity); L4 free cast after 20% initial HP taken in a turn (once per own turn); not modelled: replaces Sleep"),
  "594_03": F("betting-chocho594.ts", "heals 15% of each ally's own max HP, 30% on the selected target, +20% damage 1 turn, Dream Cocoon 50% of the target's heal, L5 Upper Hand cast on the top initial-ATK ally"),
  // Match 9: Asura 364, Kidomaru 345
  "364_01": F("betting-asura.ts", "spends 1 Reason, 120%; a kill puts Annihilation (ATK -50%) on the victim and switches to Endless Slaughter"),
  "364_02": P("betting-asura.ts", "Reason 9 at battle / turn start, spend per target, -6% dealt per point, 8% heal per point restored, L5 -6% taken per point lost, control/banish immunity below 9, +10% vs slower initial SPD; Endless Slaughter (fandom 263% random unit + 113% to all others, allies included; +1 Reason per ally turn end) — its Reason spend is a reading"),
  "364_03": F("betting-asura.ts", "spends 1 Reason per enemy, 315% to all enemies, then 63% follow-ups (1 Reason each) until Reason runs out; L5 retarget to the lowest-HP enemy on a kill"),
  "345_01": P("betting-kidomaru.ts", "2 x 59% + Chains of Bone; counter-cast on an enemy bar increase (not chained, max 5 with assists per window); L5 +1 Frenzy at turn end on a chained target; not modelled: the 30% re-chain chance, single-target vs team bar boosts"),
  "345_02": P("betting-kidomaru.ts", "3 Frenzy -> Shura: 160% ATK shield, control immunity, Soul Hunt Frenzy 40% ATK to all (no souls) after each enemy turn, 3 uses or shield break; clears Frenzy and enemy chains; L5 next Shura Bone Chains -1 onibi per chain; not modelled: fandom's lethal-damage evolution"),
  "345_03": F("betting-kidomaru.ts", "3 x 90% + Chains of Bone, Concealment 3 turns (-20% taken, +33% ATK true damage per target, untargeted by enemy picks, lifted after an own-turn attack, L5 Upper Hand), +1 Frenzy at turn end; chain splash 60% ATK + reset; ally basic-attack assists"),
  // Match 10 (wired through betting-m10.ts): Chin 285, Zashiki 205, Hakuzosu Unbound 595, Enmusubi 347,
  // Divine Prophet Susabi 390, Seawatch Kingyo 346, Kawazaru 371
  "285_01": F("betting-chin.ts", "100% + 2 Poison Feather stacks (contested)"),
  "285_02": P("betting-chin.ts", "2 stacks on all enemies; stack tick 2/6/12/20/30% of the bearer's max HP (cap 280% ATK, -50 DEF per stack), -1 stack per turn; attacker retaliation; L5 overflow 30%; not modelled: a separate 2-turn timer"),
  "285_03": F("betting-chin.ts", "L4 3 stacks, 210%, consumes every stack for 42% ATK indirect each, L5 free Poison Blossom (1 stack) if the target survives"),
  "205_02": F("betting-zashiki.ts", "Initiative: +3 onibi at battle start"),
  "205_04": F("betting-zashiki.ts", "+3 onibi, sacrifices 20% of current HP"),
  "595_02": F("betting-hakuzosu.ts", "ally other than self (highest ATK): 20% lost HP recovered, Guardian Seal 2 turns (one per side): own-turn damage immunity, Talisman: Break on attackers (-30% damage, 8% of her max HP per turn); L5 Initiative seal; Onmyoji riders inert"),
  "595_03": P("betting-hakuzosu.ts", "needs an allied Seimei; replaced by Oath of Dream Mountain, which has no text in the data: never cast, she normal-attacks instead"),
  "347_02": F("betting-enmusubi347.ts", "random bond before each other ally's turn: match = +1 onibi and +1 Bond (max 7), miss = Bond Renewed (extra turn after hers, skills -3 onibi)"),
  "347_03": F("betting-enmusubi347.ts", "Sanctuary on the highest crit-damage ally, all allies +40% damage (+5%/Bond) and 9% (+1%/Bond) max-HP heal (can crit); L2 overheal shield, L3 +30 SPD, L4 Bond Renewed + self Sanctuary, L5 Initiative Sanctuary"),
  "390_01": F("betting-susabi390.ts", "L5: a normal attack in the realm adds 1 Starburst (max 6)"),
  "390_02": P("betting-susabi390.ts", "Starry River realm, 6 Starbursts (72% AoE indirect, +25% ramp up to 75%, 8% heal, Star Power), allies -20% normal-attack damage, self -40%, end +30% bar, L4 Initiative; L5 bursts with enemy passives suppressed; the prophecy is settled at the end of the enemy action; not modelled: the Star Power control cleanse"),
  "390_03": F("betting-susabi390.ts", "139% AoE + one 68% AoE hit per Star Power (all consumed); L4 adds 3 Starbursts in the realm"),
  "346_02": P("betting-seawatch.ts", "Focus after each enemy turn (Initiative 4, at 8: cleanse + Fishtail Cluster or +25% team bar), 80% ATK undispellable shield when none; not modelled: Riverflow Bind (no text)"),
  "346_03": F("betting-seawatch.ts", "3 Grudge on an enemy without Grudge, Fishtail Cluster until her next turn ends (+10% team bar, Surge stacks, heal 50% ATK x3 at <=50% HP after each ally turn, Surge 50%+3%/trigger (cap 80%) indirect, 150% on Grudge bearers, -30% / -60% non-crit damage taken)"),
  "371_02": F("betting-kawazaru.ts", "after the 3 papers: normal attacks apply -40% effect RES and +40% damage taken for 2 turns (contested)"),
  // Match 11 (wired through betting-m11.ts): Kagewani 375, Ebisu 268, Ootengu 217, Tamamonomae 300
  "375_02": P("betting-kagewani.ts", "60% Shadow Devour per enemy per cast (contested), 2 stacks -> 30% ATK burst + 3% max-HP self heal; not modelled: the burst ignoring shields (dealt as indirect damage)"),
  "375_03": F("betting-kagewani.ts", "L5 Shadow Bind base chance 50% (the 2x30% AoE + 80% hit is the generic path)"),
  "268_01": F("betting-ebisu.ts", "L5: +30% Carp Streamer action bar while it is on the field"),
  "268_02": F("betting-ebisu.ts", "30% onibi when attacked (once per enemy attack)"),
  "268_03": P("betting-ebisu.ts", "Carp Streamer summon (60% HP, 140% SPD, debuff/control immune): 40% max-HP heal before each ally acts, L2 dispel 2, L4 +20/+30 SPD aura, L5 +1 onibi per Carp turn; not recast while present. Assumptions: DEF 0; the Carp is a targetable summon (enemy single-target and AoE attacks hit it directly)"),
  "217_02": F("betting-ootengu.ts", "Shelter at battle start / turn end, 50% Heroic Bearing (+1% damage, cap 80, whole battle) per damage instance, L5 free Feather Blade Storm after a block"),
  "217_03": F("betting-ootengu.ts", "4 x 75% on all enemies, +1 Heroic Bearing and +5% bar per enemy hit, max 6 per cast"),
  "300_03": F("betting-tamamo.ts", "L5 chain: a kill by Foxfire / Fallen from Heaven casts the other for free at -20% damage per step (additive reading)"),
  // Match 12 (wired through betting-m12.ts): Greenwarden Shishio 551, Sungraced Hiyoribou 580
  "551_02": P("betting-shishio551.ts", "Forest Spirit marks on attacked enemies (steal 20% initial ATK at their attack start, max 3, -2 at their turn end; 15% push; 3 triggers), absorbed into Forest Hearts at his turn start (+20% RES, cap 3, 2 turns); L2 30% debuff/control immunity +1 heart, L3 13% max-HP heal per heart, L4 +60 SPD, L5 +10% bar; not modelled: Entangle's -60% bar-boost reduction"),
  "551_03": F("betting-shishio551.ts", "228% +25% per heart; with a heart 40% push, pushed to the end = Entangle 1 turn (cannot deal damage; L5 3 hearts: sure hit); 1 / 2 hearts = 1 / 2 extra random enemies"),
  "580_02": F("betting-hiyoribou580.ts", "30% of the other allies' damage as Rainbow Energy (cap 2400% initial ATK); before her turn up to 3 allies <70% HP healed 120% initial ATK each (energy-paid, conservative own-turn reading); L4/L5 block up to 60% / 90% initial ATK for the top-ATK ally / herself"),
  "580_03": F("betting-hiyoribou580.ts", "Thunder Doll on the top-ATK ally (+15% indirect echo), +720% initial ATK energy, Clear Sky Doll per 600% gained (removes freeze), L4 3-ally 120% heals x4 per window, L5 Upper Hand cast"),
  // Match 13 (wired through betting-m13.ts): Yumekui 257, Oko 309, Shiro 278, Bake-kujira 332
  "257_01": F("betting-yumekui.ts", "100% ATK; 20% base chance Sleep 1 turn of the bearer (the compiled 20% buff dispel stays)"),
  "257_02": F("betting-yumekui.ts", "his damage does not wake sleepers (battle wake-on-damage rule installed with him); every Sleep applied to any unit heals the lowest-HP-ratio non-summon ally 5% of his max HP"),
  "257_03": F("betting-yumekui.ts", "every enemy: 50% base chance Sleep for 1 or 2 (coin) bearer turns"),
  "309_02": F("betting-oko.ts", "attack start: 100% base chance +1 Serpent Shadow (-8% DEF per stack, max 3, 3 bearer turns); enemy non-conducted damage on her side: one 25% roll per damaged ally per enemy attack, at most 1 counter"),
  "309_03": F("betting-oko.ts", "216% +40% per Serpent Shadow stack (own attack-start stack included); Stun 1 bearer turn (100% base chance) on a 3-stack target"),
  "278_02": F("betting-shiro.ts", "an enemy shikigami dies: normal attack on a random enemy (pseudo turn; not while he cannot act)"),
  "278_03": P("betting-shiro.ts", "126% AoE (compiled); White Guard on all allies (one hit absorbed, +40% RES, 1 of his turns); dead allies' souls strike a random enemy for 100% of their ATK; not modelled: souls as units (their possible own turn during the 1-turn life)"),
  "332_01": P("betting-kujira.ts", "Defense stance, own turn: Bone Shield to all allies, 100% ATK, +true damage 10% target max HP (cap 120% ATK) if all already had it; not modelled: Offense-stance Whalebone: Open (no KB text, plain 100% hit)"),
  "332_02": P("betting-kujira.ts", "Defense stance: an unmarked ally hit by non-conducted enemy damage gets Bone Shield (-40% crit damage taken, gone at turn end after a crit) and he counters, 1 per turn; not modelled: Offense-stance Coordinated Assault (no KB text)"),
  "332_03": P("betting-kujira.ts", "Defense-stance aura +20% RES/DEF, ally turn end 80%: Bone Shield or (already marked) heal 15% lost HP (cap 120% ATK); cast: Offense stance, allies +30% bar, self +60%; not modelled: Offense-stance Circular Formation (no KB text: modelled as switch back to Defense)"),
  "371_03": P("betting-kawazaru.ts", "3 forms in KB order with a 15% max-HP undispellable paper shield; You're a Bad Guy 180% on the top-ATK enemy, Quick, Hide heals 31% ATK; not modelled: the forms' base effects and Stop Chasing Me's buff (no text)"),
  // Match 14 (wired through betting-m14.ts): Miakashi 552, Amezaiku 368, Kuro Mujou 211, Kyonshi Ani 233
  "552_02": F("betting-miakashi.ts", "enemy damage on her: +1 Karma on the attacker (-5% ATK per stack, max 3; uncontested reading); 50% to take 50% of a single-target hit on another non-summon ally (while actionable) + 6% max-HP heals on her and the lowest-HP ally"),
  "552_03": F("betting-miakashi.ts", "Luminous Lantern (compiled summon / recall / +2 onibi kept); L3 +40% DEF to non-summon allies, Soul Bind on 3-Karma enemies while the lantern is out (ends at the recall or her death), L5 dispel 2 per allied shikigami; the compiled ally 'remove any' / Karma on cast / unconditional bind removed"),
  "368_02": F("betting-amezaiku.ts", "takes 30% of the damage dealt to the lowest-HP-ratio ally (fixed damage from the attacker; not when he is the lowest)"),
  "368_03": F("betting-amezaiku.ts", "15% current-HP loss, Candied 3 bearer turns on an ally without Candied; he takes damage: 15% max-HP heal per bearer (3 per turn), overflow +8% bar to the bearer, L5 5% self heal"),
  "211_02": F("betting-kuromujou.ts", "a kill grants a new turn (one per action, kernel extra turn)"),
  "211_03": F("betting-kuromujou.ts", "128% to all enemies; >40% HP ratio: +50% crit and +50% damage, else -50% damage"),
  "211_01": P("betting-kuromujou.ts", "125% (compiled); KB target rule (lowest <30% HP, debuffed -20%); not modelled: Soul Chase replacement during a Life Reaping turn (no KB text)"),
  "233_02": F("betting-kyonshiani.ts", "+40% RES (L5); cast 125% + 30% Stun (compiled); an ally killed: free 125% cast on the killer with 100% base-chance Stun"),
  // Match 15 (wired through betting-m15.ts): Yamausagi 237, Ichimokuren 272, Akaname 361
  "237_02": F("betting-yamausagi.ts", "every non-summon ally +30% bar and Rabbit Dance +20% ATK for 2 bearer turns; L4 the lowest-bar ally +40%"),
  "237_03": F("betting-yamausagi.ts", "285% single target; 10% base Morph for 2 target turns (contested); L5 a landed Morph casts a free Rabbit Dance"),
  "272_01": F("betting-ichimokuren.ts", "125% + 100% steal of 20% of the TARGET's ATK for 2 turns (the compiled steal hit every enemy)"),
  "272_02": F("betting-ichimokuren.ts", "Wind Ward on one ally: shield 20% of his max HP for 2 bearer turns; on break/expiry 12% of his max HP to all enemies + push 20%; L4 free pre-battle cast on the top-ATK ally (unique); L5 debuff/control on the bearer pushes enemies 5% (3 per round)"),
  "272_03": F("betting-ichimokuren.ts", "all non-summon allies: 18%-of-his-max-HP shield for 2 bearer turns, +10% ATK / +15% RES; L4 re-cast +20% ATK / +30% RES 1 turn; L5 heal 80% of the remaining shield"),
  "361_01": F("betting-akaname.ts", "120% + -25% effect hit for 1 target turn (no written chance: betting resist policy)"),
  "361_02": F("betting-akaname.ts", "unique: after each enemy turn (not while unable to act, <4 Mold): dispel up to 3 dispellable debuffs/controls from one random ally carrying any, +1 Mold (-15% RES each; gained even with nothing to dispel), cleared at his turn end"),
  "233_03": P("betting-kyonshiani.ts", "coffin per dead ally (30% ally HP + share of 30% his HP, ally SPD), revives at 100% max HP on its next action; coffins never take a summon slot; coffins are targetable summons (enemies can destroy them); a coffin defeated: the remaining coffins +15% bar (a sacrifice is not a defeat)"),
  // Match 16 (wired through betting-m16.ts): Ignis Suzuhikohime 602, Omoikane 601
  "602_01": F("betting-suzuhiko602.ts", "stock compiled 125% single hit; KB AI fallback when onibi is short (2, or 3 after the replacement)"),
  "602_02": F("betting-suzuhiko602.ts", "battle-start Fire Curtain 280% ATK (Upper Hand, ends at her next turn start, no detonation), curtain 280% ATK regained after each active cast and detonating at her next action (65% of remaining to all enemies), 1 Heart Flame on every ally (+12% dmg / 12% DR per stack, stacks on her), transfers to her at her turn end (random, uncontrolled first) / when a bearer's controls are gone / on bearer death, L5 control-gone => detonating curtain + 30% bar, [Cast] removes controls"),
  "602_03": P("betting-suzuhiko602.ts", "designated ally's Heart Flame -> her + 20% bar on that ally, 3 x 50% to all enemies ignoring souls; once no other ally carries Heart Flame: permanent Heavenly Fire Shatters Delusion (unlock +100% bar and own controls removed, 3 onibi, 3 x 50% AoE + 240% hit, souls ignored, control immunity through her next turn); not modelled: the 240% hit's target is unwritten (main target used)"),
  "601_01": F("betting-omoikane.ts", "120% ATK (compiled); L5 +1 Faith (Omoikane's AI never casts it)"),
  "601_02": F("betting-omoikane.ts", "unique per side: +1 Faith per turn passing (any unit, normal/extra turns) in which no ally cast a 妖术 (active skill other than the normal attack; his own Eternal Flame turns give none); cap 12 => removed, every ally gets an undispellable shield of 16% of Omoikane's max HP for 2 bearer turns; L4 extra turn for the top-ATK Flame of Intellect carrier; Enlightenment (while Flame is on his side): each 妖术 hit of a Flame carrier or Fire-type ally (601/592/255/205/602) => he deals FIXED damage 20% of it to that target, max 40 per action, capped per target per action at 2400% of his battle-start ATK"),
  "601_03": F("betting-omoikane.ts", "lose 24% current HP (HP loss, not damage), undispellable shield = HP lost (replaces previous), +3 onibi, Flame of Intellect +60% crit damage (additive) lasting until dispelled; L5 first strike at battle start on the top-ATK ally shikigami"),
  // Match 17 (Blue, wired through betting-m17.ts): Momiji 231, Moonclipse Vampira 599
  "231_02": P("betting-momiji231.ts", "every non-indirect hit she deals puts Red Maple Doll (2 bearer turns) on the target; after the bearer's normal attack 50%: indirect 18% of its current HP (cap 250% her ATK); L5 bearer casts an onibi skill: 50% -1 onibi; a bearer dies: every enemy doll consumed, 42% ATK indirect AoE per doll; not modelled: the older per-level doll numbers (22%-30%, 60%-80% chance) in the KB upgrade lines"),
  "599_01": F("betting-vampira599.ts", "1 bat: 100% with 100% lifesteal, 1 Devour; bats count toward This Body Is Night"),
  "599_02": F("betting-vampira599.ts", "unique: Devour steals 6% max HP per stack (10 stacks, cap 600% start ATK, 2 target turns); each max-HP gain +20 SPD / 8% DR (5 stacks, until her next turn end); L2 >25% max-HP hit on an enemy => 1 bat; L3 ally death => 2 bats on the killer; L4 attacked => 1 bat on the attacker; cast heal compiled (+2 bats)"),
  "599_03": P("betting-vampira599.ts", "3 bats x 100% with lifesteal; 12 bats => form: controls removed, free Eclipse Crown, again every 16 bats; form +0.3% dmg per 1% HP-ratio gap; Eclipse Crown 3 x 108% + 178% AoE ignoring souls/passives, 150% lifesteal, +30% AoE per dead enemy (max 2); not modelled: the Hien'enma unit occupying the slot (only its AoE bonus)"),
  // Match 17 (Red): Kusa 238 (Hotarugusa), Miketsu 304
  "238_01": F("betting-hotarugusa.ts", "125% + lifesteal 30% of the damage dealt (compiled 30% max-HP heal removed); L5 doubled outside her own turn (counters)"),
  "238_02": F("betting-hotarugusa.ts", "when attacked (direct damage): heal 19% ATK once per attack; attacker ATK lower than hers => -30% damage taken and a counter (1 per turn, 5 between her own turn starts)"),
  "238_03": P("betting-hotarugusa.ts", "104% ATK heal to all allies + Photosynthesis 2 bearer turns (26% ATK heal after each bearer action, first indirect damage per turn converted to recovery); Blessing Seeds: 2 on her (+60% base ATK each), each cast gives a new seed to the lowest-HP-ratio ally without one (max 5), carriers recover the heal she receives; not modelled: whether a given seed leaves her (read as a new seed)"),
  "304_01": F("betting-miketsu.ts", "100% compiled; Demon Seal: after each enemy action 5% (40% in barrier) 100% strike on it (no soul trigger, its side's passives silent) + one-roll silence / seal / suppress / -75% healing 1 turn"),
  "304_02": F("betting-miketsu.ts", "Upper Hand barrier at battle start; barrier until her next turn start (Demon Seal 40%), +4 talismans per cast (cap 12): each +3% DEF, +2% damage, +1 SPD to all allies, aura cleared on her death"),
  "304_03": F("betting-miketsu.ts", "195% x (1 + 25% per talisman), consumes all talismans"),
  // Pool (wired through betting-pool.ts): Inari Miketsu 326
  "326_01": F("betting-inari.ts", "95% + one random of silence / seal / suppress / bound feet (100% base, effect hit / resist), 1 turn; <10% HP enemy targeted first"),
  "326_02": F("betting-inari.ts", "Sun barrier until her next turn start (or her death): allies +20 SPD / +20% RES; after each ally turn end the front-most other ally +25% bar and dispel of its first dispellable debuff / control (none when its bar is locked); tips_11 unique effect moot (one copy per lineup)"),
  // Pool: Yamalord Enma 385
  "385_01": F("betting-enma.ts", "125% + 60% base chance 1 Enma's Eye (1 bearer turn; 3 stacks => Evil Spirit Sentence until the end of the bearer's next turn: normal attack only that turn, Enma -5% SPD each)"),
  "385_02": F("betting-enma.ts", "Book = 30% of the non-summon allies' battle-start max HP after each of her turns, lowered by enemy damage; consumed / non-summon ally killed => free Realm on the damage source, or (controlled) remove her controls + 30% bar; 5 uses per Enma turn; L5 Eye after an enemy turn when no enemy has a Sentence; reading: one Sentence per unit"),
  "385_03": F("betting-enma.ts", "256% single target (compiled AoE targeting fixed), 70% morph 1 turn, 60% 2 Eye on every enemy, L5 morph missed => 100% 1 Eye on the target"),
  "326_03": F("betting-inari.ts", "Moon barrier until her next turn start (or her death): allies +30% ATK / DEF, self +30 SPD / +30% RES; after each enemy turn end Fox Bell on it (no soul trigger, enemy passives silent), debuff 2 turns; Upper Hand at battle start"),
  // Pool: Ki 392 (season variants and Great Burial from the Vietnamese translation the user supplied, 2026-12-10)
  "392_01": F("betting-ki.ts", "125% compiled (no crit: see 392_02); <20% HP enemy targeted first"),
  "392_02": F("betting-ki.ts", "no crit, +1% damage / +0.5% crit RES per 1% crit DMG above 150%; cast: lose 24% max HP (keeps 1), Corner 3 Ki turns (heal / recovery blocked except Spring), +1 Turning Seasons (max 4, +5% ATK, each gain = 1 lethal-hit immunity charge), season change => Seasonal Renewal 2 turns (non-lethal hits undone; L2 -1% damage taken per 1% HP lost), same season => +1 onibi; allied onmyo skill in the Corner => Seasonal Spirit at the action end (lowest-ratio non-summon enemy, max 3, 3 hits of 40% / Autumn 120% after each normal turn); Spring: heal self 24% / allies 8% on opening, ally + Ki 8% per allied onmyo skill; L5 Upper Hand Spring; Summer / Winter not modelled (the AI only casts Autumn); readings: no Renewal on the first cast, Ki's own opening cast attaches a Spirit, Spirits vanish with Ki"),
  "392_03": F("betting-ki.ts", "3 x 30% all + 1 x 120% on the lowest-ratio enemy per 24% HP lost; at 4 Turning Seasons Great Burial: 3 x 40% all + 120% on the 3 lowest-ratio enemies per 24% lost; L5 every Spirit hits its bearer once at the cast (no hit used up)"),
  // Pool: Kotodama 399 (Deceptive Silence = "the skill has no effect" from the Vietnamese translation, 2026-12-10)
  "399_01": F("betting-kotodama.ts", "125% compiled + L5 20% base Silence 1 turn (bearer's turns)"),
  "399_02": F("betting-kotodama.ts", "immune to Silence; first Righteous Flame +1; Ink Spirit (max 8, +8% RES / 6% DR each): +1 per non-summon enemy turn end, +2 when the enemy gains >3 onibi at once, L3 Upper Hand +3; at 8 (unless unable to act) all consumed => Spoken Manifest out of turn: L2 Word Shield 14% max HP 2 turns, 115% to all enemies, 2 Righteous Flame; Righteous Flame (enemy bar, max 5): infects onibi, shortfall => 80% + 100% base Silence on the front non-summon enemy, onibi + flame <= bar cap, paid first, 30% x points per non-summon enemy turn end, whole cost in flame => Deceptive Silence (nothing happens); readings: unbacked flame still added, flame stays after her death (its damage stops), >3 = actually gained"),
  "399_03": F("betting-kotodama.ts", "210% all compiled, then 2 Righteous Flame; L2 non-summon allies +30% ATK on normal attacks 2 turns; L3 per flame point spent by an enemy cast 40% base Silence on the caster (lasts through its next turn); L5 -30% damage of that cast per point; monster lines skipped"),
  // Pool: Kamikui 221 (awakened True Face bar line from kamigame.jp, JP server, 2026-12-10; absent from the KB)
  "221_01": F("betting-kamikui.ts", "120% compiled; <20% HP enemy targeted first (KB, compiled)"),
  "221_02": F("betting-kamikui.ts", "100% base Sleep 1 turn of the bearer (effect hit / RES contest; compiled SOURCE_TURN control removed); tips_102 wake-on-damage rule installed with her (betting-yumekui.ts's rule runs instead when present)"),
  "221_03": F("betting-kamikui.ts", "104% all compiled; awakened: every living enemy's action bar -30% after the hit; readings: unconditional (no chance written), bar locks still stop it"),
  // Pool: Koi 206
  "206_01": F("betting-koi.ts", "115% + L3 dispel 1 buff status on the target (mount order); KB target: HP ratio (buffed units -20%) below 20% first"),
  "206_02": F("betting-koi.ts", "non-summon allies: shield 18% of Koi's max HP + Effect HIT +10%, 2 bearer turns, shield and buff end together, recast replaces; L5 indirect damage -50% while it lasts; readings: Koi's max HP, buff ends with the shield"),
  "206_03": F("betting-koi.ts", "100% base Bind 2 bearer turns + -20% crit; cage = undispellable shield of 180% Koi ATK on the target, broken => Bind ends, Bind gone => cage gone; L2/L4 63% ATK after each bound enemy turn (Koi alive, absorbed by the cage first); readings: crit cut tied to the Bind, 'after the turn' = bearer's turn"),
  // Pool: Hiyoribo 297
  "297_01": F("betting-hiyoribo297.ts", "125% compiled (kept)"),
  "297_02": F("betting-hiyoribo297.ts", "sunlight energy in the doll (cap her max HP): 25% of damage dealt by non-summon allies (her own included) + 20% of heals received by enemies; after each enemy turn the lowest-HP-ratio non-summon ally is healed min(energy, 30% of lost HP), paid from the energy; compiled 30% max-HP heal slot removed; readings: 'deals' damage (Global text), no storage while the doll is sacrificed"),
  "297_03": F("betting-hiyoribo297.ts", "non-summon ally death (her passive not sealed, doll present, she alive) => every doll of the team sacrificed, 1 random dead non-summon ally revived at 100% max HP, L4 100% of the energy shared evenly as heals among living non-summon allies; doll reborn after 3 of her turns (4, L5 -1); cast: doll present => +40% (L3) of her max HP energy, sacrificed => rebirth -1; KB AI (always) compiled; readings: no self-revive, '4 turns' = her own turn ends"),
  // Pool: Hoshiguma Doji 342
  "342_01": F("betting-hoshiguma.ts", "100% compiled; empowered by the last 342_03: 40% base Confusion 1 bearer turn; then target Confused => L5 100% it performs a normal attack at once (pseudo turn, no status tick); KB target <20% HP first (compiled)"),
  "342_02": F("betting-hoshiguma.ts", "immune to Confusion; hit by an enemy normal attack while able to act: L5 45% dodge (damage + carried debuffs/controls of that attack) + Confusion 1 bearer turn on the attacker (RES contest); any Confusion gone +10% bar, dispelled +20%; compiled bar rows removed"),
  "342_03": F("betting-hoshiguma.ts", "5 Target of All on a random enemy (until battle end; +20% normal-attack damage taken, Confused units' priority target, -1 per normal-attack action, counters an allied attacker with a higher HP ratio), then L5 40% base Confusion 1 bearer turn on every enemy, next 342_01 empowered; KB AI cast always (compiled); readings: HP ratio comparison, 5 stacks added (no cap), counter decided before the stack is consumed"),
  // Pool: Dodomeki 293
  "293_01": F("betting-dodomeki.ts", "120% compiled; target in Gaze State => state extended by 1 bearer turn; KB target <20% HP first (compiled)"),
  "293_02": F("betting-dodomeki.ts", "each enemy crit damage (any target) 80% (L5) to open a demon eye, 5 => free Eyes of Curse (pseudo turn), eyes closed; unable to act / chained => eyes stay open, retried at the next enemy crit; sealed by passive suppression; compiled passive-runtime counter (off by default, 40%) removed"),
  "293_03": F("betting-dodomeki.ts", "2 onibi (3, L5 -1); 100% base Gaze State on every enemy, 1 bearer turn (2 in its own turn); gazed unit's own-turn action => Evil Light: 3 onibi + indirect 244% (L4) of Dodomeki's ATK to itself, short of onibi => action lost, unable to act => nothing; compiled '+3 onibi' removed; KB AI hand-written (ungazed enemy and affordable => cast, else basic); readings: Evil Light hits the bearer with her ATK, L5 lowers her cost not Evil Light's, counters / triggered casts not replaced"),
  // Pool: Kamaitachi 261
  "261_01": F("betting-kamaitachi.ts", "120% (compiled ratio, damage loop replaced) + 20% base (effect hit / RES contest) one random of DEF -30% 2 turns / Stun 1 turn / 5% own max-HP indirect tick at each turn start for 2 turns; bearer turns (+1 if it lands in the bearer's own turn); KB target <20% HP first (compiled); readings: pick rolled before the chance, tick = bearer's max HP"),
  "261_02": F("betting-kamaitachi.ts", "each of his turn ends (normal or new): 30% (L5) new turn (kernel/extra-turn.ts), chains, also while controlled; sealed by passive suppression; readings: chaining, pure chance"),
  "261_03": F("betting-kamaitachi.ts", "every living ally (himself included): Second Brother's Whistle +25% ATK (L5) and Third Brother's Whistle +20% RES (L4, flat), 2 bearer turns, recast refreshes; L3 +30% action bar to every living ally; compiled 15% / 10% slots removed; KB AI hand-written (no ally with Second Brother's Whistle and affordable => cast, else basic; compiled row unresolved: 呼啸 vs 呼哨)"),
  // Pool: Azurestorm Ichimokuren 327
  "327_01": F("betting-azurestorm.ts", "100% (L5, compiled); then a 60% ATK Wind Shield on himself, or (already shielded) on the lowest-HP-ratio ally without one; Wind Shield: not dispellable, <= 600% of his initial ATK, 3 bearer turns (+1 in the bearer's own turn), +15 SPD to the caster per existing one, lost (broken / expired / bearer dead) => caster +12% bar; KB target <10% HP first (compiled); compiled permanent shield removed; readings: one Wind Shield per unit, a re-grant keeps the larger and restarts the duration"),
  "327_02": F("betting-azurestorm.ts", "2 onibi; cast: 217% (L2) ATK Wind Shield on the ally target + the other lowest-HP-ratio ally without one; KB target: ally without a Wind Shield first (lowest HP ratio); passive (unique per side, sealed by passive suppression): end of every action, if he can act, 217% Wind Shield on the lowest-HP-ratio ally below 40% (L3), cooldown 2 of his turns (L3); -5% damage taken per allied unit with any shield (max 30%); L4 another ally gains any shield => 50% of it as his own Wind Shield; L5 per 1% initial crit above 100%: Wind Shield bearers -2% damage taken (max 40%), he +2% crit DMG; readings: passive shield 217% / 3 turns, any shield counts, initial crit at install"),
  "327_03": F("betting-azurestorm.ts", "3 onibi; L4 first: allies with a Wind Shield heal 35% of its remaining absorption; 174% (L3) ATK to every enemy, then one 174% hit on a random enemy per allied Wind Shield, -20 points per earlier random hit on the same target; L5 after the cast: his Wind Shields restart their duration and are raised to 72% of their initial absorption; KB AI hand-written (every ally has a Wind Shield and affordable => cast; otherwise Guard if affordable, else basic); readings: repeats count random hits only"),
  // Pool: Guardian Ubume 354 (Feather Thought = +5% ATK per stack, max 5, from kamigame.jp, JP server, 2026-12-10; absent from the KB)
  "354_01": F("betting-ubume354.ts", "125% (L5, compiled ratio, damage loop replaced); normal-attack counter (own turn and assists), 2 at battle start: after every 3 the next normal attack is Ink Shadow Sword Light on the same target at full damage (L5), no onibi, counter back to 0; KB target <20% HP first (hand-written target hook: the compiled row never resolved); readings: the replacement resets the counter, assists count"),
  "354_02": F("betting-ubume354.ts", "unique per side; each of her turn starts (normal or new) +2 Feather Grant (no cap); each ally's first normal attack in a turn on a still-alive enemy => she assists (pseudo turn, Ink Wind on the same enemy, statuses not ticked) and consumes 1 Feather Grant, then that ally +1 Feather Thought (+5% ATK, max 5, until battle end); no assist while she cannot act; sealed by passive suppression; compiled 2-stack 3542_1 slot removed; readings: no Grant cap, per battle turn, summons excluded, Feather Thought not dispellable"),
  "354_03": F("betting-ubume354.ts", "3 onibi; 130% (L4) to every enemy, then 3 x 74% (L4) to the selected target, or the highest-HP enemy if Ink Shadow defeated it; L5 sword qi +10% per Ink Shadow crit and +15% per enemy it defeated (additive); KB AI cast always / target highest HP (compiled); readings: sword qi stops if its target dies mid-volley"),
  // Pool: Nezuko Kamado 360
  "360_01": F("betting-nezuko.ts", "100% (L5, compiled); damage absorbed by shields counts double (final += min(final, shields / 2)), also for Punch and Kick; L5 while asleep: recovers 10% max HP after every turn end (any unit), Sleep removed before her own turn starts, Sleep also ends when she takes damage; compiled 1-turn Demonization mark removed; readings: Punch and Kick = Leg Kick's max-level numbers, shield bonus = doubled damage to shields"),
  "360_02": F("betting-nezuko.ts", "0 onibi (1, L5 -1, compiled); sacrifices 10% (L2) current HP; ally target +50% bar (compiled pull landed on Nezuko herself: moved to the kit); L3 dispels/removes 1 control effect; L4 +50% Crit DMG until the bearer's next turn end; target Tanjiro Kamado 359 => he gains a new turn; KB target: ally with the most debuffs (first on a tie); readings: never targets herself"),
  "360_03": F("betting-nezuko.ts", "3 onibi; only outside Demonization; Demonization for 2 of her turns, casting turn included (+100% Crit DMG L2, +100% Crit RES L3); after every enemy turn (normal / new) Punch and Kick (pseudo turn, statuses not ticked) on the enemy at the front of the action bar other than the one that acted, not while unable to act; L4 controlled at that moment => removes 1 control instead of attacking; end => Sleep 1 turn, L5 every enemy she attacked meanwhile -40% bar; compiled three 1-turn marks removed; KB AI hand-written (not demonized and affordable => cast, else Blood Burst on another ally, else Leg Kick; compiled Blood Burst row unresolved); readings: casting turn counted (duel AI note 3-2-3 cycle), 'another enemy' excludes the actor (none left => no attack)"),
  // Pool: Zen Ungaikyo 393 (All Dharmas Are Void cooldown 2 from the Vietnamese translation onmyojicltl.wordpress.com, 2026-12-10; absent from the KB)
  "393_01": F("betting-zenungaikyo.ts", "125% (L5, compiled); L5 then every debuff / control / enemy common mark on her loses 1 turn (expires at 0); KB target <20% HP first (lowest ratio)"),
  "393_02": F("betting-zenungaikyo.ts", "3 onibi; passive (unique per side, sealed by passive suppression): battle start every non-summon ally +25% Effect RES; -1 onibi on her skills per 30% of her max HP lost; at each of her turn starts (able to act) the living non-summon allies' HP is shared to one equal ratio; cast: the ally target's debuffs / controls / enemy marks lose 1 turn, +30% (L4) of her initial Effect RES for 2 of its turns, +30% bar (L3) or +100% (L5) when nothing was shortened; KB target: most debuffs, else (reading) highest-ATK other ally; readings: initial RES at install, statuses without a turn count not shortened"),
  "393_03": F("betting-zenungaikyo.ts", "3 onibi, cooldown 2 of her turns; non-summon allies lose 50% current HP, Divine Mirror's Protection = undispellable shield 50% max HP + 60% RES (L2); end of her 2nd turn after the cast: Flip (HP := max - HP, floor 20% L3), protections removed, 75% (L5) of the shield left healed; cooldown: allies +25% SPD; protection gone (broken or removed) => her +10 SPD 1 turn; compiled 3931_1 slots and the ally buff purge misparse removed; KB AI hand-written (off cooldown and affordable => cast, else Clear Mind, else basic); readings: Flip timing (3-2-2 cycle), heal is a normal heal, she dies => no Flip, speed ends"),
  // Pool: Yamawaro 243
  "243_01": F("betting-yamawaro.ts", "120% (L5, compiled); each hit rolls Monstrous Strength; KB target <40% HP first (compiled)"),
  "243_02": F("betting-yamawaro.ts", "passive (sealed by passive suppression): every hit of Rock Crusher / Mountain Breaker on an enemy that survives it, 8% base chance (effect hit / RES contest, immunity) to Stun it for 1 bearer turn (+1 if it lands in the bearer's own turn); no re-roll while it carries his Stun; indirect / soul / support damage never rolls; compiled control slot of the never-cast passive removed; readings: one roll per hit (not per cast), no refresh"),
  "243_03": F("betting-yamawaro.ts", "3 onibi; every enemy 3 x 43% (L5, compiled), each hit rolls Monstrous Strength; KB AI cast whenever affordable (compiled)"),
  // Pool: Komatsumaru 290
  "290_01": F("betting-komatsumaru.ts", "125% (L5, compiled); KB target <30% HP first (compiled)"),
  "290_02": F("betting-komatsumaru.ts", "passive (sealed by passive suppression / Morph): enemy damage other than Conduction, 25% (L5) to hide behind the highest-HP other living ally => that damage cancelled; single-target hit => the ally takes 80% as fixed damage from the attacker and the debuffs / controls the attacker put on her in that action (same turns / stacks), AoE => those effects removed; on a hide 50% base Provoke on the attacker, 1 bearer turn (+1 in its own turn); readings: one roll per attacker action, no ally => no hide, ally damage = 80% of the hit computed on her, indirect damage only dodged, effects moved without a new RES contest, immediate effects (bar, onibi) not undone"),
  "290_03": F("betting-komatsumaru.ts", "3 onibi; 4 stomps x 187% (L5): the 1st on the target, the rest on random living enemies (repeats allowed); 42% base Morph 1 bearer turn; repeat stomp on the same target: damage x0.6 per earlier stomp (multiplicative), 20% chance, Morph landed again in the cast +1 turn up to 2; compiled SOURCE_TURN Morph removed; KB AI cast whenever affordable (compiled)"),
  // Pool: Taishakuten 363 (Feast of the King illusion effects from the Vietnamese translation onmyojicltl.wordpress.com, 2026-12-10; absent from the KB)
  "363_01": F("betting-taishakuten.ts", "125% (L5, compiled); KB target <20% HP first (compiled)"),
  "363_02": F("betting-taishakuten.ts", "2 onibi; cast: 100% base Golden Lotus (effect hit / RES contest) on the highest-current-HP enemy (KB target), one enemy at a time, never on a Taishakuten, 2 (L5) bearer turns; lotus: dispellable debuff mark counted as a control, bearer's turns controlled = forced basic attack on the highest-current-HP unit of his side, L2 -80% ATK in its own turns, L4 basic attack in its own turn => his side +1 onibi (once per turn); while it exists he is immune to controls, each skill blocked costs the lotus 1 turn; lethal damage on him => lotus removed, hit blocked, 5% max HP; he dies => lotus removed; passive (unique per side, sealed by passive suppression): his turn start, if able to act, opens Feast of the King until he dies: his side -3% SPD per living enemy shikigami, every enemy turn start +30% bar to his side's unit closest to the end of the bar; L3 illusion not open at his turn end => +50% bar; compiled 1-turn status removed; readings: control = forced basic on his pick, illusion numbers from the Vietnamese page"),
  "363_03": F("betting-taishakuten.ts", "3 onibi; 159% (L4) ATK to every enemy, then 100% ATK heal on himself and the other lowest-HP-ratio ally (compiled self-only heal removed); L5: his Golden Lotus disappears => his controls cleared, at the next turn start a free cast at -40% damage and healing with enemy souls / passives suppressed; KB AI hand-written (no enemy carries his lotus => Immaculate Lotus, else this, else basic); not modelled: the Vietnamese page's 2 extra hits on the lotus target (absent from the KB)"),
  // Pool: Shuten Doji 219
  "219_01": F("betting-shuten219.ts", "125% (L5, compiled ratio) x (1 + Madness stacks) hits on the target, 1 hit when counterattacking (engine counterAttack path); target dead => remaining hits on random living enemies; in Demon King's Advent every hit has 30% (L5) lifesteal; compiled 1-turn 2192_1 on every attack removed; KB target >40% HP first (compiled); readings: Hoshiguma's forced counter not recognised, re-target on kill"),
  "219_02": F("betting-shuten219.ts", "passive (gains sealed by passive suppression): Madness max 4, undispellable, -15% damage taken per stack (L4; L2/L3 superseded); end of each of his actions 50% +1; attacked by an enemy 25% +1 (one roll per attack, not indirect / soul / reflect / status ticks); L5 Upper Hand +2; compiled status slots removed; readings: counters count as actions, DR stays while sealed"),
  "219_03": F("betting-shuten219.ts", "3 onibi; heal 30% max HP + 50% bar (compiled, kept), then Demon King's Advent 3 of his turns (casting turn included): immune to control and banishment, attacks 30% (L5) lifesteal; his turn start controlled => all controls removed (not Frostbite) + 1 Madness; end of any turn below 30% HP and not in Advent => controls removed + the same effects at once (free, out of turn); compiled 'remove every ally status' purge and status slots removed; KB AI (HP >25% basic, else this) compiled, kept; readings: auto-cast free / not an action, Advent dispellable, lines not sealed by passive suppression"),
  // Pool: Fukengaku 379
  "379_01": F("betting-fukengaku.ts", "125% (L5, compiled); KB target <20% HP first (compiled); every cast consumes all his Peak Pattern stacks after the hit: Cloud => every living ally +3% non-crit damage dealt per stack (total cap 15%, repeat triggers add and refresh), 2 turns (passive L5); Mountain => per stack, heal every living ally 100% of his initial DEF + L3 dispel 1 control (first) or debuff from a random ally; L5 +50% Effect RES 2 turns on himself; readings: consumed after the hit, '6000% DEF' cap ignored, +1 turn when landing in the bearer's own turn"),
  "379_02": F("betting-fukengaku.ts", "passive (unique per side, sealed by passive suppression): in the Mountain Trek barrier each ally Cloud Robe gain => +1 Cloud, each Mountain Hue gain => +1 Mountain (cap 5 each, marks); L2 his turn start 50/50 +1 Cloud or Mountain; L4 先机 +1 of each; L3 / L5 via the consumption (379_01); compiled status slots removed"),
  "379_03": F("betting-fukengaku.ts", "3 onibi (unique per side): Mountain Trek barrier until his 3rd own turn start after the opening (closes on his death); L5 先机 opens it free; allies' own turns: first action in the barrier => Cloud Robe (ATK +200% of his initial DEF, cap 40% of the ally's initial ATK) before the hit, later same skill as the previous turn => Cloud Robe, otherwise (incl. no action) => Mountain Hue at the action end (shield 350% of his initial DEF + 30% Effect RES, to the end of its next turn); L2 his side -25% crit damage taken, L3 +25% non-crit damage dealt, L4 allies ATK +50% of his initial DEF (cap 20% own initial ATK); compiled kernel field (global-turn expiry) and status slots removed; KB AI hand-written (no barrier on his side => this, else basic); readings: barrier count, opening turn not an ally action, counters ignored, summons excluded from buffs"),
  // Pool: Void Menreiki 366 (Thread Eye ignition damage / grudge cap and Breath of Samsara from the Vietnamese translation onmyojicltl.wordpress.com, 2026-12-10; absent from the KB)
  "366_01": F("betting-void-menreiki.ts", "125% (L5) ATK indirect damage (compiled, kept); attacks ignore 50 DEF per Faceless (+200 in Black Light, 15% lifesteal there)"),
  "366_02": F("betting-void-menreiki.ts", "0 onibi; passive (unique per side, sealed by passive suppression): any non-summon death (either side, not herself) => +1 Faceless (max 7, 50 DEF ignored each); lethal damage outside Black Light => prevented, enters Black Light; L4 no Faceless between her turn end and next turn start => +1 at that turn's end; [Cast] gated to >= 4 Faceless and not in Black Light: ignites her Thread Eye, enters Black Light, L5 new turn; Black Light (permanent): Thread Eye removed, own debuffs / controls removed, 100% HP, Dream Void Realm => Breath of Samsara ((1 + Faceless) x 63% indirect on the lowest max HP enemy incl. summons, kill => rest on the lowest HP enemy, 3 onibi), +200 DEF ignore, 15% lifesteal, L2 every ally +5 SPD per Faceless; compiled status slots removed; readings: deaths of both sides count, KB +5 SPD (wiki +10)"),
  "366_03": F("betting-void-menreiki.ts", "3 onibi; ignites her Thread Eye if any, then Thread Eye on ONE enemy (KB target: highest current HP, non-summon first; compiled 1-turn eye on every ally and ally targeting removed) + 25% bar to every ally; Thread Eye: -20% DEF, ignites after 3 bearer turns or on recast / Two Faces = indirect damage equal to the grudge (DEF / crit apply); grudge: L2 her turn start +131% her ATK, L3 +20% of her side's damage on enemies, L4 30% of damage she takes negated and recorded; cap 40 x her side's base ATK (wiki); L5 re-possessing the same target seals its passives until the end of her next turn (undispellable); KB AI hand-written (Black Light => Breath of Samsara; >= 2 allies alive => this; alone with >= 4 Faceless => Two Faces; else basic); readings: ignition DEF / crit, L4 any source"),
  // Pool: Ninja Yamausagi 377 (Rabbit Ninja Dance!! sub-skill 3774 absent from the KB / Global text: user-provided vdlonmyoji-web.vercel.app/data/hero/377.json, +10% bar, +10% ATK (20% at L3) 2 turns)
  "377_01": F("betting-ninja-yamausagi.ts", "2 x 65% ATK (L5, compiled, unchanged)"),
  "377_02": F("betting-ninja-yamausagi.ts", "2 onibi (unique per side); [Cast] 3 Bunny Bombs on the enemy side (cap 9); an enemy (summons included) passing 50% of the bar sets one off: 150% ATK, L2 ignores 150 DEF, L4 -30% Effect RES 1 turn (contested); if she is actionable => Rabbit Ninja Dance!! (every ally +10% bar, +20% ATK L3, 2 bearer turns (+1 in its own turn); vdlonmyoji 377.json) + 1 Dream Ninjutsu (cap 9, mark); passive counter (sealed by passive suppression): 5 (L5) non-summon enemy own turns => dispel 1 dispellable control on herself, else (not unable to act) free 2-bomb Bunny Array; compiled 'dispel 1 ally status' purge and status slot removed; KB AI hand-written (Dream Ninjutsu < 9 => this); readings: crossings checked at each turn start, bombs only while she lives, counter from the battle start"),
  "377_03": F("betting-ninja-yamausagi.ts", "3 onibi; L2 +30% Effect HIT on herself (2 turns + casting turn) first, 30% (L5) base chance to Morph the chosen enemy 1 turn (bearer's turns; compiled SOURCE_TURN Morph removed), then 160% ATK x (1 + 20% per Dream Ninjutsu) to every enemy; afterwards all Dream Ninjutsu consumed, L4 +1 bomb; KB AI hand-written (Dream Ninjutsu 9 => this, unaffordable => basic)"),
  // Pool: Shiro Mujou 210
  "210_01": F("betting-shiro-mujou.ts", "120% (L5, compiled ratio) on the target, then 100% base chance (effect hit / RES contest) of -40% healing received for 2 bearer turns (+1 in its own turn; a recast refreshes, never doubles); KB target <20% HP first (compiled); KB AI: basic when the ultimate is unaffordable (compiled)"),
  "210_02": F("betting-shiro-mujou.ts", "1 onibi; passive (sealed by passive suppression): a non-summon enemy defeated => +50% bar; [Cast] a white imp at every dead non-summon enemy position not yet occupied: 30% (L5) of his base HP, 90% (L5) of his base ATK, his base SPD, no summon slot / onibi gauge; its next turn start: sacrifices itself, 100% of its ATK indirect damage to every enemy; the occupied enemy cannot be revived until the imp leaves; compiled cast-time 100% indirect hit and 50% bar shift removed; the KB AI never casts it; readings: imp SPD / bar position / no crit"),
  "210_03": F("betting-shiro-mujou.ts", "3 onibi; 3 x 32% ATK on every enemy, each hit 100% base chance of a Lv.4 Poison (1 bearer turn, max 3 per Shiro, -10% SPD once, indirect damage taken counts as -40 DEF per Poison); then Life Taker on every enemy (no written chance, RES contest) for 2 (L5) bearer turns: end of each of the bearer's own turns 182% (L4) of his current ATK indirect damage, also after his death; compiled immediate 182% hit and inert 99_1 / 2104_1 slots replaced; KB AI unconditional (compiled); readings: Poison stacking, SPD once, tick timing; not modelled: the forced indirect crit when Poison takes DEF to 0"),
  // Pool: Karasu Tengu 218
  "218_01": F("betting-karasu-tengu.ts", "100% (L4, compiled ratio); then 50% (L5) chance to Challenge the living non-summon ally other than himself with the highest initial ATK (basic attack on the same target; L4 its controls cleansed first); KB target highest HP ratio first (compiled)"),
  "218_02": F("betting-karasu-tengu.ts", "passive (sealed by passive suppression): another ally's basic attack (Challenge / counter basics included) => his bar +5%; his turn start 100% (L3) dispel / remove 1 control on himself, L5 + 1 control on a random other ally carrying one; L4 a Challenged ally loses all its controls first; Frostbite never cleansed; compiled bar pull / purge slots removed; readings: the bar pull is his (Global text says 'their'), his own basics excluded, initial ATK = battle-start panel"),
  "218_03": F("betting-karasu-tengu.ts", "3 onibi; every living enemy once in HP-ratio order (lowest first, fixed at the cast), 143% (L4) x (1 + 20% per non-summon enemy fewer than at the battle start, max +100%, re-read per hit); after each hit on a surviving enemy 50% (L5) chance to Challenge the highest-initial-ATK living non-summon ally (himself included) against it; KB AI (>= 2 enemies or onibi > 5 => this, else basic) compiled, kept; readings: self included, bonus per hit"),
  // Pool: Kinnara 353 (the five melodies' effects from the Vietnamese translation onmyojicltl.wordpress.com and kamigame.jp, JP server, 2026-12-10; absent from the KB)
  "353_01": F("betting-kinnara.ts", "115% (L4, compiled ratio) on the target; L5: then the effect of the previously played melody (any round; not counted as played, no L2..L4 riders); KB target <20% HP first (compiled)"),
  "353_02": F("betting-kinnara.ts", "1 onibi, L5 -1 => 0; 2 of the 5 melodies offered at random each turn (awakened), the cast plays one: Gong · Crimson Mist 100% ATK + 100% base Isolation (RES contest, 2 bearer turns, at most 1 isolated enemy; marker only), Shang · Yamabuki 5 x 90% ATK on random enemies with enemy souls suppressed, Jue · Shrine Blossom Glow every ally +10% bar and +40% Crit DMG 2 turns, Zhi · Warm Breeze every ally healed 80% ATK and +40% DEF 2 turns, Yu · Clarity +1 onibi and 1 debuff / control dispelled on every ally, fewer than 3 dispelled => +1 onibi; after playing: L2 +35% own bar, L3 one 10% of the -50% crit-damage-taken cut (reset every round) becomes +20% Crit DMG (max 5), L4 Melody Protection (blocks 1 control, 1 of her turns); KB AI hand-written (offered melody not played this round => this, priority Gong > Shang > Jue > Zhi > Yu; both played => Allegro if affordable, else this replaying the best offered); readings: Gong 100% (kamigame 150%), Yu '< 3', round = referee round (else whole battle), offer rolled per turn"),
  "353_03": F("betting-kinnara.ts", "3 onibi; 5 x 60% ATK (L4, compiled ratio) on the target; L5: then every melody played this round in priority order (Gong on the same target; not counted as played, no riders); KB target <20% HP first (compiled); not modelled: Isolation's targeting / damage-sharing rules (engine has no isolation)"),
  // Pool: Lovebound Kiyohime 352 (Scorching Love and Grudge from the Vietnamese translation onmyojicltl.wordpress.com, 2026-12-10; absent from the KB)
  "352_01": F("betting-lovebound-kiyohime.ts", "100% (L4, compiled ratio) on the target; each of her attacks (basic, Gaze, Scorching; once per cast on the main target): Lv.5 Poison 5 bearer turns (RES contest, one per Kiyohime refreshed, -10% SPD, indirect damage taken counts as -50 DEF) and -50 DEF until the end of battle (max -500, uncontested, undispellable); compiled inert 99_1 slot removed; KB target <20% HP first (compiled); readings: once per cast, poison not stacking"),
  "352_02": F("betting-lovebound-kiyohime.ts", "0 onibi, once per round (referee round, else turn), not while the serpent is out; Grudge (general mark: total ATK -30% and -0.5% per 1% HP lost, +1% damage taken per 1% lost vs battle-start max HP) on the highest-ATK non-summon enemy (KB) + Serpent Spirit (untargetable, her attributes, evicts the slot summon): its turn and L3 on summon and L5 after each Grudge bearer turn 200% ATK on the bearer + Grudge Flame (99% of her ATK indirect before the bearer acts, 1 bearer turn), L2 her +30% bar per strike, L4 -40% damage taken while out; bearer dies => serpent returns, her controls removed, +40% of the bearer's attributes (HP / ATK at most hers), Gaze replaced by Scorching Love and Grudge; she dies with the serpent out => pounce (bearer loses max HP equal to damage taken, floor 20%); compiled self-Grudge removed; KB AI hand-written (no serpent => this first); not modelled: tips_11 uniqueness, monster caps"),
  "352_03": F("betting-lovebound-kiyohime.ts", "3 onibi; 3 x 100% (L4) on the target, each hit +1 Pupil Gu (RES contest, max 3, 2 of her turns): a heal (not recovery) or (L3) an action-bar increase on the bearer is nullified for 1 stack, L5 -8% current max HP (floor 20% of battle-start max HP); after the serpent returns: Scorching Love and Grudge (wiki): 3 x 100%, Pupil Gu 1 of her turns, L5 -7% max HP per hit, then Grudge Flame on every enemy 3 bearer turns; KB AI: whenever affordable after the serpent is placed; readings: Scorching numbers / all-enemy Grudge Flame from the wiki summary"),
  // Pool: Frosty Yuki Onna 362 (Herald of Spring = every ally +20% damage, +20 SPD from the Vietnamese translation onmyojicltl.wordpress.com, 2026-12-10; absent from the KB)
  "362_01": F("betting-frosty-yuki-onna.ts", "125% ATK (L5, compiled, unchanged); KB target <20% HP first (compiled)"),
  "362_02": F("betting-frosty-yuki-onna.ts", "0 onibi; passive, Effective Exclusively (one per side), sealed by passive suppression: every ally +30% DEF; after each non-summon ally / enemy own turn 1 Ice Flower (L5 her own turn 3); while she is not Unable to Take Actions every 6 flowers => Extreme Cold: 450% DEF indirect damage to every unit but her, other passives suppressed, L2 x1.5 on Frostbitten enemies, L4 x0.7 on allies; an ally shikigami (not her) that dies becomes condensed (stays dead), L3 +50 SPD per condensed ally; [Cast] only with a condensed ally: revives all condensed allies at 100% max HP, +100% bar to the selected one, then Herald of Spring (every ally +20% damage dealt, +20 SPD, unique, passive); compiled Ice Flower slot and 1% pull of every ally removed; KB AI hand-written (only when disarmed and Eternal Winter cannot be cast); readings: L5 = 3 total on her turn, flowers stack while she is controlled, selected ally = highest ATK unless targeted, Herald replaces all of Breath"),
  "362_03": F("betting-frosty-yuki-onna.ts", "3 onibi; 450% DEF (compiled read ATK) on the target, Frostbite (RES contest; Unable to Take Actions until her next turn starts, undispellable / unremovable, L2 locks the action bar); Cicada Wing: shield 585% (L3) of her initial DEF, undispellable, removed at her next turn start, L4 +100% Crit RES while it exists; losing it (turn start, broken, her death) ends her Frostbite; L5 Upper Hand: Wing at battle start; cannot be cast while an enemy is Frostbitten (gate); compiled 1-turn source-turn Frostbite / end-on-lose / cast gate replaced; KB AI hand-written (castable => this), KB target highest ATK (compiled)"),
  // Pool: Kiyohime 260
  "260_01": F("betting-kiyohime.ts", "102% (L5, compiled ratio) on the target, 100% base chance (effect hit / RES contest) of a Lv.3 Poison (5 bearer turns, max 3 per Kiyohime refreshed, -10% SPD once, indirect damage taken counts as -30 DEF per Poison); then Burn on it (no written chance, RES contest) for 1 bearer turn: end of the bearer's own turn 33% (L6) of her current ATK indirect damage, also after her death; compiled immediate 33% hit and inert 99_1 / 2603_1 slots replaced; KB target <20% HP first (compiled); KB AI: basic when the ultimate is unaffordable (compiled)"),
  "260_02": F("betting-kiyohime.ts", "passive (sealed by passive suppression): each Poison she lands => -20 DEF on the target until the end of battle (uncontested, undispellable), at most -300 per target shared by every Kiyohime; inert compiled 99_1 slot removed; readings: also counts Poisons landing at the stack cap, not resisted ones"),
  "260_03": F("betting-kiyohime.ts", "3 onibi; 3 x 42% (L4) ATK on every enemy, each hit 100% base chance of a Lv.3 Poison (as Serpent Strike); then Burn on every enemy (RES contest) for 1 bearer turn: 99% (L5) of her current ATK indirect damage at the end of the bearer's own turn; compiled immediate 99% hit and inert 99_1 / 2603_1 slots replaced; KB AI unconditional (compiled); readings: Poison stacking (max 3, SPD once), Burn tick timing, basic / ultimate Burns separate; not modelled: the forced indirect crit when Poison takes DEF to 0"),
  // Pool: Ubume 262
  "262_01": F("betting-ubume.ts", "96% ATK (L5, compiled ratio; damage loop replaced) on the target, ignoring 20% of its DEF (recognized but never applied before; also on assists); KB target <20% HP first (compiled)"),
  "262_02": F("betting-ubume.ts", "passive (sealed by passive suppression): an ally's normal attack (skill id _01) on a living enemy => 30% chance (60% with Feather Origin) that she uses Umbrella Sword on the same enemy (pseudo turn, statuses not ticked, not while she cannot act); Feather Origin (general mark) while her total ATK is the highest among living allied non-summon units (ties included): damage dealt +100%, re-checked at battle start / every turn start / every skill start / each assist roll; compiled 2622_1 slot of the never-cast passive removed; readings: summons count as allies, assists never chain (no assist off a pseudo-turn normal attack); not modelled: the EXP line (out of battle)"),
  "262_03": F("betting-ubume.ts", "3 onibi; 3 x 41% (L5) ATK to every enemy, then a 108% (L5) cleave on the target, 200% instead (L5) if it is below 60% HP or the last enemy standing (checked at the cleave); damage loop replaced (compiled segments had no L5 bonus); KB AI cast whenever affordable (compiled); readings: cleave on a random living enemy if the waves defeated the target, 200% replaces 108%"),
  // Pool: Hannya 271 (Demon Claw = 2 hits x 90% base and Demon Assault cooldown 2 from kamigame.jp, JP server, 2026-12-10; absent from the KB)
  "271_01": F("betting-hannya271.ts", "120% ATK (L5, compiled ratio; damage loop replaced) on the target; while Frenzied replaced by Demon Claw: 2 hits x 108% (L5) on the same target (stops if it dies), also on counters / assists; KB target <20% HP first (compiled)"),
  "271_02": F("betting-hannya271.ts", "passive (sealed by passive suppression): each hit of Mask of the Demon / Demon Claw / Demon Assault on an enemy that survives it => 40% base chance (effect hit / RES contest, immunity) of Demon Mask for 2 bearer turns (+1 in its own turn; a landing refreshes): souls and passive skills suppressed (dispellable debuff state); inert compiled 2712_1 slot made condition-only; readings: per hit (Yamawaro convention), lands after the hit"),
  "271_03": F("betting-hannya271.ts", "3 onibi; 130% ATK (L5) on every enemy (compiled, kept); then (afterCast) Frenzy for her next 2 own turns (Demon Claw replaces her basic; stance, not dispellable; counted at her real turn ends) and a 2-turn cooldown (betting gate COOLDOWN); KB AI cast whenever affordable and off cooldown, else basic (compiled rule + gate)"),
  // Pool: Uminochou 382
  "382_01": F("betting-uminochou.ts", "125% ATK (L5, compiled ratio, kept) on the target; KB target <20% HP first (compiled)"),
  "382_02": F("betting-uminochou.ts", "passive (sealed by passive suppression): at the end of each of her own turns Sea Spirit (general mark) on herself and on 2 (L4) random other non-summon allies for 1 bearer turn (hers +1: put on at her TURN_END); L5 Upper Hand: on herself at battle start; Sea Spirit: once per enemy per turn when its bearer takes a direct hit from an enemy, 3 uses then gone; each use one random effect of ATK -30% / SPD -25% / DEF -30% / Seal (souls off, L2) / Freeze (L3) with an 80% base chance (effect hit / RES contest) on the attacker for 1 turn (+1 when it attacks in its own real turn; counter / assist pseudo turns tick nothing); compiled 3822_1 slot of the never-cast passive removed; readings: marks keep working while she is sealed / dead, re-applying resets the uses, random allies exclude herself"),
  "382_03": F("betting-uminochou.ts", "2 onibi; heals the 2 lowest-HP-ratio non-summon allies (herself included) 16% (L4) of her max HP, +10% per ally bearing a Sea Spirit at her turn start; L3 heals herself 16% of her max HP (bonus applied too); L5 each healed target +20% DEF for 2 bearer turns; compiled single-target heal slot removed (afterCast; an onibi-short fallback heals nothing); KB AI: cast when an ally is below 75% HP (compiled, kept); readings: her max HP is the base, the bonus counts at her turn start"),
  // Pool: Yoto Hime 269 (Hundred Flowers in Disarray = 6 hits x 60% base, 80% at L5, from the Vietnamese translation onmyojicltl.wordpress.com, 2026-12-10; absent from the KB)
  "269_01": F("betting-yoto269.ts", "120% ATK (L5, compiled, kept) on the target; ignores 50% DEF in Mystic Bloom; KB target <20% HP first (compiled)"),
  "269_02": F("betting-yoto269.ts", "passive (sealed by passive suppression): each crit damage instance she deals on an enemy => Crit DMG +10% (L5) for good, at most +200% (20 stacks, undispellable); at the start of her own turn, Crit DMG >= 350% => Mystic Bloom for good (buff mark, undispellable): her attacks ignore 50% DEF; every 8 onibi her side spends (her own casts included), if she is alive and can act, a free Hundred Flowers in Disarray (pseudo turn) at half coefficient (6 x 40%) on the target of her last active Hundred Flowers, else a random enemy; counter cleared; inert compiled 2693_1 slot made condition-only; readings: every crit instance counts (multi-hits, counters), total current Crit DMG for 350%, the count starts in Bloom and keeps accumulating while she cannot act"),
  "269_03": F("betting-yoto269.ts", "3 onibi; 6 hits x 58% ATK (L5) on the target; a kill with hits left switches to the lowest-HP enemy, +2 hits per switch (L5); in Mystic Bloom replaced by Hundred Flowers in Disarray: 6 hits x 80% ATK (L5); damage loop replaced; compiled 2693_1 slot condition-only; KB AI cast whenever affordable (compiled); target (hand-written): Slaughter lowest HP ratio, Hundred Flowers highest current HP; readings: Hundred Flowers keeps the switch-on-kill rule without the +2 hits"),
  // Pool: Susanoo 389 (game expert, 2026-12-10: in duel betting nobody uses the granted skill Heavenly Might, so no swords / Heavenly Might / thunder shield)
  "389_01": F("betting-susanoo.ts", "125% ATK (L5, compiled, kept) on the target; KB target <20% HP first (hand-written)"),
  "389_02": F("betting-susanoo.ts", "passive: Thunder Tomb seal on lethal damage from him (engine, compiled form kept); Ame-no-Habakiri swords, the allies' Heavenly Might and its L4 thunder shield not modelled (never used in duel betting, user); L5 fighting spirit always on (he never has a thunder shield), applied in 389_03"),
  // Pool: Hatsune Miku 563 (Dance Song movements, their costs 3 / 3 / 4, Performance's 1 onibi and the Heartstring cap from launch-era skill pages m.ali213.net / m.dailiantong.com / m.liqucn.com, 2026-12-10; absent from the KB)
  "563_01": F("betting-hatsune-miku.ts", "120% ATK (L5, compiled, kept) on the target; L5 +1 Rhythm after the cast (afterCast)"),
  "563_02": F("betting-hatsune-miku.ts", "passive, Effective Exclusively (lowest-id living Miku), sealed by passive suppression, not while she is controlled: a non-summon ally other than her casting a skill other than the normal attack => Performance: 1 onibi from her side (none if it cannot pay), +10% damage dealt (L5) for that cast, +1 Rhythm (common mark, max 5, undispellable: -12% damage taken and +10 SPD per stack; each stack consumed => every ally a Heartstring shield of 5% of her max HP for 2 bearer turns, topped up to at most 35% of her initial max HP); readings: launch-era 1-onibi cost, decided at an attack's start (needs nominal cost + 1), paid at its end, an onibi-short fallback neither pays nor gains Rhythm, Heartstring on her HP"),
  "563_03": F("betting-hatsune-miku.ts", "one movement per cast, L5 Rhythm consumed first in place of the same onibi (cost hook): Prelude 3 onibi every ally +39% ATK (L2) 2 bearer turns; Interlude 3 onibi every ally +25% bar and +39 SPD (L3) 1 bearer turn; Finale 4 onibi +8 onibi (L4); afterCast (an onibi-short fallback plays nothing); gate ONIBI_AND_RHYTHM_SHORT; AI hand-written: Prelude whenever onibi + Rhythm cover it (KB first turn + duel 'only Prelude'), never Interlude (KB note), Finale never chosen (condition unspecified), else Plucked Strings; compiled AI mapped Prelude to the normal attack"),
  "389_03": F("betting-susanoo.ts", "3 onibi; 6 x 80% (L5) ATK on the target, +3% per full 10% by which its max HP exceeds his, at most +80% (L4); L5 fighting spirit always (no thunder shield in betting; reading): +20 points per hit (100%) and on the cap (100%); volley stops when the target falls (or is sealed); damage loop replaced (compiled plain 6 x 80%); KB AI cast whenever affordable, target highest absolute HP (compiled, kept)"),
  // Pool: Fallen God Orochi 383 (Serpent God's Bite / Final Judgment 313% + 4 x 128% from the Vietnamese translation onmyojicltl.wordpress.com, 2026-12-10; absent from the KB)
  "383_01": F("betting-fallen-god-orochi.ts", "125% ATK (L5, compiled, kept); also the Serpent God's basic attack (reading); AI hand-written (fallback when Power is gated / short, once after a Serpent God that fell before its first turn - KB note)"),
  "383_02": F("betting-fallen-god-orochi.ts", "0 onibi +1 per consecutive cast (cost hook; reset by Soul Reproach / Final Judgment; the free Upper Hand cast not counted); Orochi leaves the field (engine form, bar frozen), Serpent God HP 380% ATK (L2, IR patch), Orochi's ATK/DEF/crit/effect stats, immune to debuffs / banishment (engine), AoE damage taken -30% (L3); each cast seals 6% of every other ally shikigami's initial ATK into 1 Feather Slash (max 6, returned on Orochi's death); Serpent God defeated => Orochi returns (engine) +100 SPD 1 turn (L4); L5 Upper Hand free cast at battle start; gate SERPENT_GOD_ON_FIELD / SUMMON_SLOT_BUSY / REPLACED_BY_BITE_USED; after 5 breaks the cast is Serpent God's Bite (no form, 6th break, ATK draw, Final Judgment unlocked); AI hand-written: Power whenever castable and affordable; readings: consecutive = since the last Soul Reproach; not modelled: tips_11 duplicates, Bite's illusion / Onmyoji-slot takeover / Fallen Sword summons"),
  "383_03": F("betting-fallen-god-orochi.ts", "3 onibi, Serpent God only (gate SERPENT_GOD_STANCE_ONLY on Orochi): n = full 20% steps of the Serpent God's HP; Orochi heals 12% x n max HP (L2), L5 draws the sealed ATK (<= 100% initial ATK), 188% + 25 x n points ATK to all enemies (L4, reading: additive), breaks 1 Feather Slash, Corruption (+40% SPD, -24% current HP at turn start, wakes from Sleep; on death +40% bar, 1 Fallen Sword, 1 break below 5) on 1 ally (KB target: lowest absolute HP below 30% (reading), else random, uncorrupted first), Serpent God leaves and Orochi returns +8% x n bar (L3); IR patch: compiled self Corruption removed; after Bite: Orochi's Final Judgment 313% AoE + 4 x 128% random enemies"),
  // Pool: Returner Ebisu 566
  "566_01": F("betting-returner-ebisu.ts", "125% ATK (L5, compiled, kept) on the target"),
  "566_02": F("betting-returner-ebisu.ts", "passive (sealed by passive suppression) at the end of each of his own turns (normal / new, also a turn lost to a control): every enemy -15% bar (L2), +2 onibi (L3), Nap if he cast Entrusted that turn; L5 first damage taken after battle start => Nap (once). Nap (tips_5663): Sleep (wakes on damage) until the end of his next own turn, L4 +1 onibi on start; Sleep removed before the Nap ends (damage, dispel, removal) => every non-summon ally recovers 14% of its own max HP; compiled 10% push slot removed; readings: L4 onibi on start, a Nap that runs out heals nothing, the passive also runs in a lost turn"),
  "566_03": F("betting-returner-ebisu.ts", "2 onibi; recovers 20% (L4) of the target's max HP (recovery), then 100% (L5) lends his 4-piece soul for 1 of his turns (+1 when cast in his own turn): the soul's hand-written installer runs for the target gated on the transfer, his own souls sealed meanwhile, target's soul damage increase capped at x1.4; a new transfer ends the previous one; recast on the transfer target: all controls dispelled / removed (frost stays), none => new turn and the transfer ends after it; afterCast (onibi-short fallback does nothing); compiled heal slot, enemy DISPEL x99 and ally REMOVE removed; KB AI cast whenever affordable (compiled); target hand-written: highest-ATK non-summon ally other than him; readings: target's max HP, transfer moves (seals his own), generic souls (Fortune Cat...) not lent, state undispellable"),
  // Pool: Kyonshi Imoto 226 (Tomato's skills 愤怒 4024 / 跟我学 2267 / 蛮横 4026 from vdlonmyoji-web.vercel.app/data/hero/226.json, user-provided, 2026-12-10; 快快长大 = KB buff 2266_1)
  "226_01": F("betting-kyonshi-imoto.ts", "2 x 63% ATK (L5, compiled ratio, kept; KB target <20% HP first compiled); hit loop replaced only to add L5: after her basic hits, Tomato (if on the field) is Challenged and uses Fury (100% of its ATK) on the same target"),
  "226_02": F("betting-kyonshi-imoto.ts", "passive (sealed by passive suppression): at the end of each of her own turns 30% => every living non-summon ally Lolita Justice +30% DEF for 2 turns (+1 on herself, refreshed); dies while Tomato is on the field => revived at once; revive cooldown 0, then +1 of her own turns per revive; readings: revive at 100% HP, cooldown counted on her turn ends"),
  "226_03": F("betting-kyonshi-imoto.ts", "2 onibi (compiled); afterCast (onibi-short fallback does nothing): no Tomato => Tomato 100% HP (L4) / 80% ATK (L2) / 100% SPD of hers, no crit / DEF / souls, at once Fury (100% of Tomato's ATK) on the lowest-HP-ratio enemy; Tomato's own turns: Fury on the lowest-HP-ratio enemy; L3 each Tomato hit dispels 1 random dispellable buff; Tomato on the field => Follow My Lead (2 onibi): Tomato +1 Grow Up Fast (+20% ATK, +20% crit, +10 SPD per stack, max 5), then Tomato hits the designated enemy and the lowest-HP-ratio enemy, 125% of its ATK each; Brute Force: an enemy shikigami dies => Tomato occupies it (cannot be revived while Tomato holds it) and recovers 100% HP; Tomato is targetable and can die (skill reverts to the summon, her revive needs Tomato); AI = compiled KB row (no dog => summon, dog => Follow My Lead); gated only when another summon holds the slot; readings: Follow My Lead hits are Tomato's, a new occupation frees the previous one"),
  // Pool: Hakuzosu 316
  "316_01": F("betting-hakuzosu316.ts", "125% ATK (L5, compiled ratio, kept; KB target <10% HP first compiled) then 100% base Residual Flame ATK -10% for 1 bearer turn (+1 in the bearer's own turn; damageHook, compiled unknown status slot removed)"),
  "316_02": F("betting-hakuzosu316.ts", "passive (sealed by passive suppression; tips_11 = first Hakuzosu of a team): at his turn end every other living non-summon ally gets Fox Shadow: Guard until his next turn start (also removed at his death): absorbs 40% (L4) of each damage, pool 10% of his max HP; L3 broken => he (alive, not controlled) counters the source for 10% of his max HP + 100% base Crit -30% 1 turn (refreshed), one counter per source per action; L5 +60 SPD / +60% RES, -10 / -10% per ally holding his Guard; readings: his turn, his max HP, all damage types absorbed, no counter on an allied source"),
  "316_03": F("betting-hakuzosu316.ts", "3 onibi; afterCast (onibi-short fallback opens nothing): Fox Shadow barrier 2 of his own turns (L5, casting turn excluded; closed at his death): every ally's single-target (not an all-enemy hit) or indirect damage taken -50% (L4); FIXED / form-destroy not cut; compiled field (no effect, global 1-turn count) removed; KB AI (cast when no ally has the barrier) compiled, kept"),
  // Pool: Nekogawa 569
  "569_01": F("betting-nekogawa.ts", "2 x 62% ATK (L5, compiled ratio, kept); coefficient x2 while his Private Villa Spring is on the field (hit loop replaced); KB target <40% HP first (compiled, kept)"),
  "569_02": F("betting-nekogawa.ts", "passive (sealed by passive suppression): a non-summon ally passing the spring (70% of the action bar, natural advance or bar pull; healed at the next turn start / skill end / action end in crossing order) recovers 98% of his ATK (x2 for himself, L2) and 100% (L5) dispels 1 control, else 1 debuff; compiled ally DISPEL slots removed (IR patch)"),
  "569_03": F("betting-nekogawa.ts", "2 onibi; afterCast (onibi-short fallback does nothing): summons Private Villa Spring (tips_5691: HP 550% ATK, 100% DEF, immune to debuffs / controls, no action; compiled placement removed by IR patch); while on the field every ally's basic-attack damage +50% (L4, final multiplier); summoned again => spring 100% HP + every ally one hot spring healing; L3 he reaches the end of the bar when he passes the spring (not with a locked bar); L5 Upper Hand free cast at battle start; Spring Cat: every 6 ally basic attacks => 6 x 125% of his ATK on random enemies (enemy souls suppressed), then summoned again; spring removed when he dies; AI hand-written (KB): spring on the field => basic, else Marrow Cleansing (not when the summon slot is held by another summon); the spring is a targetable summon (enemies can hit / destroy it)"),
  // Pool: Takiyashahime 338 (Sleepless Hazy Moon = 5 x 50% single-target, 63% at L5, Moon Arcana cooldown 2 (L5 -1) and one effect at a time, from the Vietnamese translation onmyojicltl.wordpress.com, 2026-12-10; absent from the KB)
  "338_01": F("betting-takiyashahime.ts", "125% ATK (L5, compiled, kept); KB target <20% HP first (compiled, kept); not a Moon Arcana attack; L5 crit-RES stacks of the fan translation not modelled (absent from the KB)"),
  "338_02": F("betting-takiyashahime.ts", "0 onibi, cooldown 1 of her turns (2, L5 -1); never an action (gate SWITCH_FOLDED_INTO_SKILL3): at the start of her skill-3 cast, cooldown over, the AI switches to Sleepless Hazy Moon + Swift Wind when exactly 1 living non-summon enemy remains (user, 2026-12-10), else to Shadowless Setting Sun + Plunder (duel aiText); one effect at a time: Plunder ignores 180 DEF of a target above 50% HP, Flowing Stream (L2) dispels 1 buff per target per cast (none => bar -5%), Swift Wind (L3) +30% damage to a target below 50% HP, Immovable (L4) no soul trigger + Moon's Protection (blocks 1 control) 1 turn per cast; readings: no turn used, battle start Setting Sun + Plunder, HP ratio before each hit, Flowing Stream / Immovable never chosen by the AI"),
  "338_03": F("betting-takiyashahime.ts", "3 onibi (KB AI cast whenever affordable, compiled); damage loop replaced: Shadowless Setting Sun every enemy 12% / 24% / 136% (L5, generated patch segments) or Sleepless Hazy Moon 5 x 63% (L5) on one enemy (lowest-HP-ratio enemy below 50% under Swift Wind, non-summons first, else the chosen target), the attached effect applied to every hit"),
  // Pool: Inosuke Hashibira 387
  "387_01": F("betting-inosuke.ts", "120% ATK (L5, compiled ratio, kept); KB target <20% HP first (compiled, kept)"),
  "387_02": F("betting-inosuke.ts", "passive (sealed by passive suppression; tips_11 = first Inosuke of a team): the highest-ATK living non-summon ally's bar increased while it is ahead of him => he gains 30% bar (L4; reaction at the next safe point); his turn start 100% (L5) +1 Perception (cap 3, undispellable): 15% damage reduction per stack, a landing control consumes 1 stack and is blocked, then his damage dealt -20% (L3) for 1 of his turns (+1 in his own turn, refreshed); compiled pull / status slot removed (IR patch); readings: targeting ATK, strictly ahead when the reaction runs, normal / new-turn starts only"),
  "387_03": F("betting-inosuke.ts", "3 onibi; damage loop replaced: 2 x 76% ATK (L5) on every enemy, with Perception up 40% + 20% per stack chance of an extra hit on every enemy, re-rolled after each success, at most 3 (3 stacks = 5 hits); compiled 3-hit loop and 1-turn self Perception slot removed; KB AI (unconditional) compiled, kept; readings: chained roll, extra hits 76%, stacks read at cast start"),
  // Pool: Mouba 215
  "215_01": F("betting-mouba.ts", "120% ATK (L5, compiled, kept); damage against shields doubled (the part absorbed by shields counts twice); KB target <20% HP first (compiled, kept); reading: doubled shield damage, not a +100% hit on shielded units"),
  "215_02": F("betting-mouba.ts", "passive (sealed by passive suppression): an enemy basic attack (counters / forced basics included) => her bar +5%; cast 1 onibi: 158% ATK (L5), 50% base chance Silence 1 of the bearer's turns (2 inside its own turn), then 40% push; compiled cast self pull and SOURCE_TURN Silence (expired at her own turn end) removed (IR patch)"),
  "215_03": F("betting-mouba.ts", "3 onibi: 158% ATK (L5) every enemy, then 60% base chance Silence 1 of the bearer's turns each; every hit enemy without Silence afterwards pushed back 20% (compiled unconditional push and SOURCE_TURN Silence removed); AI hand-written (KB): >= 2 non-summon enemies and onibi >= 3, or 1 enemy and onibi > 5 => skill 3, else 50% skill 2 / 50% basic (missing KB row 1 enemy / 3..5 onibi read as the 50/50 split)"),
  // Pool: Sakura 267 (Falling Petals reads the target's max HP: kamigame.jp 陰陽師/式神/桜の精, 2026-12-10)
  "267_01": F("betting-sakura.ts", "125% ATK (L5, compiled, kept); KB target <20% HP first (compiled, kept)"),
  "267_02": F("betting-sakura.ts", "2 onibi (L5, generated patch); passive (sealed by passive suppression; tips_11 = first Sakura of a team; not while she cannot act): another non-summon ally's non-turn action (pseudo / action-only) => it recovers 6% of its max HP; its turn end => 9% of its max HP and Sakura 4% of hers; afterCast (onibi-short fallback gives nothing): Revival Dance 2 of her turns (+1 in her own turn; L4), her healing +100% (L3), +50% effect RES (L2), undispellable mark; compiled cast self heals and inert 2672_1 slot removed (IR patch); AI hand-written (KB): an ally < 70% HP, > 1 ally left and no Revival Dance => Revival; all allies >= 70% => Cherry Blossom Storm; else basic; readings: Dance boosts her heal output, vetoed Revival => basic"),
  "267_03": F("betting-sakura.ts", "3 onibi; damage loop replaced (no direct damage): every enemy dispelled of up to 3 buffs, 100% base chance -60% healing received (L4) 2 bearer turns, Falling Petals 1 bearer turn (contested, no written chance): at the bearer's turn end indirect damage 19% (L3) of its max HP, at most 370% of Sakura's ATK; L5 no buff dispelled on any enemy => +1 onibi; compiled 19% ATK immediate hit, dispel and inert 2674_1 slot removed (IR patch)"),
  // Pool: Fortunegiver Zashiki 565 (Playful Gacha Daruma effects and rates from the Vietnamese translation of the test-server page onmyojicltl.wordpress.com, 2026-12-10; absent from the KB)
  "565_01": F("betting-fortunegiver-zashiki.ts", "125% ATK (L5, compiled, kept); L5 +2 Good Fortune after the cast"),
  "565_02": F("betting-fortunegiver-zashiki.ts", "passive (sealed by passive suppression; tips_11 = lowest-id Fortunegiver on the field): every onibi another ally pays => +1 Good Fortune (max 75); every 15 gained => Playful Gacha unless she is controlled / banished (lost then); a gacha at 75 => Fortune Daruma (L5) and stacks cleared; gacha: 1% Fortune Daruma (L4), 9% Procession Daruma (L3), else an untriggered base Daruma (pool refilled when all ran; first = Great Fortune if initial RES > 50%, else Blessing, L2); Blessing every ally -30% damage taken, white -15% taken +15% dealt, Great Fortune +60% effect RES and first resist +30% bar, Procession all three + 30% dealt, Fortune Procession + 100% base Morph every enemy; all 2 bearer turns (+1 in own turn); compiled +1 onibi removed (IR patch); readings: test-server numbers, red = Blessing"),
  "565_03": F("betting-fortunegiver-zashiki.ts", "cost min(3, onibi) (cost hook, never falls back) => +2 Good Fortune per onibi paid; every ally Good Fortune: Guard 1 of her turns (SOURCE_TURN 2 ticks): +30% effect RES (L2), first hit > 30% of the bearer's max HP -35% (L3) and consumed, bearer +30% bar (L4); end of her casting turn if she can act => extra Playful Gacha and +3 onibi (L5); compiled 1-turn Good Fortune on every ally and inert Guard removed (IR patch); KB AI unconditional skill 3 (compiled, kept)"),
  // Pool: Oshiroibaba 384
  "384_01": F("betting-oshiroibaba.ts", "100% ATK (L5, compiled, kept); L5 1 stack of Powdered Makeup on the enemy the basic attack damaged (contested, afterCast; also as the fallback of skill 3)"),
  "384_02": F("betting-oshiroibaba.ts", "passive (sealed by passive suppression): a bearer of her Powdered Makeup receiving HP recovery (heal / recovery) or an action bar increase => +1 stack (cap 7, not contested, duration kept), at most 2 per bearer per action; each stack on a unit => its damage to Oshiroibaba -5%; inert 3843_1 slots condition-only (IR patch); readings: 2 per action, full-HP heals count"),
  "384_03": F("betting-oshiroibaba.ts", "2 onibi (L5, generated patch); damage loop replaced (no direct damage): 3 stacks of Powdered Makeup on every enemy (contested, cap 7, 2 bearer turns, +1 in its own turn); bearer turn start => stacks x 45% of her ATK as one indirect hit, L3 >= 4 stacks ignore 30 DEF; bearer turn end at 7 stacks => L4 she recovers 8% of her max HP, -5 stacks, soul seal 1 bearer turn (100% base, contested); L2 hit by an enemy basic attack (0-onibi skill) => -1 stack on every enemy (once per attacker per action); compiled 45% immediate hit, double 3843_1 application and remove-x99 purge removed (IR patch); KB AI unconditional skill 3 (compiled, kept); readings: 30 DEF per tick (not per stack), Powder outlives her"),
});

/** Module holding the hand-written skill choice of this shikigami, or null (MAX only). */
export function bettingAiRuleOf(shikigamiId: number): string | null {
  return isMax() ? BETTING_AI_RULES[Number(shikigamiId)] ?? null : null;
}

/** Hand-written implementation of a skill, or null (MAX only). */
export function bettingKitSkillOf(skillId: string | null | undefined): KitSkill | null {
  if (!isMax() || !skillId) return null;
  return BETTING_KIT_SKILLS[String(skillId)] ?? null;
}

/**
 * Why the betting AI never casts this skill, or null (MAX only). Asks the gates of the betting modules
 * themselves (a skill they refuse with a never-cast reason can never be chosen by selectSkillByAI).
 */
export function bettingNeverCastOf(skillId: string | null | undefined): string | null {
  if (!isMax() || !skillId) return null;
  const sk = { ir: { id: String(skillId) } };
  const gates: Array<[string, () => string | null]> = [
    ["betting-ungaikyo.ts", () => ungaikyoGate(sk)],
    ["betting-senhime.ts", () => senhimeGate(sk)],
    ["betting-nyunai.ts", () => staticGate(() => nyunaiGate(null, null as any, sk))],
    ["betting-fengyang.ts", () => fengyangGate(sk)],
  ];
  for (const [module, ask] of gates) {
    const g = ask();
    if (g && /NEVER_CAST/.test(g)) return `the betting AI never casts it (${module} gate; user-confirmed / KB AI)`;
  }
  return null;
}

/**
 * A gate that needs battle state (nyunaiGate's 腐化 rule reads the allies) cannot answer without a battle:
 * that is a state-dependent refusal, never a "never cast" — so it counts as "no static reason".
 */
function staticGate(ask: () => string | null): string | null {
  try { return ask(); } catch (e) {
    if (e instanceof TypeError) return null;
    throw e;
  }
}
