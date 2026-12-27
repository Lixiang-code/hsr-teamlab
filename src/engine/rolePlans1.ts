import type { RolePlan } from './relicTypes'

// 采用当前强化形态、基础星魂和完整行迹。评分以一次副词条为单位。
export const rolePlans1: Record<string, RolePlan[]> = {
  // 三月七
  '1001': [
    {
      key: 'main',
      title: '单体护盾与净化',
      sets: ['128', '128', '310'],
      mains: ['defPct', 'spd', 'defPct', 'defPct'],
      weights: { defPct: 10, spd: 7, res: 5, ehr: 4, hpPct: 3, def: 2 },
      note: '战技按防御给单人四回合护盾、解一次负面并引导受击。高档命运从未公平的反击易伤为 100% 基础概率，命中可补至约 67%。',
      source: 'https://hsr.keqingmains.com/march-7th/',
    },
    {
      key: 'freeze',
      title: '群体冻结',
      sets: ['110', '110', '308'],
      mains: ['ehr', 'spd', 'defPct', 'err'],
      weights: { ehr: 10, spd: 8, defPct: 5, res: 4, hpPct: 3, def: 2 },
      note: '满行迹冻结为 65% 基础概率。一魂每冻住一名目标回 6 能量，反击也能回能。对有 40% 效果抵抗且无额外冻结抵抗的目标，约 156.4% 命中才必中。',
      cones: {
        low: '21002',
        mid: '21053',
        high: '23005',
        note: '制胜的瞬间提供常驻效果命中；优先把嘲讽护盾给需要承伤的队友。',
        source: 'https://hsr.keqingmains.com/march-7th/',
      },
      source: 'https://hsr.keqingmains.com/march-7th/',
    },
  ],
  // 丹恒
  '1002': [
    {
      key: 'main',
      title: '减速单体直伤',
      sets: ['122', '122', '309'],
      mains: ['crit', 'spd', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, spd: 8, atkPct: 7, ehr: 3, atk: 2 },
      note: '四段战技暴击后才有机会减速，终结技打减速目标从 400% 升至 520%。随机提速可帮高档于夜色中到 160 速，起手仍按常驻速度判定。',
      byGrade: {
        极高: {
          mains: ['cd', 'spd', 'bonus', 'atkPct'],
          weights: { crit: 8, cd: 10, spd: 8, atkPct: 7, ehr: 3, atk: 2 },
        },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/dan-heng',
    },
  ],
  // 姬子
  '1003': [
    {
      key: 'main',
      title: '击破触发追击直伤',
      sets: ['115', '115', '306'],
      mains: ['cd', 'atkPct', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, atkPct: 8, spd: 5, atk: 2 },
      note: '队友击破也充追击层数，终结技每击杀多回 5 能量。血量至少 80% 时自带 15% 暴击率；血线难保或中低档暴击不足时可用暴击衣。',
      source: 'https://www.prydwen.gg/star-rail/characters/himeko',
    },
    {
      key: 'superbreak',
      title: '多目标超击破',
      sets: ['119', '119', '316'],
      mains: ['hpPct', 'spd', 'defPct', 'break'],
      weights: { break: 10, spd: 9, hpPct: 4, defPct: 4, res: 3 },
      note: '用于有火弱和外置超击破的多目标队，优先让姬子靠战技、终结技及队友击破触发追击重复削韧。灯宫需命中有火弱的目标；铁骑看 150% 与 250% 战中击破档。',
      cones: {
        low: '21027',
        mid: '24004',
        high: '23060',
        note: '中档命中至少三个目标后提速；高档常驻无视防御可服务击破。补足超击破机制与火弱后再选用。',
        source: 'https://wiki.biligame.com/sr/当一颗星照亮夜空',
      },
      source: 'https://www.prydwen.gg/star-rail/characters/himeko',
    },
  ],
  // 瓦尔特
  '1004': [
    {
      key: 'main',
      title: '高速失重辅助',
      sets: ['110', '110', '317'],
      mains: ['ehr', 'spd', 'hpPct', 'err'],
      weights: { spd: 10, ehr: 5, hpPct: 4, defPct: 4, res: 3 },
      note: '强化终结技必定施加失重与 40% 减防。命中衣覆盖禁锢与四星光锥负面，生命球保站场。高档光锥 170 速加一层减防，120% 基础概率对 40% 抵抗约需 39% 命中。',
      byGrade: {
        高: {
          mains: ['hpPct', 'spd', 'defPct', 'err'],
          weights: { spd: 10, ehr: 5, hpPct: 4, defPct: 4, res: 3 },
        },
        极高: {
          mains: ['hpPct', 'spd', 'defPct', 'err'],
          weights: { spd: 10, ehr: 5, hpPct: 4, defPct: 4, res: 3 },
        },
      },
      source: 'https://hsr-build.com/characters/welt',
    },
    {
      key: 'damage',
      title: '命中转攻击直伤',
      sets: ['117', '117', '303'],
      mains: ['crit', 'spd', 'bonus', 'atkPct'],
      weights: { ehr: 10, crit: 9, cd: 9, spd: 8, atkPct: 6, atk: 2 },
      note: '战技五段弹射对单集中，减速还会触发附伤。命中从 40% 到 80% 按 1 比 2 转攻击，泛银河额外转攻击，达到 80% 后主要补双暴；需要队友供点及稳定负面。',
      byGrade: {
        中: { weights: { ehr: 7, crit: 10, cd: 9, spd: 8, atkPct: 6, atk: 2 } },
        高: { weights: { ehr: 8, crit: 10, cd: 9, spd: 8, atkPct: 6, atk: 2 } },
        极高: { weights: { ehr: 8, crit: 10, cd: 9, spd: 8, atkPct: 6, atk: 2 } },
        作弊: {
          mains: ['ehr', 'spd', 'bonus', 'atkPct'],
          weights: { crit: 10, cd: 10, spd: 8, atkPct: 7, atk: 2, hpPct: 1 },
        },
      },
      cones: {
        low: '21041',
        mid: '23004',
        high: '23024',
        note: '好戏开演的 80% 命中正好和转化上限合拍；以世界之名只在战技内补命中；行于流逝的岸给暴伤与直伤增益。',
        source: 'https://www.prydwen.gg/star-rail/characters/welt',
      },
      source: 'https://hsr-build.com/characters/welt',
    },
  ],
  // 阿兰
  '1008': [
    {
      key: 'main',
      title: '耗血免点直伤',
      sets: ['122', '122', '309'],
      mains: ['crit', 'spd', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, spd: 8, atkPct: 7, atk: 2 },
      note: '战技消耗 15% 生命上限且免战技点，由攻击力决定伤害。速度增加无消耗战技次数，护盾有利于保住低血增伤；高档光锥的基础速度另算。',
      source: 'https://www.prydwen.gg/star-rail/characters/arlan',
    },
  ],
  // 艾丝妲
  '1009': [
    {
      key: 'main',
      title: '团队加速与蓄能',
      sets: ['114', '121', '308'],
      mains: ['hpPct', 'spd', 'defPct', 'err'],
      weights: { spd: 10, hpPct: 5, defPct: 5, res: 4, break: 3 },
      note: '终结技给全队 50 速两回合，蓄能按不同命中目标与火弱叠层。两件套叠常驻速度、翁瓦克首动，充能绳增加加速覆盖；四魂至少两层蓄能再加 15% 回能。',
      source: 'https://www.prydwen.gg/star-rail/characters/asta',
    },
  ],
  // 黑塔
  '1013': [
    {
      key: 'main',
      title: '虚构多目标收割',
      sets: ['115', '115', '313'],
      mains: ['crit', 'atkPct', 'bonus', 'atkPct'],
      weights: { cd: 10, crit: 9, atkPct: 8, spd: 5, atk: 2 },
      note: '每名敌人被队友推过半血触发一次转圈，击杀还为茨冈尼亚加暴伤。二魂转圈最多补 15% 暴击率；多怪时注意光锥击杀暴伤与提速，少怪用萨尔索图更稳。',
      source: 'https://www.prydwen.gg/star-rail/characters/herta',
    },
  ],
  // 布洛妮娅
  '1101': [
    {
      key: 'main',
      title: '高速拉条',
      sets: ['121', '121', '310'],
      mains: ['cd', 'spd', 'hpPct', 'err'],
      weights: { spd: 10, cd: 5, res: 4, hpPct: 3, defPct: 3 },
      note: '战技立即拉人、解控；一次 6.48% 暴伤副词条只多分享约 1.04% 暴伤。把至少 160 速作为低速主输出的高速拉条参考，按普攻 30% 自拉和供点条件安排行动。',
      source: 'https://www.prydwen.gg/star-rail/characters/bronya',
    },
    {
      key: 'behind',
      title: '慢一速拉条',
      sets: ['121', '121', '310'],
      mains: ['cd', 'spd', 'hpPct', 'err'],
      weights: { cd: 10, res: 6, hpPct: 5, defPct: 5, spd: -5 },
      note: '用主输出行动后马上接布洛妮娅战技形成两动。速度鞋加司铎已有约 130 速，可手配至比主输出慢一点；二魂拉后提速会改第二轮顺序。',
      source: 'https://hsr.keqingmains.com/bronya/',
    },
  ],
  // 希儿
  '1102': [
    {
      key: 'main',
      title: '再现与自动战技',
      sets: ['108', '108', '309'],
      mains: ['crit', 'atkPct', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, atkPct: 8, spd: 4, atk: 2 },
      note: '强化战技自加 25% 速度并按自然回合刷新自动战技，后者免点且不回能。零魂加速后裸速 143.75，高档于夜色中取满档要到 160 实战速；队友能补时优先双暴。',
      byGrade: {
        极高: {
          mains: ['cd', 'atkPct', 'bonus', 'atkPct'],
          weights: { crit: 8, cd: 10, atkPct: 8, spd: 4, atk: 2 },
        },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/seele',
    },
  ],
  // 希露瓦
  '1103': [
    {
      key: 'main',
      title: '触电扩散直伤',
      sets: ['122', '122', '311'],
      mains: ['cd', 'spd', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, spd: 8, atkPct: 7, ehr: 4, atk: 2 },
      note: '战技先铺触电，之后每次本人攻击给所有触电敌人追加直伤，终结技延长触电。面板自带 18.7% 暴击行迹，高档光锥再加暴击；学者主要加强两种主动伤害。',
      byGrade: { 极高: { weights: { crit: 7, cd: 10, spd: 8, atkPct: 7, ehr: 4, atk: 2 } } },
      source: 'https://www.prydwen.gg/star-rail/characters/serval',
    },
    {
      key: 'ult',
      title: '高速终结技与队友叠层',
      sets: ['110', '110', '317'],
      mains: ['ehr', 'spd', 'hpPct', 'err'],
      weights: { spd: 10, ehr: 5, hpPct: 4, defPct: 4, res: 3 },
      note: '100 能量终结技与二魂每次天赋回 4 能量，适合虚构配需要高频群攻或终结技的队友。命中衣提高触电覆盖；手动换灵钥可取额外战技回能。',
      cones: {
        low: '21013',
        mid: '24004',
        high: '23000',
        note: '低档开场回能，中档命中三个目标提速；高档用多怪叠攻并提高击杀收割机会。',
        source: 'https://www.prydwen.gg/star-rail/characters/serval',
      },
      source: 'https://www.prydwen.gg/star-rail/characters/serval',
    },
  ],
  // 杰帕德
  '1104': [
    {
      key: 'main',
      title: '全队终结技护盾',
      sets: ['128', '128', '310'],
      mains: ['defPct', 'spd', 'defPct', 'err'],
      weights: { spd: 10, defPct: 7, res: 5, hpPct: 3, ehr: 3, def: 2 },
      note: '100 能量的大招供全队三回合护盾，盾按受保护者回合消耗。低基础速度、普攻产点以外需靠受击和充能补循环；制胜的瞬间提供嘲讽、防御和冻结命中。',
      source: 'https://www.prydwen.gg/star-rail/characters/gepard',
    },
  ],
  // 娜塔莎
  '1105': [
    {
      key: 'main',
      title: '高速治疗与单体解控',
      sets: ['125', '125', '302'],
      mains: ['heal', 'spd', 'hpPct', 'err'],
      weights: { spd: 10, hpPct: 6, res: 5, defPct: 4, hp: 2 },
      note: '90 能量终结技群疗，战技解控并提供持续治疗，每次治疗受益于治疗量与生命。速度多给产点与救急机会，充能缩短留大后的空窗。',
      source: 'https://www.prydwen.gg/star-rail/characters/natasha',
    },
  ],
  // 佩拉
  '1106': [
    {
      key: 'main',
      title: '高速群体减防',
      sets: ['110', '110', '317'],
      mains: ['ehr', 'spd', 'hpPct', 'err'],
      weights: { spd: 10, ehr: 5, res: 4, hpPct: 4, defPct: 4 },
      note: '110 能量终结技为 100% 基础概率群减防，负面目标攻击后回 10 能量。自身行迹含 20% 命中；低档补到约 67%，中档任务锥再给 40%，高档另看 170 速。',
      byGrade: {
        中: {
          mains: ['hpPct', 'spd', 'defPct', 'err'],
          weights: { spd: 10, ehr: 4, res: 4, hpPct: 4, defPct: 4 },
        },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/pela',
    },
  ],
  // 克拉拉
  '1107': [
    {
      key: 'main',
      title: '诗人压速反击',
      sets: ['124', '124', '315'],
      mains: ['cd', 'atkPct', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, atkPct: 8, hpPct: 3, res: 2, atk: 2, spd: -10 },
      note: '主要反击由敌方出手驱动，压速延长按自身回合衰减的嘲讽与减伤。诗人开战前低于 95 速给 32% 暴击，低于 110 速给 20%；云璃光锥帮忙承伤。',
      source: 'https://www.prydwen.gg/star-rail/characters/clara',
    },
  ],
  // 桑博
  '1108': [
    {
      key: 'main',
      title: '风化叠层与持续伤易伤',
      sets: ['116', '116', '322'],
      mains: ['ehr', 'spd', 'bonus', 'atkPct'],
      weights: { spd: 10, ehr: 8, atkPct: 7, break: 4, atk: 2 },
      note: '弹射每段可独立叠 65% 基础概率风化，终结技 100% 基础概率挂持续伤易伤。低中档锥已补大量命中，高档把先于引爆手和 170 速追加减防作为速度目标。',
      byGrade: {
        低: { mains: ['atkPct', 'spd', 'bonus', 'atkPct'] },
        中: { mains: ['atkPct', 'spd', 'bonus', 'atkPct'] },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/sampo',
    },
  ],
  // 虎克
  '1109': [
    {
      key: 'main',
      title: '灼烧联动直伤',
      sets: ['122', '122', '311'],
      mains: ['crit', 'spd', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, spd: 8, atkPct: 7, ehr: 4, atk: 2 },
      note: '先灼烧再打攻击倍率附伤、额外回 5 能量，终结技强化下次战技并推进 20% 行动。附伤和大招可暴击，普通续烧用少量命中；低档卡住格拉默时可换无 135 速门槛的位面。',
      source: 'https://www.prydwen.gg/star-rail/characters/hook',
    },
  ],
  // 青雀
  '1201': [
    {
      key: 'main',
      title: '蓄牌强化普攻',
      sets: ['134', '134', '324'],
      mains: ['crit', 'atkPct', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, atkPct: 8, spd: 3, atk: 2 },
      note: '每个友方正常回合摸一张，攻击鞋给队友留产点与摸牌窗口。异端强化主力普攻；直播间按同回合实际消耗至少 3 点触发，终结技直接凑齐无需花点。',
      source: 'https://www.prydwen.gg/star-rail/characters/qingque',
    },
  ],
  // 停云
  '1202': [
    {
      key: 'main',
      title: '高速赐福与供能',
      sets: ['121', '121', '308'],
      mains: ['atkPct', 'spd', 'atkPct', 'err'],
      weights: { spd: 10, atkPct: 5, hpPct: 5, defPct: 4, res: 4, atk: 2 },
      note: '赐福满额时停云当前攻击需要目标基础攻击的两倍。常见目标可由双攻击主属性覆盖；速度让自己先手、更多产点与触发回合初 5 回能，终结技直接供 50 能量。',
      source: 'https://www.prydwen.gg/star-rail/characters/tingyun',
    },
  ],
  // 景元
  '1204': [
    {
      key: 'main',
      title: '神君追击',
      sets: ['115', '115', '318'],
      mains: ['crit', 'spd', 'bonus', 'atkPct'],
      weights: { cd: 10, crit: 9, spd: 8, atkPct: 8, atk: 2 },
      note: '战技加神君 2 段、终结技加 3 段。神君独立行动，可用速度鞋多叠一轮；星期日等固定双拉队改按相对速度配装，队友代拉且与主输出无配速约束时可用攻击鞋。',
      source: 'https://www.prydwen.gg/star-rail/characters/jing-yuan',
    },
  ],
  // 素裳
  '1206': [
    {
      key: 'main',
      title: '剑势与终结技直伤',
      sets: ['105', '105', '309'],
      mains: ['crit', 'spd', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, atkPct: 8, spd: 7, break: 4, atk: 2 },
      note: '击破后剑势必出，终结技拉本人立即行动并加攻击与剑势机会。战技与剑势为攻击倍率，击破自加速和 15% 拉条降低单纯堆速的优先度。',
      cones: {
        low: '21010',
        mid: '24001',
        high: '23001',
        note: '直伤选暴击与战技增幅，于夜色中按出手时速度取档；击破自提速有助于到 160。',
        source: 'https://www.prydwen.gg/star-rail/characters/sushang',
      },
      source: 'https://www.prydwen.gg/star-rail/characters/sushang',
    },
    {
      key: 'break',
      title: '物理击破与超击破',
      sets: ['119', '119', '307'],
      mains: ['hpPct', 'spd', 'defPct', 'break'],
      weights: { break: 10, spd: 9, hpPct: 4, defPct: 4, res: 3 },
      note: '用于物弱或队友能植入物弱的超击破队。终结技拉本人再削韧，一魂战技打已击破目标可返还战技点；塔利亚 145 速和驶向第二次生命的 150% 击破阈值在战中核对。',
      cones: {
        low: '21047',
        mid: '24001',
        high: '23027',
        note: '黑夜如影随行直接补击破及提速；中档用于装备渠道过渡，高档的击破穿防与自加速均服务此路线。',
        source: 'https://www.prydwen.gg/star-rail/characters/sushang',
      },
      source: 'https://www.prydwen.gg/star-rail/characters/sushang',
    },
  ],
  // 彦卿
  '1209': [
    {
      key: 'main',
      title: '智剑直伤',
      sets: ['122', '122', '311'],
      mains: ['cd', 'spd', 'bonus', 'atkPct'],
      weights: { cd: 10, atkPct: 9, spd: 8, crit: 5, atk: 2 },
      note: '智剑连心给 20% 暴击，终结技另给 60%，两者常重叠。暴击主要改善非终结技轮次；受伤会失去智剑，优先队友护盾保覆盖。',
      source: 'https://www.prydwen.gg/star-rail/characters/yanqing',
    },
  ],
  // 白露
  '1211': [
    {
      key: 'main',
      title: '生息治疗与减伤',
      sets: ['125', '125', '302'],
      mains: ['heal', 'spd', 'hpPct', 'err'],
      weights: { spd: 10, hpPct: 7, res: 5, defPct: 4, hp: 2 },
      note: '终结技群疗并给生息，受击触发按白露生命结算的治疗且覆盖 10% 减伤。速度与充能负责续生息、产点，治疗衣配生命球提高每次治疗。',
      source: 'https://www.prydwen.gg/star-rail/characters/bailu',
    },
  ],
  // 开拓者·毁灭
  '8001': [
    {
      key: 'main',
      title: '物理战技与终结技',
      sets: ['122', '122', '306'],
      mains: ['crit', 'spd', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, spd: 8, atkPct: 7, break: 4, atk: 2 },
      note: '战技打三目标，大招可选 450% 单体或扩散，学者和萨尔索图覆盖高倍率动作。本人击破最高叠 40% 攻击，击破特攻另算击破伤害，优先级低于双暴。',
      source: 'https://www.prydwen.gg/star-rail/characters/trailblazer-destruction',
    },
  ],
  // 开拓者·存护
  '8003': [
    {
      key: 'main',
      title: '群体嘲讽与减伤',
      sets: ['128', '128', '310'],
      mains: ['ehr', 'spd', 'defPct', 'err'],
      weights: { spd: 10, ehr: 8, defPct: 6, res: 4, hpPct: 3, def: 2 },
      note: '战技嘲讽是 100% 基础概率并给队友减伤；对 40% 抵抗目标约需 67% 命中。普攻、战技、终结技都刷新薄盾，隐士可随高频施盾给队友暴伤；需要防大额群伤。',
      source: 'https://www.prydwen.gg/star-rail/characters/trailblazer-preservation',
    },
  ],
  // 银狼
  '1006': [
    {
      key: 'main',
      title: '高速植入与群体减防',
      sets: ['110', '110', '317'],
      mains: ['ehr', 'spd', 'hpPct', 'err'],
      weights: { spd: 10, ehr: 4, hpPct: 4, defPct: 4, res: 3 },
      note: '强化植入和群减防的基础概率为 120%，对 40% 抵抗目标约 39% 命中必中。全抗降低、缺陷为 100% 基础概率，可继续补到约 67%；高档追 170 速光锥档。',
      byGrade: { 中: { mains: ['hpPct', 'spd', 'defPct', 'err'] } },
      source: 'https://www.prydwen.gg/star-rail/characters/silver-wolf',
    },
    {
      key: 'damage',
      title: '群体终结技副输出',
      sets: ['117', '117', '306'],
      mains: ['crit', 'spd', 'bonus', 'err'],
      weights: { crit: 10, cd: 9, ehr: 7, spd: 7, atkPct: 6, atk: 2 },
      note: '强化终结技为 380% 攻击全体并先减防，入场回 20、回合开始回 5。50% 命中吃满攻击转化，约 67% 补全次要负面；减防覆盖稳定时中档任务锥帮连开终结技。',
      cones: {
        low: '21001',
        mid: '22000',
        high: '23024',
        note: '晚安与睡颜按敌方负面叠增伤；任务锥回能；行于流逝的岸偏终结技直伤和暴伤。',
        source: 'https://www.prydwen.gg/star-rail/characters/silver-wolf',
      },
      source: 'https://www.prydwen.gg/star-rail/characters/silver-wolf',
    },
  ],
  // 罗刹
  '1203': [
    {
      key: 'main',
      title: '高速解控与结界治疗',
      sets: ['125', '125', '310'],
      mains: ['heal', 'spd', 'atkPct', 'err'],
      weights: { spd: 10, atkPct: 6, hpPct: 5, defPct: 5, res: 4, atk: 2 },
      note: '攻击力决定战技和结界回血。速度缩短免费战技的两自身回合冷却、提高产点，充能让终结技补结界并驱散；结界中队友攻击频率直接决定治疗量。',
      source: 'https://www.prydwen.gg/star-rail/characters/luocha',
    },
  ],
  // 驭空
  '1207': [
    {
      key: 'main',
      title: '鸣弦贴近主输出',
      sets: ['114', '121', '310'],
      mains: ['hpPct', 'spd', 'defPct', 'err'],
      weights: { spd: 6, hpPct: 6, defPct: 6, res: 5, break: 3 },
      note: '战技后的两次友方回合会消耗鸣弦。目标是主输出进这两个位置，按含拉条和加速的实战顺序调速；六魂可用终结技临时补一层，低魂由充能与插大时机保双暴。',
      source: 'https://www.prydwen.gg/star-rail/characters/yukong',
    },
  ],
  // 卡芙卡
  '1005': [
    {
      key: 'main',
      title: '高速持续伤引爆',
      sets: ['110', '110', '317'],
      mains: ['ehr', 'spd', 'bonus', 'err'],
      weights: { spd: 10, ehr: 4, atkPct: 5, hpPct: 3, defPct: 3, atk: 2 },
      note: '强化战技扩散引爆，终结技全体引爆并补追击次数；引爆队友持续伤沿用该队友面板。75% 命中才给本人 100% 攻击。低中档光锥已有 40% 命中，可用攻击衣并从副属性补约 17%。',
      byGrade: {
        低: {
          mains: ['atkPct', 'spd', 'bonus', 'err'],
          weights: { spd: 10, ehr: 4, atkPct: 5, hpPct: 3, defPct: 3, atk: 2 },
        },
        中: {
          mains: ['atkPct', 'spd', 'bonus', 'err'],
          weights: { spd: 10, ehr: 4, atkPct: 5, hpPct: 3, defPct: 3, atk: 2 },
        },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/kafka',
    },
    {
      key: 'dot',
      title: '个人触电伤害',
      sets: ['116', '116', '322'],
      mains: ['ehr', 'spd', 'bonus', 'atkPct'],
      weights: { spd: 10, ehr: 4, atkPct: 7, break: 3, atk: 2 },
      note: '偏个人触电，适合队伍有 2 至 3 种持续伤、减防或稳定外充的情况。系囚看持续伤数量，海隅看实战 2400/3600 攻击；75% 命中使自身也吃到新行迹。',
      byGrade: {
        低: { mains: ['atkPct', 'spd', 'bonus', 'atkPct'] },
        中: {
          mains: ['atkPct', 'spd', 'bonus', 'atkPct'],
          weights: { spd: 10, atkPct: 9, ehr: 3, break: 3, atk: 2 },
        },
      },
      cones: {
        low: '21008',
        mid: '23029',
        high: '23006',
        note: '猎物的视线和那无数个春天补命中，后者给自身持续伤易伤；只需等待补游丝和提速。',
        source: 'https://www.prydwen.gg/star-rail/characters/kafka',
      },
      source: 'https://www.prydwen.gg/star-rail/characters/kafka',
    },
  ],
  // 卢卡
  '1111': [
    {
      key: 'main',
      title: '物理击破引爆',
      sets: ['119', '119', '307'],
      mains: ['ehr', 'spd', 'hpPct', 'break'],
      weights: { break: 10, spd: 9, ehr: 6, hpPct: 4, defPct: 4, res: 3 },
      note: '本人打出物理击破的裂伤后，用斗志强化普攻反复引爆。铁骑 150% 击破穿防、塔利亚 145 实战速，终结技为 100% 基础概率易伤。',
      source: 'https://www.prydwen.gg/star-rail/characters/luka',
    },
    {
      key: 'dot',
      title: '战技裂伤与易伤',
      sets: ['116', '116', '322'],
      mains: ['ehr', 'spd', 'bonus', 'atkPct'],
      weights: { spd: 10, atkPct: 8, ehr: 7, break: 4, atk: 2 },
      note: '战技裂伤看敌人生命和本人 338% 攻击上限，强化普攻引爆已有裂伤。敌方物理弱点可让二魂战技多拿斗志，非物弱也能稳定打战技裂伤。',
      byGrade: {
        低: { mains: ['atkPct', 'spd', 'bonus', 'atkPct'] },
        中: {
          mains: ['atkPct', 'spd', 'bonus', 'atkPct'],
          weights: { spd: 10, atkPct: 8, ehr: 3, break: 4, atk: 2 },
        },
      },
      cones: {
        low: '21008',
        mid: '23029',
        high: '23047',
        note: '用命中和持续伤特效替代击破锥；海洋为何而歌与同名控潮互斥，搭配队友先查重复。',
        source: 'https://www.prydwen.gg/star-rail/characters/luka',
      },
      source: 'https://www.prydwen.gg/star-rail/characters/luka',
    },
  ],
  // 刃
  '1205': [
    {
      key: 'main',
      title: '生命耗血直伤',
      sets: ['113', '113', '319'],
      mains: ['cd', 'spd', 'bonus', 'hpPct'],
      weights: { crit: 10, hpPct: 9, cd: 8, spd: 8, hp: 3 },
      note: '强化普攻、终结技和追击按生命上限计算。战技引导受击，追加攻击另回 15 能量。自带行迹 12% 暴击、莳者满层 16%，高档锥再给 18% 或 30%。',
      byGrade: { 极高: { weights: { crit: 8, hpPct: 9, cd: 10, spd: 8, hp: 3 } } },
      source: 'https://www.prydwen.gg/star-rail/characters/blade',
    },
    {
      key: 'advance',
      title: '队友拉条生命输出',
      sets: ['113', '113', '319'],
      mains: ['cd', 'hpPct', 'bonus', 'hpPct'],
      weights: { crit: 10, hpPct: 9, cd: 8, spd: 2, hp: 3 },
      note: '让高速队友稳定全拉条，生命鞋同时增伤和增加承伤储备。靠受击、主动耗血与治疗累积追击和终结技，实战仍需保障治疗，避免速度快于拉条者。',
      byGrade: {
        高: { weights: { crit: 9, hpPct: 9, cd: 10, spd: 2, hp: 3 } },
        极高: { weights: { crit: 7, hpPct: 9, cd: 10, spd: 2, hp: 3 } },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/blade',
    },
  ],
  // 玲可
  '1110': [
    {
      key: 'main',
      title: '群体净化与生存反应',
      sets: ['125', '125', '302'],
      mains: ['heal', 'spd', 'hpPct', 'err'],
      weights: { spd: 10, hpPct: 7, res: 5, defPct: 4, hp: 2 },
      note: '战技按玲可生命提高队友生命上限并给毁灭或存护引导受击，该队友受击为玲可回 2 能量。终结技解全队负面，救急间隔主要看速度、充能与受击。',
      source: 'https://www.prydwen.gg/star-rail/characters/lynx',
    },
  ],
  // 符玄
  '1208': [
    {
      key: 'main',
      title: '穷观阵承伤',
      sets: ['113', '106', '310'],
      mains: ['hpPct', 'spd', 'defPct', 'err'],
      weights: { hpPct: 10, defPct: 9, spd: 7, res: 5, hp: 3, def: 2 },
      note: '替队友分担攻击会集中承伤，生命衣与防御球兼顾受多段群攻。充能绳让续阵额外 20 能量配合普攻补天赋回血次数；群疗为附带效果，优先自身承伤。',
      source: 'https://www.prydwen.gg/star-rail/characters/fu-xuan',
    },
  ],
  // 丹恒·饮月
  '1213': [
    {
      key: 'main',
      title: '充能逆鳞强化普攻',
      sets: ['134', '134', '324'],
      mains: ['crit', 'atkPct', 'bonus', 'err'],
      weights: { crit: 10, cd: 9, atkPct: 8, spd: 3, atk: 2 },
      note: '140 能量，三次满蓄普攻加上一次终结技回能合计 125，充能绳后约 149。更早拿大招的两枚逆鳞维持三阶普攻；高档光锥、固定外充和手法可进一步缩短，二魂另计。',
      source: 'https://hsr.keqingmains.com/imbibitor-lunae/',
    },
    {
      key: 'supply',
      title: '外部供能攻击绳',
      sets: ['134', '134', '324'],
      mains: ['crit', 'atkPct', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, atkPct: 8, spd: 3, atk: 2 },
      note: '用停云、藿藿或回能光锥补循环。充能绳不能在目标轮次额外换来终结技或三阶普攻时，可将预算转给攻击绳对比。',
      source: 'https://hsr-build.com/best-teams/dan-heng-imbibitor-lunae',
    },
  ],
  // 托帕&账账
  '1112': [
    {
      key: 'main',
      title: '追击易伤与账账输出',
      sets: ['115', '115', '315'],
      mains: ['crit', 'spd', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, atkPct: 8, spd: 7, atk: 2 },
      note: '账账基础 80 速独立行动，目标被追加攻击时拉 50%；托帕普攻也算追加。速度鞋帮本人先行打标记、产点与拉账账，追击队频率足时优先双暴和攻击。',
      byGrade: {
        极高: {
          mains: ['cd', 'spd', 'bonus', 'atkPct'],
          weights: { crit: 8, cd: 10, atkPct: 8, spd: 7, atk: 2 },
        },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/topaz',
    },
  ],
  // 桂乃芬
  '1210': [
    {
      key: 'main',
      title: '吞火易伤与灼烧',
      sets: ['116', '116', '322'],
      mains: ['ehr', 'spd', 'bonus', 'atkPct'],
      weights: { spd: 10, atkPct: 7, ehr: 6, break: 4, hpPct: 3, defPct: 3, atk: 2 },
      note: '灼烧造成伤害才叠吞火，终结技能立刻引爆。战技灼烧与吞火均为 100% 基础概率，满命中约 67%；一魂战技降低目标抵抗，高档锥已给 60% 命中，升级易伤仍可吃额外命中。',
      byGrade: {
        低: { mains: ['atkPct', 'spd', 'bonus', 'atkPct'] },
        高: { mains: ['atkPct', 'spd', 'bonus', 'atkPct'] },
        极高: {
          mains: ['atkPct', 'spd', 'bonus', 'atkPct'],
          weights: { spd: 10, atkPct: 7, break: 4, hpPct: 3, defPct: 3, atk: 2 },
        },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/guinaifen',
    },
  ],
  // 镜流
  '1212': [
    {
      key: 'main',
      title: '转魄生命爆发',
      sets: ['122', '122', '319'],
      mains: ['hpPct', 'spd', 'bonus', 'hpPct'],
      weights: { hpPct: 10, crit: 9, spd: 8, cd: 7, hp: 3 },
      note: '转魄自拉并加 50% 暴击，损血叠月色暴伤，普战技和强化战技另回 15/8 能量。高档叠一万敌锥用生命球争取战中超过 8333⅓ 生命且有足够可扣生命；叠五门槛降至超过 6250。',
      byGrade: {
        中: { weights: { hpPct: 10, crit: 8, spd: 8, cd: 8, hp: 3 } },
        高: {
          mains: ['hpPct', 'spd', 'hpPct', 'hpPct'],
          weights: { hpPct: 10, crit: 8, spd: 8, cd: 8, hp: 3 },
        },
        极高: { weights: { hpPct: 10, crit: 8, spd: 8, cd: 8, hp: 3 } },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/jingliu',
    },
  ],
  // 寒鸦
  '1215': [
    {
      key: 'main',
      title: '高速供点与单体提速',
      sets: ['114', '114', '317'],
      mains: ['hpPct', 'spd', 'defPct', 'err'],
      weights: { spd: 10, hpPct: 5, defPct: 5, res: 4, break: 3 },
      note: '承负每两次合格攻击还一点，回点为寒鸦补 2 能量。终结技给队友寒鸦当前速度的 20%，二魂战技提速可先叠再开大；充能位面与绳提高覆盖。',
      source: 'https://www.prydwen.gg/star-rail/characters/hanya',
    },
  ],
  // 藿藿
  '1217': [
    {
      key: 'main',
      title: '高频全队供能与净化',
      sets: ['125', '125', '317'],
      mains: ['heal', 'spd', 'hpPct', 'err'],
      weights: { spd: 10, hpPct: 6, res: 5, defPct: 4, hp: 2 },
      note: '强化开战回 30 能量，战技与终结技皆刷新三回合禳命。终结技给其他人各 20% 能量上限，并对上限至少 160 的队友再加 24% 攻击；一魂才额外给全队速度。',
      source: 'https://www.prydwen.gg/star-rail/characters/huohuo',
    },
  ],
  // 银枝
  '1302': [
    {
      key: 'main',
      title: '高速长终结技',
      sets: ['122', '122', '306'],
      mains: ['cd', 'spd', 'bonus', 'atkPct'],
      weights: { crit: 10, cd: 9, spd: 9, atkPct: 7, atk: 2 },
      note: '大招 180 能量，战技每命中一名敌人再回 3 能量；天赋叠满有 25% 暴击。速度鞋利于多打一轮战技攒长大，精确击杀或高频外充队可以换攻击鞋。',
      byGrade: {
        高: { weights: { crit: 9, cd: 10, spd: 9, atkPct: 7, atk: 2 } },
        极高: { weights: { crit: 8, cd: 10, spd: 9, atkPct: 7, atk: 2 } },
      },
      source: 'https://www.prydwen.gg/star-rail/characters/argenti',
    },
    {
      key: 'short',
      title: '虚构短终结技',
      sets: ['111', '111', '313'],
      mains: ['cd', 'spd', 'bonus', 'err'],
      weights: { crit: 10, spd: 9, cd: 8, atkPct: 7, break: 4, atk: 2 },
      note: '有持续补怪和物弱时频繁开 90 能量短大，怪盗由本人实际击破回 3 能量；天赋在命中敌人时回能，行迹在敌人进场时回能，茨冈尼亚靠击杀叠暴伤。',
      cones: {
        low: '21020',
        mid: '23000',
        high: '23000',
        note: '银河铁道之夜对多怪与持续击破供加攻、增伤，短大不会触发 140 能量起算的光锥返战技点。',
        source: 'https://www.prydwen.gg/star-rail/characters/argenti',
      },
      source: 'https://www.prydwen.gg/star-rail/characters/argenti',
    },
  ],
  // 雪衣
  '1214': [
    {
      key: 'main',
      title: '击破转增伤与业报追击',
      sets: ['108', '108', '307'],
      mains: ['crit', 'spd', 'atkPct', 'break'],
      weights: { break: 10, crit: 9, cd: 9, spd: 8, atkPct: 7, atk: 2 },
      note: '击破特攻 1 比 1 转增伤，上限 240%，终结技无视弱点削韧。攻击球补倍率底数，双暴同时增益战技、终结技和追击；装备给大量击破时可减少击破副词条。',
      byGrade: { 极高: { weights: { crit: 10, cd: 9, spd: 8, break: 7, atkPct: 7, atk: 2 } } },
      source: 'https://www.prydwen.gg/star-rail/characters/xueyi',
    },
    {
      key: 'superbreak',
      title: '超击破与高频削韧',
      sets: ['119', '119', '307'],
      mains: ['hpPct', 'spd', 'defPct', 'break'],
      weights: { break: 10, spd: 9, hpPct: 4, defPct: 4, res: 3 },
      note: '在外置超击破队里以削韧、击破和速度为主，命中量子弱点的战技与二魂追击才能稳定累计事件。铁骑 250% 超击破档与塔利亚 145 速按战中核对。',
      source: 'https://www.prydwen.gg/star-rail/characters/xueyi',
    },
  ],
  // 阮·梅
  '1303': [
    {
      key: 'main',
      title: '击破效率与抗性穿透',
      sets: ['118', '118', '308'],
      mains: ['hpPct', 'spd', 'defPct', 'err'],
      weights: { spd: 10, break: 8, hpPct: 5, defPct: 5, res: 4 },
      note: '击破到实战 180% 吃满战技增伤，自身行迹 37.3% 且全队行迹提供 20%。继续堆仍提高本人击破伤害和延后行动。终结技场按本人回合扣，翁瓦克首动、双充能提高覆盖。',
      byGrade: { 极高: { weights: { spd: 10, break: 5, hpPct: 5, defPct: 5, res: 4 } } },
      source: 'https://www.prydwen.gg/star-rail/characters/ruan-mei',
    },
  ],
  // 真理医生
  '1305': [
    {
      key: 'main',
      title: '负面联动追击',
      sets: ['117', '117', '315'],
      mains: ['crit', 'spd', 'bonus', 'atkPct'],
      weights: { cd: 10, crit: 9, spd: 8, atkPct: 7, atk: 2 },
      note: '三种负面让战技后追击必出，终结技靠队友攻击再触发两次。归纳可常驻叠出 15% 暴击和 30% 暴伤；与先驱、光锥的战时暴击一起核对，优先由队友补负面。',
      source: 'https://www.prydwen.gg/star-rail/characters/dr-ratio',
    },
  ],
}
