import type { ConePlan } from './coneTypes'

// 按当前角色形态和默认遗器路线选择，补充依据与适用条件见 docs/cone-plans1.md。
export const conePlans1: Record<string, ConePlan> = {
  // 三月七
  '1001': {
    low: '21002',
    mid: '21053',
    high: '23023',
    note: '反击型护盾。中配提升护盾量和全队伤害，高配由反击施加易伤。',
    source: 'https://www.prydwen.gg/star-rail/characters/march-7th',
  },
  // 丹恒
  '1002': {
    low: '21010',
    mid: '24001',
    high: '23001',
    note: '多段战技对同一目标叠论剑。高配看实战速度，达到 160 速取满档。',
    source: 'https://www.prydwen.gg/star-rail/characters/dan-heng',
  },
  // 姬子
  '1003': {
    low: '21020',
    mid: '24004',
    high: '23010',
    note: '混沌兼顾战技和击破后追击，拂晓能增幅两者。频繁击破的多怪环境可换银河铁道之夜。',
    source: 'https://www.prydwen.gg/star-rail/characters/himeko',
  },
  // 瓦尔特
  '1004': {
    low: '21015',
    mid: '21061',
    high: '23043',
    note: '强化后走高速失重辅助。中配挂易伤，高配看出手时是否达到 170 速追加减防。',
    source: 'https://www.prydwen.gg/star-rail/characters/welt',
  },
  // 阿兰
  '1008': {
    low: '21012',
    mid: '24000',
    high: '23044',
    note: '低血量时秘密誓心有额外收益。高配加基础速度和穿防，终结技后可增幅下一回合前的伤害。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/arlan/',
  },
  // 艾丝妲
  '1009': {
    low: '21018',
    mid: '23003',
    high: '23019',
    note: '高频开大用舞舞舞拉全队。中配取常驻充能，高配偏向开波回能和开大全队增伤。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/asta/',
  },
  // 黑塔
  '1013': {
    low: '21020',
    mid: '24004',
    high: '23010',
    note: '清杂可用击杀叠暴伤。拂晓适合转圈追击，多目标虚构可换银河铁道之夜。',
    source: 'https://www.prydwen.gg/star-rail/characters/herta',
  },
  // 布洛妮娅
  '1101': {
    low: '21025',
    mid: '23003',
    high: '23034',
    note: '单体拉条后接主输出。星期日光锥按单体战技回能和恢复战技点，群体终结技不能计入这项触发。',
    source: 'https://www.prydwen.gg/star-rail/characters/bronya',
  },
  // 希儿
  '1102': {
    low: '21010',
    mid: '24001',
    high: '23001',
    note: '默认无花火，先靠战技自提速，按速度档享受增益。提高战技点上限时可比较理想燃烧的地狱。',
    source: 'https://www.prydwen.gg/star-rail/characters/seele',
  },
  // 希露瓦
  '1103': {
    low: '21020',
    mid: '24004',
    high: '23037',
    note: '走触电直伤路线。高配开大提高战技和大招伤害，希露瓦能量上限不足 140，不计返还战技点。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/serval/',
  },
  // 杰帕德
  '1104': {
    low: '21002',
    mid: '21053',
    high: '23005',
    note: '终结技全队施盾。战斗频繁受击时，制胜的瞬间提高受击权重并补防御和冻结命中。',
    source: 'https://www.prydwen.gg/star-rail/characters/gepard',
  },
  // 娜塔莎
  '1105': {
    low: '21000',
    mid: '23013',
    high: '23017',
    note: '低配提高充能，中配堆生命治疗，高配在队友开大时额外救急并给受疗者叠攻击。',
    source: 'https://www.prydwen.gg/star-rail/characters/natasha',
  },
  // 佩拉
  '1106': {
    low: '21015',
    mid: '22000',
    high: '23043',
    note: '新手任务可利用自己的减防来回能。高配走高速追加减防，实战检查 170 速档。',
    source: 'https://www.prydwen.gg/star-rail/characters/pela',
  },
  // 克拉拉
  '1107': {
    low: '21019',
    mid: '23002',
    high: '23030',
    note: '沿用低速诗人。高配用云璃光锥增加受击机会和反击增伤，避免额外基础速度影响诗人档位。',
    source: 'https://www.prydwen.gg/star-rail/characters/clara',
  },
  // 桑博
  '1108': {
    low: '21008',
    mid: '23029',
    high: '23043',
    note: '以风化辅助为主。中配用持续伤害升级易伤，高配在 170 速以上争取第二层减防。',
    source: 'https://www.prydwen.gg/star-rail/characters/sampo',
  },
  // 虎克
  '1109': {
    low: '21026',
    mid: '24000',
    high: '23044',
    note: '低配攻击灼烧目标。高配基础速度配合格拉默，终结技本身按启动增伤前结算。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/hook/',
  },
  // 青雀
  '1201': {
    low: '21020',
    mid: '21034',
    high: '23028',
    note: '高配取暴击率与终结技穿防，四魂后可利用追击增益。强化普攻本身不算追击。',
    source: 'https://www.prydwen.gg/star-rail/characters/qingque',
  },
  // 停云
  '1202': {
    low: '21018',
    mid: '23003',
    high: '23034',
    note: '赐福和终结技均指定单个队友，适合回到大地的飞行。要抢轮次时仍可改用舞舞舞。',
    source: 'https://www.prydwen.gg/star-rail/characters/tingyun',
  },
  // 景元
  '1204': {
    low: '21040',
    mid: '21060',
    high: '23060',
    note: '中配增幅神君和大招。高配取姬子·启行光锥的常驻穿防，单独使用时不预设助战层数。',
    source: 'https://www.prydwen.gg/star-rail/characters/jing-yuan',
  },
  // 素裳
  '1206': {
    low: '21010',
    mid: '24001',
    high: '23027',
    note: '直伤兼击破。高配提高击破特攻，战中达到 150% 后再判定提速，另查塔利亚 145 速门槛。',
    source: 'https://www.prydwen.gg/star-rail/characters/sushang',
  },
  // 彦卿
  '1209': {
    low: '21010',
    mid: '24001',
    high: '23020',
    note: '智剑连心和大招提供暴击率。高配转向暴伤和追击穿防，有三种负面时收益更完整。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/yanqing/',
  },
  // 白露
  '1211': {
    low: '21000',
    mid: '23013',
    high: '23017',
    note: '生命治疗流。中配提高治疗与生命，高配补充回能并随队友开大追加治疗。',
    source: 'https://www.prydwen.gg/star-rail/characters/bailu',
  },
  // 开拓者·毁灭
  '8001': {
    low: '21012',
    mid: '24000',
    high: '23044',
    note: '以战技和强化终结技直伤为主。中配累积攻击，高配用穿防和基础速度提高循环输出。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/trailblazer-destruction/',
  },
  // 开拓者·存护
  '8003': {
    low: '21009',
    mid: '21053',
    high: '23005',
    note: '频繁施盾可保持中配的团队增益。高配补防御、效果命中和受击权重，兼顾嘲讽。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/trailblazer-preservation/',
  },
  // 银狼
  '1006': {
    low: '21015',
    mid: '22000',
    high: '23043',
    note: '强化后走高速植入与减防。新手任务适合回能，高配用 170 速档追加减防。',
    source: 'https://www.prydwen.gg/star-rail/characters/silver-wolf',
  },
  // 罗刹
  '1203': {
    low: '21014',
    mid: '21055',
    high: '23008',
    note: '治疗按攻击力结算。中配兼顾全队增伤，高配按不同受击者回能并在开大后全队加速。',
    source: 'https://www.prydwen.gg/star-rail/characters/luocha',
  },
  // 驭空
  '1207': {
    low: '21004',
    mid: '23003',
    high: '23019',
    note: '主要看鸣弦号令与主输出是否对轴。高配提供开波回能和全队增伤，返还战技点另看击破门槛。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/yukong/',
  },
  // 卡芙卡
  '1005': {
    low: '21008',
    mid: '22000',
    high: '23006',
    note: '强化后优先达到 75% 效果命中。减防持续时新手任务利于频繁引爆，高配以提速和游丝补伤害。',
    source: 'https://www.prydwen.gg/star-rail/characters/kafka',
  },
  // 卢卡
  '1111': {
    low: '21008',
    mid: '24003',
    high: '23035',
    note: '裂伤兼物理击破。中配补击破特攻，高配让队伍击破时给敌方叠击破易伤。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/luka/',
  },
  // 刃
  '1205': {
    low: '21012',
    mid: '22003',
    high: '23009',
    note: '强化后以生命为主。中配用主动耗血触发暴伤，高配保留专锥的生命、暴击与耗血增伤。',
    source: 'https://www.prydwen.gg/star-rail/characters/blade',
  },
  // 玲可
  '1110': {
    low: '21000',
    mid: '23013',
    high: '23017',
    note: '生命与治疗量适合持续续航。高配再加充能和额外治疗，有助于留大招处理全队负面。',
    source: 'https://www.prydwen.gg/star-rail/characters/lynx',
  },
  // 符玄
  '1208': {
    low: '21002',
    mid: '24002',
    high: '23011',
    note: '中配在无盾受击后提供自身生存保障。高配取生命和充能，换波额外恢复生命。',
    source: 'https://www.prydwen.gg/star-rail/characters/fu-xuan',
  },
  // 丹恒·饮月
  '1213': {
    low: '21019',
    mid: '24000',
    high: '23066',
    note: '高配取艾莲光锥的常驻回能和暴伤。强化普攻可启动加攻，两个状态重叠时享受双倍穿防。',
    source: 'https://www.prydwen.gg/star-rail/characters/imbibitor-lunae',
  },
  // 托帕&账账
  '1112': {
    low: '21010',
    mid: '23016',
    high: '23056',
    note: '账账追击频繁。中配用专锥给单体挂温驯，高配用不死途光锥给全敌易伤，需持续追击续期。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/topaz/',
  },
  // 桂乃芬
  '1210': {
    low: '21008',
    mid: '21061',
    high: '23029',
    note: '灼烧兼吞火。高配补命中，先给目标挂持续伤害才有机会升级易伤。',
    source: 'https://www.prydwen.gg/star-rail/characters/guinaifen',
  },
  // 镜流
  '1212': {
    low: '21012',
    mid: '22003',
    high: '23039',
    note: '强化后按生命输出。高配选万敌光锥，叠影一时实战生命需约 8334 且实际扣血超过 500 才有第二档。',
    source: 'https://www.prydwen.gg/star-rail/characters/jingliu',
  },
  // 寒鸦
  '1215': {
    low: '21018',
    mid: '23003',
    high: '23021',
    note: '低配优先全队拉条。高配依靠承负回点刷新双暴增益，要留意回点归属。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/hanya/',
  },
  // 藿藿
  '1217': {
    low: '21000',
    mid: '21055',
    high: '23017',
    note: '强化后兼顾续航与供能。中配为血量达标者增伤，高配专锥补充能与急救。',
    source: 'https://www.prydwen.gg/star-rail/characters/huohuo',
  },
  // 银枝
  '1302': {
    low: '21020',
    mid: '21034',
    high: '23037',
    note: '中配按能量上限增伤。高配开大后提高战技与终结技伤害，仅长终结技可触发回点。',
    source: 'https://www.prydwen.gg/star-rail/characters/argenti',
  },
  // 雪衣
  '1214': {
    low: '21042',
    mid: '24000',
    high: '23025',
    note: '击破特攻可转化为增伤。高配用流萤光锥补击破，需由雪衣本人打出击破伤害才能施加专属击破易伤。',
    source: 'https://hsr-navigator.github.io/star-rail-builds/en/xueyi/',
  },
  // 阮·梅
  '1303': {
    low: '21004',
    mid: '21056',
    high: '23019',
    note: '中配服务全队击破和超击破。高配偏重开波回能及回点，纯击破队仍可选追逐风的时候。',
    source: 'https://www.prydwen.gg/star-rail/characters/ruan-mei',
  },
  // 真理医生
  '1305': {
    low: '21003',
    mid: '23016',
    high: '23020',
    note: '中配用托帕光锥的温驯增加负面。高配按负面数量提高暴伤，大招后追击穿防。',
    source: 'https://www.prydwen.gg/star-rail/characters/dr-ratio',
  },
}
