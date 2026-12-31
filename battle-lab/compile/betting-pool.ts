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
//   · 神乐&定春 Kagura & Sadaharu 500 (betting-kagura-sadaharu500.ts)
//   · 闻人翊悬 Wenren Yixuan 553 (betting-wenren-yixuan553.ts)
//   · 龙吟铃鹿御前 Draconic Suzuka Gozen 568 (betting-draconic-suzuka568.ts)
//   · 妖狐 Youko 254 (betting-youko254.ts)
//   · 骁浪荒川之主 Waverider Lord Arakawa 334 (betting-waverider-arakawa334.ts)
//   · 八岐大蛇 Orochi 325 (betting-orochi325.ts)
//   · 纸舞 Kamimai 340 (betting-kamimai340.ts)
//   · 海坊主 Umibozu 247 (betting-umibozu247.ts)
//   · 两面佛 Ryomen 258 (betting-ryomen258.ts)
//   · 本真三尾狐 Trueself Mio 559 (betting-trueself-mio559.ts)
//   · 烟烟罗 Enenra 281 (betting-enenra281.ts)
//   · 雪童子 Yuki 292 (betting-yuki292.ts)
//   · 以津真天 Itsumade 286 (betting-itsumade286.ts)
//   · 铃鹿御前 Suzuka Gozen 351 (betting-suzuka-gozen351.ts)
//   · 阎魔 Enma 255 (betting-enma255.ts)
//   · 鬼金羊 Guijinyang 577 (betting-guijinyang577.ts)
//   · 茨木童子 Ibaraki Doji 265 (betting-ibaraki265.ts)
//   · 夜叉 Yasha 276 (betting-yasha276.ts)
//   · 少羽大天狗 Jr Ootengu 315 (betting-young-ootengu315.ts)
//   · 申屠子夜 Shentu Ziye 567 (betting-shentu-ziye567.ts)
//   · 奴良陆生 Nura Rikuo 294 (betting-nura-rikuo294.ts)
//   · 龙珏 Loongjue 573 (betting-loongjue573.ts)
//   · 山风 Yamakaze 296 (betting-yamakaze296.ts)
//   · 一反木绵 Ittan-momen 320 (betting-ittanmomen320.ts)
//   · 妖琴师 Maestro 256 (betting-youkinshi256.ts)
//   · 心友犬神 Bosomboddy Inugami 574 (betting-inugami574.ts)
//   · 卖药郎 Medicine Seller 305 (betting-kusuriuri305.ts)
//   · 书翁 Bukkuman 291 (betting-shoou291.ts)
//   · 鬼灯 Hozuki 308 (betting-hozuki308.ts)
//   · 黑崎一护 Ichigo Kurosaki 337 (betting-ichigo337.ts)
//   · 跳跳弟弟 Kyonshi Ototo 225 (betting-tiaotiao225.ts)
//   · 彼岸花 Higanbana 288 (betting-higanbana288.ts)
//   · 风狸 Furi 349 (betting-fuuri349.ts)
//   · 杀生丸 Sesshomaru 314 (betting-sesshomaru314.ts)
//   · 丑时之女 Ushi no Toki 228 (betting-ushinotoki228.ts)
//   · 青蛙瓷器 Jikikaeru 250 (betting-ceramic-frog250.ts)
//   · 九命猫 Kyuumei Neko 207 (betting-kyuumeineko207.ts)
//   · 人面树 Jinmenju 317 (betting-jinmenju317.ts)
//   · 犬夜叉 Inuyasha 313 (betting-inuyasha313.ts)
//   · 桔梗 Kikyo 319 (betting-kikyo319.ts)
//   · 凤凰火 Hououka 252 (betting-hououbi252.ts)
//   · 夏目&猫老师 Natsume & Nyanko-sensei 576 (betting-natsume576.ts)
//   · 荒川之主 Lord Arakawa 248 (betting-arakawa248.ts)
//   · 荒骷髅 Odokuro 585 (betting-gashadokuro585.ts)
//   · 兔丸 Usagi 289 (betting-usagimaru289.ts)
//   · 盗人神 Nusubitogami 558 (betting-nusubitogami558.ts)
//   · 兵俑 Samurai X 227 (betting-heiyou227.ts)
//   · 巡音流歌 Megurine Luka 582 (betting-luka582.ts)
//   · 卑弥呼 Himiko 583 (betting-himiko583.ts)
//   · 夜溟彼岸花 Nightveil Higanbana 358 (betting-higanbana358.ts)
//   · 小袖之手 Kosodenote 302 (betting-kosode302.ts)
//   · 月读 Tsukuyomi 394 (betting-tsukuyomi394.ts)
//   · 铁鼠 Tesso 232 (betting-tesso232.ts)
//   · 神酿星熊童子 Ambrosial Hoshiguma Doji 578 (betting-hoshiguma578.ts)
//   · 童男 Oguna 212 (betting-dounan212.ts)
//   · 青坊主 Aobouzu 273 (betting-aobouzu273.ts)
//   · 云间不见岳 Lavaforged Fukengaku 586 (betting-mizugaku586.ts)
//   · 狸猫 Tanuki 208 (betting-tanuki208.ts)
//   · 白狼 Hakuro 264 (betting-hakuro264.ts)
//   · 蝎女 Sasori 350 (betting-sasori350.ts)
//   · 古笼火 Koroka 274 (betting-koroka274.ts)
//   · 於菊虫 Okikumushi 318 (betting-okikumushi318.ts)
//   · 椒图 Shouzu 234 (betting-shouzu234.ts)
//   · 赤影妖刀姬 Crimson Yoto 328 (betting-crimson-yoto328.ts)
//   · 弈 Kisei 303 (betting-kisei303.ts)
//   · 猫掌柜 Nekomata 307 (betting-nekomata307.ts)
//   · 河童 Kappa 209 (betting-kappa209.ts)
//   · 首无 Kubinashi 244 (betting-kubinashi244.ts)
//   · 时曜泷夜叉姬 Glorious Takiyashahime 584 (betting-glorious-takiyasha584.ts)
//   · 三尾狐 Mio 202 (betting-mio202.ts)
//   · 饿鬼 Gaki 214 (betting-gaki214.ts)
//   · 傀儡师 Puppeteer 242 (betting-puppeteer242.ts)
//   · 觉 Satori 249 (betting-satori249.ts)
//   · 大岳丸 Otakemaru 333 (betting-otakemaru333.ts)
//   · 瑶音紧那罗 Panharmonic Kinnara 579 (betting-panharmonic-kinnara579.ts)
//   · 骨女 Hone Onna 223 (betting-hone-onna223.ts)
//   · 妙主九命猫 Meowlord Kyuumei Neko 590 (betting-meowlord-kyuumeineko590.ts)
//   · 武士之灵 Warrior Soul 222 (betting-warrior-soul222.ts)
//   · 管狐 Kanko 236 (betting-kanko236.ts)
//   · 歌留多 Karuta 581 (betting-karuta581.ts)
//   · 木之本樱 Sakura Kinomoto 587 (betting-sakura-kinomoto587.ts)
//   · 巫蛊师 Kodokushi 216 (betting-kodokushi216.ts)
//   · 寻香行 Jinkougyou 391 (betting-jinkougyou391.ts)
//   · 二口女 Futakuchi 263 (betting-futakuchi263.ts)
//   · 天剑韧心鬼切 Onikiri Reforged 343 (betting-onikiri-reforged343.ts)
//   · 李小狼 Syaoran Li 588 (betting-syaoran588.ts)
//   · 雨女 Ame Onna 224 (betting-ame-onna224.ts)
//   · 平将门 Taira no Masakado 592 (betting-masakado592.ts)
//   · 葛叶 Kuzunoha 597 (betting-kuzunoha597.ts)
//   · 灼华桃花妖 Shakubana Momo no Sei 598 (betting-shakubana-momo598.ts)
//   · 市加美 Shinigami 600 (betting-shinigami600.ts)
//   · 石长姬 Iwanagahime 608 (betting-iwanagahime608.ts)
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
import { KIT as KAGURA_SADAHARU500 } from "./betting-kagura-sadaharu500.ts";
import { KIT as WENREN_YIXUAN553 } from "./betting-wenren-yixuan553.ts";
import { KIT as DRACONIC_SUZUKA568 } from "./betting-draconic-suzuka568.ts";
import { KIT as YOUKO254 } from "./betting-youko254.ts";
import { KIT as WAVERIDER_ARAKAWA334 } from "./betting-waverider-arakawa334.ts";
import { KIT as OROCHI325 } from "./betting-orochi325.ts";
import { KIT as KAMIMAI340 } from "./betting-kamimai340.ts";
import { KIT as UMIBOZU247 } from "./betting-umibozu247.ts";
import { KIT as RYOMEN258 } from "./betting-ryomen258.ts";
import { KIT as TRUESELF_MIO559 } from "./betting-trueself-mio559.ts";
import { KIT as ENENRA281 } from "./betting-enenra281.ts";
import { KIT as YUKI292 } from "./betting-yuki292.ts";
import { KIT as ITSUMADE286 } from "./betting-itsumade286.ts";
import { KIT as SUZUKA_GOZEN351 } from "./betting-suzuka-gozen351.ts";
import { KIT as ENMA255 } from "./betting-enma255.ts";
import { KIT as GUIJINYANG577 } from "./betting-guijinyang577.ts";
import { KIT as IBARAKI265 } from "./betting-ibaraki265.ts";
import { KIT as YASHA276 } from "./betting-yasha276.ts";
import { KIT as YOUNG_OOTENGU315 } from "./betting-young-ootengu315.ts";
import { KIT as SHENTU_ZIYE567 } from "./betting-shentu-ziye567.ts";
import { KIT as NURA_RIKUO294 } from "./betting-nura-rikuo294.ts";
import { KIT as LOONGJUE573 } from "./betting-loongjue573.ts";
import { KIT as YAMAKAZE296 } from "./betting-yamakaze296.ts";
import { KIT as ITTANMOMEN320 } from "./betting-ittanmomen320.ts";
import { KIT as YOUKINSHI256 } from "./betting-youkinshi256.ts";
import { KIT as INUGAMI574 } from "./betting-inugami574.ts";
import { KIT as KUSURIURI305 } from "./betting-kusuriuri305.ts";
import { KIT as SHOOU291 } from "./betting-shoou291.ts";
import { KIT as HOZUKI308 } from "./betting-hozuki308.ts";
import { KIT as ICHIGO337 } from "./betting-ichigo337.ts";
import { KIT as TIAOTIAO225 } from "./betting-tiaotiao225.ts";
import { KIT as HIGANBANA288 } from "./betting-higanbana288.ts";
import { KIT as FUURI349 } from "./betting-fuuri349.ts";
import { KIT as SESSHOMARU314 } from "./betting-sesshomaru314.ts";
import { KIT as USHINOTOKI228 } from "./betting-ushinotoki228.ts";
import { KIT as CERAMIC_FROG250 } from "./betting-ceramic-frog250.ts";
import { KIT as KYUUMEINEKO207 } from "./betting-kyuumeineko207.ts";
import { KIT as JINMENJU317 } from "./betting-jinmenju317.ts";
import { KIT as INUYASHA313 } from "./betting-inuyasha313.ts";
import { KIT as KIKYO319 } from "./betting-kikyo319.ts";
import { KIT as HOUOUBI252 } from "./betting-hououbi252.ts";
import { KIT as NATSUME576 } from "./betting-natsume576.ts";
import { KIT as ARAKAWA248 } from "./betting-arakawa248.ts";
import { KIT as GASHADOKURO585 } from "./betting-gashadokuro585.ts";
import { KIT as USAGIMARU289 } from "./betting-usagimaru289.ts";
import { KIT as NUSUBITOGAMI558 } from "./betting-nusubitogami558.ts";
import { KIT as HEIYOU227 } from "./betting-heiyou227.ts";
import { KIT as LUKA582 } from "./betting-luka582.ts";
import { KIT as HIMIKO583 } from "./betting-himiko583.ts";
import { KIT as HIGANBANA358 } from "./betting-higanbana358.ts";
import { KIT as KOSODE302 } from "./betting-kosode302.ts";
import { KIT as TSUKUYOMI394 } from "./betting-tsukuyomi394.ts";
import { KIT as TESSO232 } from "./betting-tesso232.ts";
import { KIT as HOSHIGUMA578 } from "./betting-hoshiguma578.ts";
import { KIT as DOUNAN212 } from "./betting-dounan212.ts";
import { KIT as AOBOUZU273 } from "./betting-aobouzu273.ts";
import { KIT as MIZUGAKU586 } from "./betting-mizugaku586.ts";
import { KIT as TANUKI208 } from "./betting-tanuki208.ts";
import { KIT as HAKURO264 } from "./betting-hakuro264.ts";
import { KIT as SASORI350 } from "./betting-sasori350.ts";
import { KIT as KOROKA274 } from "./betting-koroka274.ts";
import { KIT as OKIKUMUSHI318 } from "./betting-okikumushi318.ts";
import { KIT as SHOUZU234 } from "./betting-shouzu234.ts";
import { KIT as CRIMSON_YOTO328 } from "./betting-crimson-yoto328.ts";
import { KIT as KISEI303 } from "./betting-kisei303.ts";
import { KIT as NEKOMATA307 } from "./betting-nekomata307.ts";
import { KIT as KAPPA209 } from "./betting-kappa209.ts";
import { KIT as KUBINASHI244 } from "./betting-kubinashi244.ts";
import { KIT as GLORIOUS_TAKIYASHA584 } from "./betting-glorious-takiyasha584.ts";
import { KIT as MIO202 } from "./betting-mio202.ts";
import { KIT as GAKI214 } from "./betting-gaki214.ts";
import { KIT as PUPPETEER242 } from "./betting-puppeteer242.ts";
import { KIT as SATORI249 } from "./betting-satori249.ts";
import { KIT as OTAKEMARU333 } from "./betting-otakemaru333.ts";
import { KIT as PANHARMONIC_KINNARA579 } from "./betting-panharmonic-kinnara579.ts";
import { KIT as HONE_ONNA223 } from "./betting-hone-onna223.ts";
import { KIT as MEOWLORD_KYUUMEINEKO590 } from "./betting-meowlord-kyuumeineko590.ts";
import { KIT as WARRIOR_SOUL222 } from "./betting-warrior-soul222.ts";
import { KIT as KANKO236 } from "./betting-kanko236.ts";
import { KIT as KARUTA581 } from "./betting-karuta581.ts";
import { KIT as SAKURA_KINOMOTO587 } from "./betting-sakura-kinomoto587.ts";
import { KIT as KODOKUSHI216 } from "./betting-kodokushi216.ts";
import { KIT as JINKOUGYOU391 } from "./betting-jinkougyou391.ts";
import { KIT as FUTAKUCHI263 } from "./betting-futakuchi263.ts";
import { KIT as ONIKIRI_REFORGED343 } from "./betting-onikiri-reforged343.ts";
import { KIT as SYAORAN588 } from "./betting-syaoran588.ts";
import { KIT as AME_ONNA224 } from "./betting-ame-onna224.ts";
import { KIT as MASAKADO592 } from "./betting-masakado592.ts";
import { KIT as KUZUNOHA597 } from "./betting-kuzunoha597.ts";
import { KIT as SHAKUBANA_MOMO598 } from "./betting-shakubana-momo598.ts";
import { KIT as SHINIGAMI600 } from "./betting-shinigami600.ts";
import { KIT as IWANAGAHIME608 } from "./betting-iwanagahime608.ts";

