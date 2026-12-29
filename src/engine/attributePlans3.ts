import { opener, type AttributeBook } from './attributePlans'

const anaxa = 'https://www.taptap.cn/moment/664180677553423943'
const butterfly = 'https://www.taptap.cn/moment/744610777645713691'
const evernight = 'https://www.taptap.cn/moment/719839332516495908'

export const attributePlans3: AttributeBook = {
  // 遐蝶。保留诗人作为参照，救世主不沿用诗人的压速评分。
  '1407': [
    {
      key: 'savior',
      title: '救世主 · 生命鞋',
      cavern: '127',
      body: 'crit',
      priority: { crit: 10, cd: 9, hpPct: 9, spd: 5 },
      basis: '攻略',
      source: butterfly,
      note: '遐蝶、长夜月、昔涟、风堇。保留生命鞋和拾骨地，改用暴击衣补回诗人的暴击。速度是有效词条。看死龙退场后的下一次战技能否赶在长夜月之前，以及救世主对队友伤害的覆盖。',
    },
    {
      key: 'savior-tempo',
      title: '救世主 · 超月配速',
      cavern: '127',
      body: 'crit',
      priority: { crit: 10, cd: 9, hpPct: 9, spd: 9 },
      basis: '玩家经验',
      source: 'https://www.hoyolab.com/article/44702609',
      note: '与救世主生命鞋用相同主属性，只提高速度副词条优先级。带「让告别，更美一些」时，结合死龙退场提前和长夜自爆后的加速，看遐蝶能否多打一次战技。若先后不变，优先保留生命和双暴。',
    },
    {
      key: 'savior-fast',
      title: '救世主 · 速度鞋',
      cavern: '127',
      body: 'crit',
      feet: 'spd',
      priority: { crit: 10, cd: 9, hpPct: 9, spd: 5 },
      basis: '机制对照',
      source: butterfly,
      note: '长夜月也穿速度鞋时，对照救世主生命鞋，只换脚部。检查首次召龙前的有效耗血、第二次新蕊充满时间和前 300 行动值内的喷火轮数。保留生命绳，充能效率不增加新蕊。',
    },
    opener(
      '沿用救世主和速度鞋，与同配拾骨地比。无生存位的长夜月、昔涟、记忆主队只测短局，先看遐蝶首动前是否已有可用增益，再看提前的一次耗血能否提早召龙。充能效率不影响新蕊。',
      {
        title: '救世主 · 翁瓦克',
        from: 'savior-fast',
      },
    ),
  ],
  // 长夜月。区分给忆灵提供暴伤与本人主输出，不能把冰伤球当成换鞋的收益。
  '1413': [
    {
      key: 'swift',
      title: '忆灵辅助 · 速度鞋',
      feet: 'spd',
      priority: { spd: 6 },
      basis: '攻略',
      source: evernight,
      note: '遐蝶队保留暴伤衣、生命球和生命绳。速度鞋让本体更早续召长夜，长夜有自己的速度。比较长夜自爆次数、队伍耗血和死龙首次登场时点，同时观察暴伤转赠与生存。',
    },
    {
      key: 'carry-swift',
      title: '长夜主攻 · 速度鞋',
      from: 'carry',
      feet: 'spd',
      priority: { spd: 6 },
      basis: '机制对照',
      source: evernight,
      note: '多忆灵队保留冰伤球和乐园，与主攻生命鞋比较。看自爆后能否及时补召、长夜每次消耗的忆质和场上忆灵数量。提前开出战技但少打一轮高忆质爆发时，按整队总伤判断。',
    },
    opener(
      '保留主攻的冰伤球和速度鞋。让昔涟与记忆主先布置增益，测试长夜月能否在第一轮群攻前召出长夜。换下乐园会少掉多忆灵增伤。',
      {
        title: '主攻 · 翁瓦克',
        from: 'carry-swift',
      },
    ),
  ],
  '1401': [
    {
      key: 'energy',
      title: '速度鞋 · 充能绳',
      rope: 'err',
      basis: '机制对照',
      source: 'https://news.17173.com/content/01162025/181223632.shtml',
      note: '少目标、队友群攻供能不足时测试。保留双智识与速度鞋，观察额外一次终结技及自拉能否赶在换波前。队友命中人数带来的固定回能不受充能绳放大。',
    },
    opener(
      '那刻夏若负责先铺弱点，要先于大黑塔。与速度鞋出云比，观察第一次终结技前的解读层数和强化战技次数，避免抢在供能队友之前空耗战技点。',
      { title: '双智识 · 翁瓦克' },
    ),
  ],
  '1402': [
    {
      key: 'e1-attack',
      title: '一魂续大 · 攻击绳',
      rope: 'atkPct',
      basis: '攻略',
      source: 'https://www.taptap.cn/moment/636171899621082529',
      note: '优先在一魂已有命中回能、队内还有星期日或藿藿时试。保留速度鞋，记录倒计时前能否续上终结技、衣匠是否退场。选择方案不会自动调整星魂。',
    },
    opener(
      '与速度鞋充能绳的奇想蕉乐园比。阿格莱雅先召衣匠，再由星期日把两者一起拉起。只提前本体的首次自然行动，不把衣匠也按 40% 提前。',
      { title: '抢先召衣匠 · 翁瓦克' },
    ),
  ],
  '1405': [
    {
      key: 'solo-pull',
      title: '单智识 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 2 },
      basis: '攻略',
      source: anaxa,
      note: '高速星期日或布洛妮娅负责拉人，保留领航员和竞技场。比较被拉前能否自然出手、额外战技次数及军功消耗。低一速双动队优先回到速度鞋。',
    },
    {
      key: 'solo-eagle',
      title: '单智识 · 翔鹰',
      cavern: '110',
      basis: '机制对照',
      source: anaxa,
      note: '单智识主攻只换翔鹰，保留速度鞋、攻击绳和竞技场。检查终结技后的提前能否插入一次战技，别让紧随其后的星期日拉条抵消收益。',
    },
    opener(
      '保留单智识评分和攻击绳。在刻律德菈、星期日、阮·梅队里，测试先铺弱点再接受拉条；先手时若还没有军功，应看复制战技落在哪一次行动。',
      { title: '单智识 · 翁瓦克' },
    ),
  ],
  '1406': [
    {
      key: 'eagle',
      title: '记录辅助 · 翔鹰',
      cavern: '110',
      basis: '机制对照',
      source: 'https://www.prydwen.gg/star-rail/characters/cipher',
      note: '与高速减益配置比较，保留原光锥和各档命中取舍。换掉两套速度两件后先检查战内 170 速，开大后能否在下一轮主输出前重挂减益。达不到速度档时优先双速度套。',
    },
  ],
  '1409': [
    {
      key: 'life',
      title: '高速治疗 · 生命绳',
      rope: 'hpPct',
      basis: '机制对照',
      source: 'https://www.prydwen.gg/star-rail/characters/hyacine',
      note: '长夜月与遐蝶队中维持速度鞋和治疗衣，对照充能绳。看风堇大招提高生命上限的覆盖、小伊卡伤害和全队实际恢复，避免把溢出治疗全部当成新蕊。',
    },
  ],
  '1014': [
    {
      key: 'energy',
      title: '速度鞋 · 充能绳',
      rope: 'err',
      basis: '机制对照',
      source: 'https://www.prydwen.gg/star-rail/characters/saber',
      note: '保留生研院和速度鞋，比较自己行动回能后，第二次终结技能否提前到辅助增益结束前。炉心等固定回能另算。若终结技次数与施放时点相同，回看攻击绳的单次伤害。',
    },
    opener(
      '让指定辅助先给船长叠层，接 Saber 自然回合，再由星期日拉起。与速度鞋生研院比较首大时点、魔力放出与前 300 行动值内的整队伤害。',
      { title: '首轮炉心 · 翁瓦克' },
    ),
  ],
  '1015': [
    {
      key: 'volley-energy',
      title: '连射 · 充能绳',
      rope: 'err',
      basis: '机制对照',
      source: 'https://www.prydwen.gg/star-rail/characters/archer',
      note: '保留低速攻击鞋，远坂凛与花火负责攒点拉条。比较第几发战技后能开大、随后追击返还的战技点和下一次连射长度。首轮战技点不足时先排供点顺序。',
    },
  ],
  '1408': [
    opener(
      '比较白厄第一次自然战技能否挤在星期日或布洛妮娅拉条之前，记录变身前的火种与进入领域时的行动值。翁瓦克不补火种，也不改变变身后的固定行动。',
      { title: '首轮火种 · 翁瓦克' },
    ),
  ],
  '1410': [
    {
      key: 'energy',
      title: '持续伤害 · 充能绳',
      rope: 'err',
      basis: '机制对照',
      source: 'https://www.prydwen.gg/star-rail/characters/hysilens',
      note: '卡芙卡频繁引爆的队伍里只改绳子。检查结界和减防是否原本就能覆盖，终结技能否早一轮引爆，同时核对沉欢所需攻击力和实际效果命中。',
    },
  ],
  '1414': [
    {
      key: 'shield-atk',
      title: '厚盾 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 4 },
      basis: '攻略',
      source: 'https://www.taptap.cn/moment/727541351129812724',
      note: '靠入场提前指定同袍，攻击鞋提高护盾和同袍加攻。检查首个主输出回合前能否完成指定，后续回点和补盾是否及时。龙灵独立行动，不将鞋的速度折算给龙灵。',
    },
  ],
}
