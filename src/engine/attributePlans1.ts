import { opener, type AttributeBook } from './attributePlans'

const jingliu = 'https://www.taptap.cn/moment/701776116649558828'
const eagle = 'https://news.17173.com/content/07312025/103303280.shtml'
const himeko = 'https://www.miyoushe.com/ys/article/47778365'
const puppet = 'https://www.gamersky.com/handbook/202401/1695457_6.shtml'

export const attributePlans1: AttributeBook = {
  '1003': [
    {
      key: 'active',
      title: '追击直伤 · 速度鞋',
      feet: 'spd',
      priority: { spd: 8 },
      basis: '机制对照',
      source: himeko,
      note: '火弱虚构和黑塔同队，保留大公、火伤球和攻击绳。比较战技能否先压到半血或击破，带出队友追击。队友能自行破韧时核对单次追击损失。',
    },
    {
      key: 'active-energy',
      title: '速度鞋 · 充能绳',
      from: 'active',
      rope: 'err',
      basis: '攻略',
      source: himeko,
      note: '沿用追击直伤的速度鞋。候补很多时查首轮终结技、清完首批后的第二次群攻，以及两次主动群攻之间插入的追击数。',
    },
    opener(
      '忘归人、大丽花和同谐主配超击破姬子。尽量先开伴舞和减防，再用姬子战技打首轮击破。对照劫火，检查少掉的速度和击破特攻。',
      {
        title: '超击破 · 翁瓦克',
        from: 'superbreak',
      },
    ),
  ],
  '1004': [
    {
      key: 'damage-energy',
      title: '直伤 · 充能绳',
      from: 'damage',
      rope: 'err',
      basis: '机制对照',
      source: 'https://www.hsrarchive.cc/characters/1004/',
      note: '以失重直伤和弹射为主，保留先驱、命中转攻击与输出光锥。低敌人数时，观察充能绳能否在敌方出手前多开一次终结技，把减速和推条也计入收益。',
    },
  ],
  '1005': [
    {
      key: 'dot-energy',
      title: '系囚引爆 · 充能绳',
      from: 'dot',
      rope: 'err',
      basis: '机制对照',
      source: 'https://www.prydwen.gg/star-rail/characters/kafka',
      note: '固定黑天鹅和海瑟音，保持系囚、沉欢和本档命中配法。对照攻击绳的触电伤害与充能绳多出的全体引爆，复查战内攻击门槛。',
    },
    opener(
      '阮·梅、黑天鹅、海瑟音与卡芙卡。保留翔鹰充能绳，让队友先上持续伤害，再接卡芙卡首次引爆。若先于挂持续伤害的队友行动，需重排首轮。',
      {
        title: '翔鹰引爆 · 翁瓦克',
      },
    ),
  ],
  '1013': [
    {
      key: 'active',
      title: '主动压血 · 速度鞋',
      feet: 'spd',
      priority: { spd: 8 },
      basis: '机制对照',
      source: puppet,
      note: '黑塔与姬子或翡翠同队时，保留大公和茨冈尼亚。看谁先把新一批敌人压过半血线，提前一次战技是否多带出一轮追击。',
    },
    {
      key: 'active-energy',
      title: '速度鞋 · 充能绳',
      from: 'active',
      rope: 'err',
      basis: '攻略',
      source: puppet,
      note: '保留速度鞋，比较补怪后能否立刻开大压半血，以及追击击杀与队友击杀的差别。持续出怪时优先看整队积分和终结技次数。',
    },
  ],
  '1102': [
    {
      key: 'natural',
      title: '再现 · 速度鞋',
      feet: 'spd',
      priority: { spd: 4 },
      basis: '机制对照',
      source: 'https://www.prydwen.gg/star-rail/characters/seele',
      note: '在缺乏稳定拉条、杂兵可一击收掉的场合，比较多一次自然行动与攻击鞋的击杀线。战技加速需出手后获得，开场与再现阶段分开看。',
    },
    opener(
      '对照量子套速度鞋竞技场。银狼先植弱或减防、停云先挂赐福，再让希儿收掉杂兵。提前行动却错过首杀时，检查再现有没有因此减少。',
      {
        title: '抢首杀 · 翁瓦克',
        from: 'natural',
      },
    ),
  ],
  '1107': [
    {
      key: 'counter-energy',
      title: '压速反击 · 充能绳',
      rope: 'err',
      basis: '攻略',
      source: 'https://news.17173.com/content/08122024/145703361.shtml',
      note: '延续诗人压速，不带停云时对照攻击绳。敌人连续出手时记录强化反击覆盖、吸引攻击效果与反击次数。已经能持续开大的场合更看重单发反击。',
    },
  ],
  '1112': [
    {
      key: 'bank',
      title: '追击联动 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 3 },
      basis: '攻略',
      source: 'https://ol.3dmgame.com/gl/285870.html',
      note: '飞霄或真理医生高频追击推动账账。对照速度鞋时看负债证明落点、首次转火和账账的强化次数，攻击鞋收益主要来自每次追击的伤害。',
    },
  ],
  '1202': [
    {
      key: 'eagle',
      title: '翔鹰 · 高频供能',
      cavern: '110',
      priority: { spd: 10, atkPct: 5 },
      basis: '攻略',
      source: 'https://www.gamersky.com/handbook/202305/1593691.shtml',
      note: '停云辅景元或银枝，保留翁瓦克和充能绳，单换风套。记录第二次大招能否赶在主输出需要能量之前，核对赐福覆盖、攻击转赠上限与额外产点。',
    },
  ],
  '1204': [
    {
      key: 'lord-pull',
      title: '拉神君 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 2 },
      basis: '攻略',
      source: 'https://news.17173.com/content/12082024/093304549.shtml',
      note: '由高速星期日和晴歌轮流拉条。攻击鞋提高神君每段伤害，但先看景元能否在神君前叠够段数。慢一速星期日的双动轴另用速度鞋。',
    },
    opener(
      '停云上赐福后景元战技，再由星期日拉起景元和神君。对照速度鞋奇想蕉乐园，检查神君第一次落地的段数、景元出手数和第二次开大时点。',
      {
        title: '首轮叠神君 · 翁瓦克',
      },
    ),
  ],
  '1205': [
    opener(
      '晴歌、缇宝与记忆主支援时，测试先开地狱变再由队友拉起。检查换下拾骨地后的生命上限、追击次数和生存，低血量本身不代表节奏更快。',
      {
        title: '首轮耗血 · 翁瓦克',
      },
    ),
  ],
  '1212': [
    {
      key: 'pull',
      title: '转魄 · 生命鞋',
      feet: 'hpPct',
      priority: { spd: 2 },
      basis: '攻略',
      source: jingliu,
      note: '强化镜流由高速花火或星期日拉起，保留各档的生命和冰伤球选择。比较转魄内的强化战技伤害与转魄外多一次自然战技的价值。',
    },
    {
      key: 'energy',
      title: '转魄 · 充能绳',
      rope: 'err',
      basis: '攻略',
      source: jingliu,
      note: '速度鞋不变，测试无稳定外部供能时终结技能否在转魄结束前补上。比较每轮强化战技数、生命上限和实际耗血触发，避免只看开大次数。',
    },
    opener(
      '速度鞋配星期日、晴歌、记忆主。看镜流能否先用一次普通战技积累朔望，再让辅助把增益留给强化战技。复查失去拾骨地的双暴与生命收益。',
      {
        title: '先叠朔望 · 翁瓦克',
      },
    ),
  ],
  '1213': [
    {
      key: 'active',
      title: '三阶普攻 · 速度鞋',
      feet: 'spd',
      priority: { spd: 7 },
      basis: '攻略',
      source: 'https://www.gamersky.com/handbook/202308/1639150.shtml',
      note: '饮月保留充能绳，战技点与逆鳞都够用时试速度鞋。记录三阶普攻次数、额外自然行动是否被迫普攻攒点，以及奇缘追击是否提前。',
    },
    opener(
      '沿用速度鞋充能绳，花火、晴歌、耀嘉音供点与拉条。检查第一次行动前的共享战技点与逆鳞总数，提前空转或少打一阶都会改变后续奇缘计数。',
      {
        title: '三阶起手 · 翁瓦克',
        from: 'active',
      },
    ),
  ],
  '1302': [
    {
      key: 'short-eagle',
      title: '短大供能 · 翔鹰',
      from: 'short',
      cavern: '110',
      planar: '317',
      priority: { spd: 10, break: 1 },
      basis: '攻略',
      source: eagle,
      note: '大黑塔放首位，银枝用翔鹰与露莎卡。无物理弱点时对照怪盗的击破回能。先检查自动策略实际选择哪一档大招，再统计行动提前和给大黑塔叠层的频率。',
    },
    opener(
      '银枝自己主攻，晴歌、停云、缇宝供能。与短终结技方案比较第一次清怪、补位后再开大和茨冈尼亚叠层收益。保留怪盗和充能绳。',
      {
        title: '短大清场 · 翁瓦克',
        from: 'short',
      },
    ),
  ],
  '1305': [
    {
      key: 'assist',
      title: '追击 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 3 },
      basis: '攻略',
      source: 'https://www.gamersky.com/handbook/202401/1697972_4.shtml',
      note: '稳定三负面并有队友拉条时，对照速度鞋。检查战技判定时的实际负面数、大招标记被队友兑现的次数和首轮追击总伤。',
    },
    opener(
      '不死途、千冶·刃先启动，真理医生在知更鸟开大前先打一次战技。若减益还没齐，提前出手会降低追击触发率。与速度鞋都蓝对照。',
      {
        title: '协奏前追击 · 翁瓦克',
      },
    ),
  ],
}