export const POOL_KITS: readonly BettingKit[] = Object.freeze([ZENITSU386, GINTOKI397, ONIKIRI312, INARI, ENMA, KI, KOTODAMA, KAMIKUI, KOI, HIYORIBO297, HOSHIGUMA, DODOMEKI, KAMAITACHI, AZURESTORM, UBUME354, NEZUKO, ZENUNGAIKYO, YAMAWARO, KOMATSUMARU, TAISHAKUTEN, SHUTEN219, FUKENGAKU, VOID_MENREIKI, NINJA_YAMAUSAGI, SHIRO_MUJOU, KINNARA, KARASU_TENGU, LOVEBOUND_KIYOHIME, FROSTY_YUKI_ONNA, KIYOHIME, UBUME262, HANNYA271, UMINOCHOU, YOTO269, SUSANOO, HATSUNE_MIKU, FALLEN_GOD_OROCHI, RETURNER_EBISU, KYONSHI_IMOTO, NEKOGAWA, HAKUZOSU316, TAKIYASHAHIME, INOSUKE, MOUBA, SAKURA, FORTUNEGIVER_ZASHIKI, OSHIROIBABA, IZANAMI557, TAKI561, SHURA_KIDOUMARU396, JOROUGUMO270, WORDLY_AOANDON348, TANJIRO359, RUKIA336, MENREIKI311, HANGAN251, JUZU301, VALIANT_YAMAKAZE357, MAGATSUHI570, KUJAKU_MYOO550, SUSABI283, BAKEKUJIRA324, KANIHIME335, KAININ329, KAGURA_SADAHARU500, WENREN_YIXUAN553, DRACONIC_SUZUKA568, YOUKO254, WAVERIDER_ARAKAWA334, OROCHI325, KAMIMAI340, UMIBOZU247, RYOMEN258, TRUESELF_MIO559, ENENRA281, YUKI292, ITSUMADE286, SUZUKA_GOZEN351, ENMA255, GUIJINYANG577, IBARAKI265, YASHA276, YOUNG_OOTENGU315, SHENTU_ZIYE567, NURA_RIKUO294, LOONGJUE573, YAMAKAZE296, ITTANMOMEN320, YOUKINSHI256, INUGAMI574, SHOOU291, HOZUKI308, KUSURIURI305, ICHIGO337, TIAOTIAO225, HIGANBANA288, FUURI349, SESSHOMARU314, USHINOTOKI228, CERAMIC_FROG250, KYUUMEINEKO207, JINMENJU317, INUYASHA313, KIKYO319, HOUOUBI252, NATSUME576, ARAKAWA248, GASHADOKURO585, USAGIMARU289, NUSUBITOGAMI558, HEIYOU227, LUKA582, HIMIKO583, HIGANBANA358, KOSODE302, TSUKUYOMI394, TESSO232, HOSHIGUMA578, DOUNAN212, AOBOUZU273, MIZUGAKU586, TANUKI208, HAKURO264, SASORI350, KOROKA274, OKIKUMUSHI318, SHOUZU234, CRIMSON_YOTO328, KISEI303, NEKOMATA307, KAPPA209, KUBINASHI244, GLORIOUS_TAKIYASHA584, MIO202, GAKI214, PUPPETEER242, SATORI249, OTAKEMARU333, PANHARMONIC_KINNARA579, HONE_ONNA223, MEOWLORD_KYUUMEINEKO590, WARRIOR_SOUL222, KANKO236, KARUTA581, SAKURA_KINOMOTO587, KODOKUSHI216, JINKOUGYOU391, FUTAKUCHI263, ONIKIRI_REFORGED343, SYAORAN588, AME_ONNA224, MASAKADO592, KUZUNOHA597, SHAKUBANA_MOMO598, SHINIGAMI600, IWANAGAHIME608]);
