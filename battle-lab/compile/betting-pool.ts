// compile/betting-pool.ts — kits written between betting rounds for the uncovered duel pool (not tied to a match),
// MAX (betting) mode only. One shikigami per kit, each reviewed on its own.
//
// The pool kits plug into betting-mechanics.ts through the match-7 hub (betting-m7.ts appends POOL_KITS to its own
// list, so every BettingKit hook is dispatched the same way).
// Every kit checks `bettingActive()` and its own unit (skill ids) itself. In BASE mode nothing here is consulted.
//   稻荷神御馔津 Inari Miketsu 326 (betting-inari.ts) · 大夜摩天阎魔 Yamalord Enma 385 (betting-enma.ts) · 季 Ki 392
//   (betting-ki.ts) · 言灵 Kotodama 399 (betting-kotodama.ts).
//   · 食发鬼 Kamikui 221 (betting-kamikui.ts)
//   · 鲤鱼精 Koi 206 (betting-koi.ts)
//   · 日和坊 Hiyoribo 297 (betting-hiyoribo297.ts)
//   · 星熊童子 Hoshiguma Doji 342 (betting-hoshiguma.ts)
//   · 百目鬼 Dodomeki 293 (betting-dodomeki.ts)
//   · 镰鼬 Kamaitachi 261 (betting-kamaitachi.ts)
//   · 苍风一目连 Azurestorm Ichimokuren 327 (betting-azurestorm.ts)
//   · 待宵姑获鸟 Guardian Ubume 354 (betting-ubume354.ts)
//   · 灶门祢豆子 Nezuko Kamado 360 (betting-nezuko.ts)
//   · 禅心云外镜 Zen Ungaikyo 393 (betting-zenungaikyo.ts)
//   · 山童 Yamawaro 243 (betting-yamawaro.ts)
//   · 小松丸 Komatsumaru 290 (betting-komatsumaru.ts)
//   · 帝释天 Taishakuten 363 (betting-taishakuten.ts)
//   · 酒吞童子 Shuten Doji 219 (betting-shuten219.ts)
//   · 空相面灵气 Void Menreiki 366 (betting-void-menreiki.ts)
//   · 不见岳 Fukengaku 379 (betting-fukengaku.ts)
//   · 梦寻山兔 Ninja Yamausagi 377 (betting-ninja-yamausagi.ts)
//   · 鬼使白 Shiro Mujou 210 (betting-shiro-mujou.ts)
//   · 紧那罗 Kinnara 353 (betting-kinnara.ts)
//   · 鸦天狗 Karasu Tengu 218 (betting-karasu-tengu.ts)
//   · 缚骨清姬 Lovebound Kiyohime 352 (betting-lovebound-kiyohime.ts)
//   · 蝉冰雪女 Frosty Yuki Onna 362 (betting-frosty-yuki-onna.ts)
//   · 清姬 Kiyohime 260 (betting-kiyohime.ts)
//   · 姑获鸟 Ubume 262 (betting-ubume.ts)
//   · 灵海蝶 Uminochou 382 (betting-uminochou.ts)
//   · 般若 Hannya 271 (betting-hannya271.ts)
//   · 妖刀姬 Yoto Hime 269 (betting-yoto269.ts)
//   · 须佐之男 Susanoo 389 (betting-susanoo.ts)
//   · 初音未来 Hatsune Miku 563 (betting-hatsune-miku.ts)
//   · 神堕八岐大蛇 Fallen God Orochi 383 (betting-fallen-god-orochi.ts)
//   · 晨晖惠比寿 Returner Ebisu 566 (betting-returner-ebisu.ts)
//   · 跳跳妹妹 Kyonshi Imoto 226 (betting-kyonshi-imoto.ts)
//   · 白藏主 Hakuzosu 316 (betting-hakuzosu316.ts)
//   · 猫川 Nekogawa 569 (betting-nekogawa.ts)
//   · 泷夜叉姬 Takiyashahime 338 (betting-takiyashahime.ts)
//   · 嘴平伊之助 Inosuke Hashibira 387 (betting-inosuke.ts)
//   · 孟婆 Mouba 215 (betting-mouba.ts)
//   · 樱花妖 Sakura 267 (betting-sakura.ts)
//   · 福悦座敷童子 Fortunegiver Zashiki 565 (betting-fortunegiver-zashiki.ts)
//   · 粉婆婆 Oshiroibaba 384 (betting-oshiroibaba.ts)
//   · 泷 Taki 561 (betting-taki561.ts)
//   · 伊邪那美 Izanami 557 (betting-izanami557.ts)
//   · 修罗鬼童丸 Shura Kidoumaru 396 (betting-shura-kidoumaru396.ts)
//   · 络新妇 Jorougumo 270 (betting-jorougumo270.ts)
//   · 浮世青行灯 Wordly Aoandon 348 (betting-wordly-aoandon348.ts)
//   · 灶门炭治郎 Tanjiro Kamado 359 (betting-tanjiro359.ts)
//   · 朽木露琪亚 Rukia Kuchiki 336 (betting-rukia336.ts)
//   · 鬼切 Onikiri 312 (betting-onikiri312.ts)
//   · 面灵气 Menreiki 311 (betting-menreiki311.ts)
//   · 坂田银时 Gintoki Sakata 397 (betting-gintoki397.ts)
//   · 判官 Hangan 251 (betting-hangan251.ts)
//   · 数珠 Juzu 301 (betting-juzu301.ts)
//   · 初翎山风 Valiant Yamakaze 357 (betting-valiant-yamakaze357.ts)
//   · 祸津神 Magatsuhi 570 (betting-magatsuhi570.ts)
//   · 孔雀明王 Kujaku-Myoo 550 (betting-kujaku-myoo550.ts)
//   · 我妻善逸 Zenitsu Agatsuma 386 (betting-zenitsu386.ts)
//   · 荒 Susabi 283 (betting-susabi283.ts)
//   · 化鲸 Bakekujira 324 (betting-bakekujira324.ts)
//   · 蟹姬 Kanihime 335 (betting-kanihime335.ts)
//   · 海忍 Kainin 329 (betting-kainin329.ts)
import type { BettingKit } from "./betting-m7.ts";
import { KIT as INARI } from "./betting-inari.ts";
import { KIT as ENMA } from "./betting-enma.ts";
import { KIT as KI } from "./betting-ki.ts";
import { KIT as KOTODAMA } from "./betting-kotodama.ts";
import { KIT as KAMIKUI } from "./betting-kamikui.ts";
import { KIT as KOI } from "./betting-koi.ts";
import { KIT as HIYORIBO297 } from "./betting-hiyoribo297.ts";
import { KIT as HOSHIGUMA } from "./betting-hoshiguma.ts";
import { KIT as DODOMEKI } from "./betting-dodomeki.ts";
import { KIT as KAMAITACHI } from "./betting-kamaitachi.ts";
import { KIT as AZURESTORM } from "./betting-azurestorm.ts";
import { KIT as UBUME354 } from "./betting-ubume354.ts";
import { KIT as NEZUKO } from "./betting-nezuko.ts";
import { KIT as ZENUNGAIKYO } from "./betting-zenungaikyo.ts";
import { KIT as YAMAWARO } from "./betting-yamawaro.ts";
import { KIT as KOMATSUMARU } from "./betting-komatsumaru.ts";
import { KIT as TAISHAKUTEN } from "./betting-taishakuten.ts";
import { KIT as SHUTEN219 } from "./betting-shuten219.ts";
import { KIT as VOID_MENREIKI } from "./betting-void-menreiki.ts";
import { KIT as FUKENGAKU } from "./betting-fukengaku.ts";
import { KIT as NINJA_YAMAUSAGI } from "./betting-ninja-yamausagi.ts";
import { KIT as SHIRO_MUJOU } from "./betting-shiro-mujou.ts";
import { KIT as KINNARA } from "./betting-kinnara.ts";
import { KIT as FROSTY_YUKI_ONNA } from "./betting-frosty-yuki-onna.ts";
import { KIT as KARASU_TENGU } from "./betting-karasu-tengu.ts";
import { KIT as LOVEBOUND_KIYOHIME } from "./betting-lovebound-kiyohime.ts";
import { KIT as KIYOHIME } from "./betting-kiyohime.ts";
import { KIT as UBUME262 } from "./betting-ubume.ts";
import { KIT as UMINOCHOU } from "./betting-uminochou.ts";
import { KIT as HANNYA271 } from "./betting-hannya271.ts";
import { KIT as YOTO269 } from "./betting-yoto269.ts";
import { KIT as SUSANOO } from "./betting-susanoo.ts";
import { KIT as HATSUNE_MIKU } from "./betting-hatsune-miku.ts";
import { KIT as FALLEN_GOD_OROCHI } from "./betting-fallen-god-orochi.ts";
import { KIT as RETURNER_EBISU } from "./betting-returner-ebisu.ts";
import { KIT as KYONSHI_IMOTO } from "./betting-kyonshi-imoto.ts";
import { KIT as NEKOGAWA } from "./betting-nekogawa.ts";
import { KIT as HAKUZOSU316 } from "./betting-hakuzosu316.ts";
import { KIT as TAKIYASHAHIME } from "./betting-takiyashahime.ts";
import { KIT as INOSUKE } from "./betting-inosuke.ts";
import { KIT as MOUBA } from "./betting-mouba.ts";
import { KIT as SAKURA } from "./betting-sakura.ts";
import { KIT as FORTUNEGIVER_ZASHIKI } from "./betting-fortunegiver-zashiki.ts";
import { KIT as OSHIROIBABA } from "./betting-oshiroibaba.ts";
import { KIT as TAKI561 } from "./betting-taki561.ts";
import { KIT as IZANAMI557 } from "./betting-izanami557.ts";
import { KIT as SHURA_KIDOUMARU396 } from "./betting-shura-kidoumaru396.ts";
import { KIT as JOROUGUMO270 } from "./betting-jorougumo270.ts";
import { KIT as WORDLY_AOANDON348 } from "./betting-wordly-aoandon348.ts";
import { KIT as TANJIRO359 } from "./betting-tanjiro359.ts";
import { KIT as RUKIA336 } from "./betting-rukia336.ts";
import { KIT as ONIKIRI312 } from "./betting-onikiri312.ts";
import { KIT as MENREIKI311 } from "./betting-menreiki311.ts";
import { KIT as GINTOKI397 } from "./betting-gintoki397.ts";
import { KIT as JUZU301 } from "./betting-juzu301.ts";
import { KIT as HANGAN251 } from "./betting-hangan251.ts";
import { KIT as VALIANT_YAMAKAZE357 } from "./betting-valiant-yamakaze357.ts";
import { KIT as MAGATSUHI570 } from "./betting-magatsuhi570.ts";
import { KIT as ZENITSU386 } from "./betting-zenitsu386.ts";
import { KIT as KUJAKU_MYOO550 } from "./betting-kujaku-myoo550.ts";
import { KIT as SUSABI283 } from "./betting-susabi283.ts";
import { KIT as BAKEKUJIRA324 } from "./betting-bakekujira324.ts";
import { KIT as KANIHIME335 } from "./betting-kanihime335.ts";
import { KIT as KAININ329 } from "./betting-kainin329.ts";

