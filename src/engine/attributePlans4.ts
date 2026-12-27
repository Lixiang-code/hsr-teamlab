import { opener, type AttributeBook } from './attributePlans'

const ashveil = 'https://news.17173.com/content/03282026/095512951.shtml'
const blade = 'https://www.taptap.cn/moment/810486624809914225'
const rin = 'https://www.taptap.cn/moment/829804143357985127'
const voyage = 'https://www.taptap.cn/moment/826705096573191226'
const ellen = 'https://uu-top.com/zh-hant/blog/hsr-ellen-build'

export const attributePlans4: AttributeBook = {
  '1501': [
    {
      key: 'fast-atk',
      title: '速度鞋 · 攻击绳',
      from: 'fast',
      rope: 'atkPct',
      basis: '实战配置',
      source: 'https://www.bilibili.com/video/BV12PPhzREsr/',
      note: '参考王棋三拐一的速度鞋攻击绳搭配。爻光、花火与阿哈同队时，对照速度鞋充能绳，先看战中能否达到 3600 攻击，再看开播时可用点数与首大时点。',
    },
    opener(
      '用速度鞋充能绳，对照朋克洛德。让爻光先建结界、花火先补点，再看火花能否赶在第一次阿哈时刻前打完直播。若开播过早，缺点会缩短互动。',
      {
        title: '抢开直播 · 翁瓦克',
        from: 'fast',
      },
    ),
  ],
  '1502': [
    {
      key: 'lead-atk',
      title: '首位加攻 · 露莎卡',
      planar: '317',
      basis: '攻略',
      source: 'https://news.17173.com/content/02132026/153803542.shtml',
      note: '首位放依赖攻击转化的火花。翁瓦克和露莎卡都给充能效率，改用露莎卡前先检查爻光是否仍能提前建结界。首位是银狼 LV.999 时，攻击转化的理由不成立。',
    },
  ],
  '1504': [
    {
      key: 'damage-pull',
      title: '拉条副攻 · 攻击鞋',
      feet: 'atkPct',
      priority: { crit: 10, atkPct: 7, cd: 6, spd: 2, atk: 2 },
      gradePriority: { 极高: { crit: 7, atkPct: 9, cd: 8 } },
      basis: '攻略',
      source: ashveil,
      note: '仅在晴歌稳定拉不死途、丹恒·腾荒也把同袍给他时试。与高速副输出比较饲饵建立时间、终结技补充能和追击总段数。若承担主要供追击任务，优先高速路线。',
    },
    {
      key: 'hybrid-eagle',
      title: '追击副攻 · 翔鹰充能',
      cavern: '110',
      rope: 'err',
      priority: { spd: 10, crit: 5, cd: 4, atkPct: 4 },
      basis: '攻略',
      source: 'https://mobalytics.gg/honkai-star-rail/characters/ashveil-build-guide',
      note: '保留暴击衣、雷伤球、千星和副攻光锥，区别于生存主属性的辅助配装。搭配飞霄看追击次数、飞黄、换目标后的空档和个人伤害，速度仍是首要副属性。',
    },
    {
      key: 'hybrid-energy',
      title: '大公副攻 · 充能绳',
      rope: 'err',
      basis: '机制对照',
      source: ashveil,
      note: '与默认大公副攻仅差绳子。固定饲饵和队友攻击频率，先看一根充能绳能否多出大招和追击，再与翔鹰充能绳比较行动提前的净收益。',
    },
  ],
  '1505': [
    {
      key: 'slow',
      title: '好活留存 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 0, crit: 7 },
      basis: '攻略',
      source: 'https://news.17173.com/content/05132026/172718216.shtml',
      note: '爻光和欢愉主带动阿哈时刻，绯英以暴伤转欢愉为主。攻击鞋用于降低回合频率，比较开大时持有的好活、狐狸出手次数与自然回能。慢速导致少开大时再看原方案。',
    },
    opener(
      '保留高速暴伤衣与充能绳。让爻光先建结界，检验绯英的首大与狐狸追击能否赶在敌方关键动作前。回合提前也可能令好活更早到期。',
      {
        title: '抢先启动 · 翁瓦克',
      },
    ),
  ],
  '1506': [
    {
      key: 'diviner',
      title: '高速转欢愉 · 卜者',
      cavern: '130',
      priority: { spd: 10, crit: 4 },
      basis: '攻略',
      source: 'https://news.17173.com/content/04232026/125824315.shtml',
      note: '未带爻光或队内没有第二套卜者时，对照魔法少女。卜者看战前 160 速，银狼本人看战斗内提速与欢愉度。比较叠层穿防、全队欢愉和首轮出手次数。保留防御绳。',
    },
    opener(
      '保留魔法少女和速度第一的评分。用爻光、阿哈、欢愉主对照朋克洛德，观察第一次攒满隐藏分、首轮强化普攻和阿哈时刻的顺序。充能效率不增加隐藏分。',
      {
        title: '抢开强化 · 翁瓦克',
      },
    ),
  ],
  '8009': [
    {
      key: 'eagle',
      title: '欢愉技点名 · 翔鹰',
      cavern: '110',
      basis: '攻略',
      source: 'https://gachage.win/zh/hsr/characters/trailblazer-elation/',
      note: '绯英或银狼 LV.999 队里保留翁瓦克和原有分档衣服。比较开大后能否提前产点、再次点名，以及换套后战中是否仍有 2200 攻击。',
    },
    {
      key: 'sacerdos',
      title: '单体增益 · 司铎',
      cavern: '121',
      basis: '实战配置',
      source: 'https://www.bilibili.com/video/BV1bXtb6qEUY/',
      note: '参考绯英、爻光、欢愉主、藿藿队。沿用翁瓦克，利用指定单名队友的终结技提高暴伤。检查实际被点名者和后续伤害窗口，阿哈在场时自动选人可能改变收益。',
    },
  ],
  '1507': [
    {
      key: 'energy',
      title: '结界主攻 · 充能绳',
      rope: 'err',
      basis: '攻略',
      source: blade,
      note: '优先测试零魂终结技循环不稳的情况。保留各档双暴衣和速度鞋，复查拾骨地的 5000 生命与结界内能否二动，同时比较失去生命绳后的额外战技伤害。',
    },
    {
      key: 'fire',
      title: '结界副攻 · 火伤球',
      sphere: 'bonus',
      basis: '攻略',
      source: 'https://news.17173.com/content/06012026/184803616.shtml',
      note: '黄泉队若千冶·刃还要补伤害，保留名冶、速度鞋与生命绳，换火伤球。比较个人伤害、生命上限和敌人首轮集火后的存活情况。',
    },
    {
      key: 'slow',
      title: '拉条主攻 · 生命鞋',
      feet: 'hpPct',
      priority: { spd: 2 },
      basis: '机制对照',
      source: blade,
      note: '晴歌等队友能稳定代拉时，与速度鞋比较结界内实际出手次数和额外战技收益。70 速倒计时不跟随本体减速，先确认增益窗口没有少一动。',
    },
  ],
  '1508': [
    {
      key: 'energy',
      title: '宝石主攻 · 充能绳',
      rope: 'err',
      basis: '攻略',
      source: rin,
      note: '以远坂凛为主输出，保留量子球、速度鞋和天国。比较首次强化战技后下一次开大的时点、宝石余量、战技点消耗与攻击绳单次伤害。',
    },
    {
      key: 'battery-eagle',
      title: '供点 · 翔鹰千星',
      from: 'battery',
      cavern: '110',
      planar: '326',
      basis: '攻略',
      source: rin,
      note: 'Archer 队保留辅助光锥和充能绳。多目标可早拿首杀时，检查千星暴伤启动、风套提前是否赶在连射前补点。无杂兵的首领战不要预先计入首杀加成。',
    },
    opener(
      '银狼先挂减防，花火负责第二次拉起，观察首轮宝石和强化战技消耗。与天国相比会失去同回合集中耗点的暴伤收益。',
      { title: '宝石主攻 · 翁瓦克' },
    ),
  ],
  '1509': [
    {
      key: 'energy',
      title: '兴致爆发 · 充能绳',
      rope: 'err',
      basis: '攻略',
      source: 'https://www.miyoushe.com/sr/article/76909282',
      note: '双王队保留攻击鞋、雷伤球和生研院。队友终结技与一魂的固定返还能量单独看，比较本人的自然回能能否把第二次大招提到关键窗口内。',
    },
  ],
  '1510': [
    {
      key: 'energy',
      title: '拓星助战 · 充能绳',
      rope: 'err',
      basis: '攻略',
      source: voyage,
      note: '有晴歌或星期日拉条、队伍能连续触发助战时，保留攻击鞋与坠星启航地，比较首大、后续开炮轮数和自动助战回能。每次助战的伤害也会因少一根攻击绳而变化。',
    },
    {
      key: 'active',
      title: '刷新助战 · 速度鞋',
      feet: 'spd',
      priority: { spd: 7 },
      basis: '机制对照',
      source: voyage,
      note: '有开拓同行且队友行动快时，比较姬子战技刷新前助战次数是否提前用完。记录实际助战数和光束、开炮的时点，与攻击鞋逐项核对。',
    },
    opener(
      '速度鞋与攻击绳保持不变，观察瓦尔特和阮·梅先行时，姬子能否在星期日拉条前先刷新助战。对照坠星启航地，要把暴击和同行暴伤的损失算进去。',
      {
        title: '先手助战 · 翁瓦克',
        from: 'active',
      },
    ),
  ],
  '1512': [
    {
      key: 'team-speed',
      title: '乐手提速 · 翁法罗斯',
      planar: '323',
      basis: '攻略',
      source: 'https://a.4399.cn/gl/53993893_359324.html',
      note: '专锥带来首动提前、队内没有相同饰品时使用。换下翁瓦克，检查乐手登场后全队 8% 提速是否改变主输出与辅助的先后。乐手初速仍按晴歌战前速度计算。',
    },
  ],
  '1513': [
    {
      key: 'diviner',
      title: '热意追击 · 卜者',
      gradePriority: { 极高: { crit: 3, cd: 6 } },
      cavern: '130',
      basis: '攻略',
      source: 'https://www.taptap.cn/moment/845001420338889221',
      note: '砂金·戏浪作为单欢愉的追击队友时试。核对战前 160 速的暴击档、战中提速转欢愉与战技重置热意的频率。同名卜者增益不叠加。',
    },
  ],
  '1503': [
    {
      key: 'eagle',
      title: '治疗解控 · 翔鹰',
      cavern: '110',
      basis: '攻略',
      source: 'https://www.taptap.cn/moment/853647340102223589',
      note: '保留翁瓦克与本档防御衣或治疗衣。战中防御达到 2400 后比较终结技后的行动提前、解控和补点。队友触发的固定回能不受充能效率放大。',
    },
  ],
  '1514': [
    {
      key: 'pull',
      title: '强化普攻 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 2, atkPct: 9 },
      basis: '攻略',
      source: ellen,
      note: '晴歌或记忆主稳定拉起艾莲时试，保留充能绳。观察耀嘉音大招联动、强普次数与咬合力溢出，检查攻击鞋能否补偿少掉的自然行动。',
    },
    {
      key: 'atk-rope',
      title: '强化普攻 · 攻击绳',
      rope: 'atkPct',
      basis: '机制对照',
      source: ellen,
      note: '专锥与外部供能使终结技稳定时，保留速度鞋单换攻击绳。记录与耀嘉音联动的强普是否减少，避免同时换鞋、换绳混淆回转收益。',
    },
    opener(
      '耀嘉音、晴歌、花火同队，对照速度鞋竞技场。核对队友攻击积累咬合力的时点、额外行动与拉条是否重合，以及首次强化普攻的增益覆盖。',
      {
        title: '首轮强普 · 翁瓦克',
      },
    ),
  ],
  '1515': [
    {
      key: 'eagle',
      title: '供点与普攻 · 翔鹰',
      cavern: '110',
      basis: '攻略',
      source: 'https://tlnd.cc/blog/zh/honkai-star-rail/astra-yao',
      note: '首位放艾莲，保留露莎卡和充能绳。比较大招后是否能多一次回点、艾莲联动强普次数及战技加攻。换下异端后复核自身攻击门槛。',
    },
  ],
}
