import type { ConePlan } from './coneTypes'

// 按既定遗器对应的常用定位选锥。按获取方式划分中低档，同一张可兑换五星可以同时是高配首选。
export const conePlans23: Record<string, ConePlan> = {
  // 花火
  '1306': {
    low: '21018',
    mid: '23003',
    high: '23067',
    note: '高速拉条优先全队提前和暴伤。点数压力大时可换星期日专光，布洛妮娅专光需核对下一位行动者。',
    source: 'https://www.prydwen.gg/star-rail/characters/sparkle',
  },
  // 黑天鹅
  '1307': {
    low: '21008',
    mid: '23029',
    high: '23022',
    note: '按奥迹输出补命中和无视防御。若队内减防已满，可比较椒丘专光的全队易伤。',
    source: 'https://www.prydwen.gg/star-rail/characters/black-swan',
  },
  // 米沙
  '1312': {
    low: '21012',
    mid: '24000',
    high: '23044',
    note: '按终结技输出选白厄专光，取基础速度和无视防御。调整控场配速时要重看行动顺序。',
    source: 'https://www.prydwen.gg/star-rail/characters/misha',
  },
  // 加拉赫
  '1301': {
    low: '21021',
    mid: '23017',
    high: '23032',
    note: '频繁自拉能多次触发等价交换。中配兼顾回能与治疗，高配用灵砂专光辅助击破队。',
    source: 'https://www.prydwen.gg/star-rail/characters/gallagher',
  },
  // 砂金
  '1304': {
    low: '21002',
    mid: '21053',
    high: '23023',
    note: '优先防御和护盾。中配给持盾队友增伤，高配兼顾追击与易伤，留意战内防御门槛。',
    source: 'https://www.prydwen.gg/star-rail/characters/aventurine',
  },
  // 黄泉
  '1308': {
    low: '21044',
    mid: '21061',
    high: '23024',
    note: '按负面队开大。低配要有减防或减速，中配易伤另判命中，高配攻击可多一个施加负面的来源。',
    source: 'https://www.prydwen.gg/star-rail/characters/acheron',
  },
  // 知更鸟
  '1309': {
    low: '21046',
    mid: '23026',
    high: '23026',
    note: '低配常驻加攻，队友同命途才有额外暴伤。中配已能兑换本人专光，优先协奏回转。',
    source: 'https://www.prydwen.gg/star-rail/characters/robin',
  },
  // 波提欧
  '1315': {
    low: '21047',
    mid: '24001',
    high: '23027',
    note: '高配补击破、速度与击破无视防御。中配星海巡航只能增直伤，纯击破可保留低配「黑夜如影随行」。',
    source: 'https://www.prydwen.gg/star-rail/characters/boothill',
  },
  // 开拓者·同谐
  '8005': {
    low: '21004',
    mid: '23019',
    high: '23019',
    note: '辅助超击破队。低配兼顾回能，中高配选阮·梅专光补击破与战技点，同队波次回能不重复。',
    source: 'https://www.prydwen.gg/star-rail/characters/trailblazer-harmony',
  },
  // 流萤
  '1310': {
    low: '21042',
    mid: '24000',
    high: '23025',
    note: '低配直接补击破，中配依靠叠攻转击破，高配进一步提高对手受到的击破伤害。',
    source: 'https://www.prydwen.gg/star-rail/characters/firefly',
  },
  // 翡翠
  '1314': {
    low: '21020',
    mid: '21034',
    high: '23028',
    note: '按双智识追击队。对小怪可取击杀暴伤，中配按能量上限增伤，专光配诗人套要防暴击溢出。',
    source: 'https://www.prydwen.gg/star-rail/characters/jade',
  },
  // 椒丘
  '1218': {
    low: '21008',
    mid: '22000',
    high: '23029',
    note: '优先烬煨命中。中配需要队友提供减防才能额外回能，高配同时提高命中和易伤。',
    source: 'https://www.prydwen.gg/star-rail/characters/jiaoqiu',
  },
  // 云璃
  '1221': {
    low: '21019',
    mid: '23030',
    high: '23030',
    note: '依赖被攻击触发反击。中配已可兑换本人专光，提高受击概率并强化反击，低配击杀后注意暴击溢出。',
    source: 'https://www.prydwen.gg/star-rail/characters/yunli',
  },
  // 三月七·巡猎
  '1224': {
    low: '21010',
    mid: '24001',
    high: '23001',
    note: '强化普攻走高速双暴路线。论剑需集中攻击，希儿专光适合拜师提速后叠高档位。',
    source: 'https://www.prydwen.gg/star-rail/characters/march-7th-swordmaster',
  },
  // 飞霄
  '1220': {
    low: '21010',
    mid: '23016',
    high: '23031',
    note: '追击可叠论剑或给全队提供温驯。高配以本人终结技无视防御为主，留意暴击上限。',
    source: 'https://www.prydwen.gg/star-rail/characters/feixiao',
  },
  // 灵砂
  '1222': {
    low: '21021',
    mid: '23017',
    high: '23032',
    note: '击破队兼顾回能和治疗。惊魂夜配合队友开大补血，专光用击破特攻转化辅助收益。',
    source: 'https://www.prydwen.gg/star-rail/characters/lingsha',
  },
  // 貊泽
  '1223': {
    low: '21010',
    mid: '21062',
    high: '23016',
    note: '围绕猎物集中追击。高配用托帕专光叠温驯提高队伍收益，只看个人伤害可比较真理医生专光。',
    source: 'https://www.prydwen.gg/star-rail/characters/moze',
  },
  // 乱破
  '1317': {
    low: '21045',
    mid: '24004',
    high: '23033',
    note: '乱破需要击破、速度和开大回转。中配多敌更易触发，少目标时低配谐乐静默之后也有优势。',
    source: 'https://www.prydwen.gg/star-rail/characters/rappa',
  },
  // 忘归人
  '1225': {
    low: '21015',
    mid: '24003',
    high: '23035',
    note: '低配叠加减防，中配补击破特攻。高配强化击破易伤，队伍应能持续削韧。',
    source: 'https://www.prydwen.gg/star-rail/characters/tingyun-fugue',
  },
  // 星期日
  '1313': {
    low: '21025',
    mid: '23003',
    high: '23034',
    note: '低中配要让主输出紧接战技行动。专光兼顾回能、回点和单体增伤，先按目标配速。',
    source: 'https://www.prydwen.gg/star-rail/characters/sunday',
  },
  // 大黑塔
  '1401': {
    low: '21020',
    mid: '21034',
    high: '23037',
    note: '按双智识高能量上限配队。低配依靠击杀，中配稳定增伤，专光补战技点与强化战技伤害。',
    source: 'https://www.prydwen.gg/star-rail/characters/the-herta',
  },
  // 阿格莱雅
  '1402': {
    low: '21051',
    mid: '21052',
    high: '23036',
    note: '衣匠连携按普攻收益。中配要求忆灵在场，高配需要连续出手叠速度和暴伤。',
    source: 'https://www.prydwen.gg/star-rail/characters/aglaea',
  },
  // 开拓者·记忆
  '8007': {
    low: '22006',
    mid: '24005',
    high: '23052',
    note: '按迷迷拉条支援。低配为记忆开拓者专属剧情光锥，高配由迷迷攻击和指定队友触发昔涟专光两种效果。',
    source: 'https://www.prydwen.gg/star-rail/characters/trailblazer-remembrance',
  },
  // 缇宝
  '1403': {
    low: '21018',
    mid: '23026',
    high: '23038',
    note: '按低速追击支援。低配全队提前，中配靠队友攻击叠回能，高配用入场能量和追击刷新暴伤。',
    source: 'https://www.prydwen.gg/star-rail/characters/tribbie',
  },
  // 万敌
  '1404': {
    low: '21012',
    mid: '23009',
    high: '23039',
    note: '按生命倍率和主动耗血配装。中配刃专光能给生命和暴击，注意万敌自身生命转暴击。',
    source: 'https://www.prydwen.gg/star-rail/characters/mydei',
  },
  // 那刻夏
  '1405': {
    low: '21027',
    mid: '21034',
    high: '23041',
    note: '单智识主输出按高频战技选锥。中配按能量上限增伤，专光补回能并减防。',
    source: 'https://www.prydwen.gg/star-rail/characters/anaxa',
  },
  // 遐蝶
  '1407': {
    low: '21054',
    mid: '21057',
    high: '23040',
    note: '死龙按生命和暴伤输出。低配取生命，中配取本人和忆灵暴伤，避免低速诗人套额外暴击溢出。',
    source: 'https://www.prydwen.gg/star-rail/characters/castorice',
  },
  // 赛飞儿
  '1406': {
    low: '21015',
    mid: '21061',
    high: '23043',
    note: '按高速挂减益配装。中配给易伤，高配提速并持续减防，换装后可按速度和命中调整衣服。',
    source: 'https://www.prydwen.gg/star-rail/characters/cipher',
  },
  // 风堇
  '1409': {
    low: '21054',
    mid: '24005',
    high: '23042',
    note: '优先速度和治疗。高配还会触发队伍耗血与小伊卡易伤，同队相同易伤不叠加。',
    source: 'https://www.prydwen.gg/star-rail/characters/hyacine',
  },
  // Saber
  '1014': {
    low: '21012',
    mid: '24000',
    high: '23045',
    note: '按终结技爆发。低配只稳定计算常驻增伤，中配靠攻击叠层，专光利用高能量上限补回能。',
    source: 'https://www.prydwen.gg/star-rail/characters/saber',
  },
  // Archer
  '1015': {
    low: '21010',
    mid: '21062',
    high: '23056',
    note: '按有远坂凛的多次追击队选不死途专光。无凛且追击频率低时，本人专光「理想燃烧的地狱」更稳。',
    source: 'https://www.prydwen.gg/star-rail/characters/archer',
  },
  // 白厄
  '1408': {
    low: '21019',
    mid: '24000',
    high: '23044',
    note: '按变身输出。低配需击杀，中配逐步叠攻，专光提高基础速度和攻击，需重新确认拉条顺序。',
    source: 'https://www.prydwen.gg/star-rail/characters/phainon',
  },
  // 海瑟音
  '1410': {
    low: '21008',
    mid: '23029',
    high: '23047',
    note: '持续伤害队先满足命中。中配用椒丘专光叠易伤，高配补全队速度并提高持续伤害收益。',
    source: 'https://www.prydwen.gg/star-rail/characters/hysilens',
  },
  // 刻律德菈
  '1412': {
    low: '21018',
    mid: '22005',
    high: '23048',
    note: '军功优先攻击和点数。低配全队拉条，中配叠攻提高转赠量，专光回点并强化目标战技。',
    source: 'https://www.prydwen.gg/star-rail/characters/cerydra',
  },
  // 长夜月
  '1413': {
    low: '21054',
    mid: '21057',
    high: '23049',
    note: '按忆灵队副输出。低配补生命，中配兼顾忆灵暴伤，专光提供回能和全队忆灵无视防御。',
    source: 'https://www.prydwen.gg/star-rail/characters/march-7th-evernight',
  },
  // 丹恒·腾荒
  '1414': {
    low: '21002',
    mid: '21053',
    high: '23051',
    note: '护盾按攻击力计算。低配取全队抗性，中配取护盾量和持盾增伤，专光兼顾攻击、治疗与召唤物。',
    source: 'https://www.prydwen.gg/star-rail/characters/dan-heng-permansor-terrae',
  },
  // 昔涟
  '1415': {
    low: '21050',
    mid: '24005',
    high: '23052',
    note: '按赠诗辅助追求高速。低配的全队增伤需要忆灵技指定队友，中高配优先提高速度。',
    source: 'https://www.prydwen.gg/star-rail/characters/cyrene',
  },
  // 大丽花
  '1321': {
    low: '21015',
    mid: '21061',
    high: '23050',
    note: '低配减防不能重复施加。中配改用易伤并需核实命中，专光直接提高击破伤害、植入弱点时回点。',
    source: 'https://www.prydwen.gg/star-rail/characters/the-dahlia',
  },
}