export const POOL_KITS: readonly BettingKit[] = Object.freeze([ZENITSU386, GINTOKI397, ONIKIRI312, INARI, ENMA, KI, KOTODAMA, KAMIKUI, KOI, HIYORIBO297, HOSHIGUMA, DODOMEKI, KAMAITACHI, AZURESTORM, UBUME354, NEZUKO, ZENUNGAIKYO, YAMAWARO, KOMATSUMARU, TAISHAKUTEN, SHUTEN219, FUKENGAKU, VOID_MENREIKI, NINJA_YAMAUSAGI, SHIRO_MUJOU, KINNARA, KARASU_TENGU, LOVEBOUND_KIYOHIME, FROSTY_YUKI_ONNA, KIYOHIME, UBUME262, HANNYA271, UMINOCHOU, YOTO269, SUSANOO, HATSUNE_MIKU, FALLEN_GOD_OROCHI, RETURNER_EBISU, KYONSHI_IMOTO, NEKOGAWA, HAKUZOSU316, TAKIYASHAHIME, INOSUKE, MOUBA, SAKURA, FORTUNEGIVER_ZASHIKI, OSHIROIBABA, IZANAMI557, TAKI561, SHURA_KIDOUMARU396, JOROUGUMO270, WORDLY_AOANDON348, TANJIRO359, RUKIA336, MENREIKI311, HANGAN251, JUZU301, VALIANT_YAMAKAZE357, MAGATSUHI570, KUJAKU_MYOO550, SUSABI283, BAKEKUJIRA324, KANIHIME335, KAININ329]);
