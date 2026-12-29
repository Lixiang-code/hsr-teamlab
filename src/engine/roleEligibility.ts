// 职能准入按实装星魂、配装和队友判断。这里只判断是否有能力承担职责，
// 伤害占比、有效治疗、护盾与承伤等由榜单读取同一场次的统计再判断。
export type RoleEligibility = {
  support: boolean
  sustain: boolean
  supportBuild: boolean
  supportReason?: string
  sustainReason?: string
}

type Context = {
  role: string
  stars: number
  withAny: (ids: readonly string[]) => boolean
}
type Support = string | ((context: Context) => string | undefined)
type Rule = {
  support?: Support
  builds?: 'all' | readonly string[]
  sustain?: string
}

// 专职与兼任分开。配装名是 relicRole 的键，不能按标题含「辅助」等字样猜测。
// 例如真理医生的 assist 是接受辅助的输出装，不死途的 support 才是追击次数辅助。
const attacker: Rule = {}
const specialist = (support: Support): Rule => ({ support, builds: 'all' })
const hybrid = (support: Support, ...builds: string[]): Rule => ({ support, builds })
const protector = (sustain: string, support?: Support): Rule => ({ sustain, support })
const paired =
  (ids: readonly string[], reason: string) =>
  ({ withAny }: Context) =>
    withAny(ids) ? reason : undefined

// 要有其他受益者。自身能造成持续伤害、能追击或拥有忆灵不算满足。
const dot = ['1005', '1108', '1111', '1210', '1218', '1307', '1410']
const follow = ['1107', '1112', '1204', '1220', '1221', '1223', '1224', '1305', '1314', '1504', '1513']
const counter = ['1107', '1205', '1221']
const breakTeam = ['1003', '1111', '1206', '1214', '1225', '1310', '1315', '1317', '1321', '8005']
const multiHit = ['1112', '1220', '1308', '1309', '1314', '1504', '1513']
const life = ['1205', '1212', '1403', '1404', '1407', '1413', '1507']
const memory = ['1402', '1407', '1409', '1413', '1415', '1512', '8007']
const erudition = ['1003', '1013', '1103', '1204', '1302', '1314', '1401', '1405', '1508', '1510']
const elation = ['1501', '1502', '1503', '1505', '1506', '1511', '1513', '8009']

// 包含所有已开放形态，新增角色由目录一致性测试提醒复核。仅自疗、偶发救场、
// 敌方延后行动和本人的高仇恨不算主生存。各类增益必须能稳定服务于队友。
const rules: Record<string, Rule> = {
  // 1.x
  '1001': {
    ...protector('单体战技盾与净化', ({ role, withAny }) =>
      role === 'freeze' ? '冻结配装持续控场' : withAny(counter) ? '护盾引导反击角色受击' : undefined,
    ),
    builds: ['freeze'],
  },
  '1002': attacker, // 丹恒的单体减速用于自身终结技
  '1003': hybrid(paired(['1401'], '追击群攻叠加大黑塔的解读')),
  '1004': hybrid('群体失重、减速与推条', 'main'),
  '1005': hybrid(paired(dot, '高频引爆队友的持续伤害'), 'main', 'dot-energy', 'opening-dps'),
  '1006': hybrid('植入弱点、减抗与群体减防', 'main'),
  '1008': attacker,
  '1009': specialist('蓄能加攻与全队加速'),
  '1013': hybrid(paired(['1401', '1314'], '群体追击叠加解读或收债层数')),
  '1101': specialist('战技拉条与终结技群体增益'),
  '1102': attacker,
  '1103': hybrid(paired(['1401', '1314'], '高频群攻叠加解读或收债层数'), 'ult'),
  '1104': protector('终结技全队护盾'),
  '1105': protector('单体治疗、解控与群体回复'),
  '1106': specialist('高频终结技群体减防'),
  '1107': attacker,
  '1108': hybrid(paired(dot, '风化叠层与持续伤害易伤')),
  '1109': attacker,
  '1110': protector('持续治疗与群体净化', paired(counter, '求生反应提高反击角色受击机会')),
  '1111': hybrid(paired(dot, '裂伤联动与终结技易伤')),
  '1112': hybrid(paired(follow, '负债证明提高队友的追击伤害')),
  '1201': attacker,
  '1202': specialist('赐福、充能与增伤'),
  '1203': protector('自动治疗与结界群疗', ({ stars }) =>
    stars >= 6 ? '终结技全体减抗与结界加攻' : stars >= 1 ? '结界全队加攻' : undefined,
  ),
  '1204': attacker,
  '1205': attacker,
  '1206': attacker,
  '1207': specialist('鸣弦号令与双暴增益'),
  '1208': protector('穷观阵分摊、减伤与恢复', ({ stars }) =>
    stars >= 1 ? '穷观阵同时提高暴击率和暴击伤害' : undefined,
  ),
  '1209': attacker,
  '1210': hybrid('吞火易伤与灼烧联动'),
  '1211': protector('生息、群疗与复活', ({ stars }) => (stars >= 4 ? '战技治疗叠加增伤' : undefined)),
  '1212': attacker,
  '1213': attacker,
  '1214': attacker,
  '1215': specialist('承负回点与单体加速加攻'),
  '1217': protector('禳命持续治疗与净化', '终结技为队友回能并加攻'),
  '1302': hybrid(
    ({ role, withAny }) =>
      ['short', 'short-eagle', 'opening-dps'].includes(role) && withAny(['1401', '1403', '1314'])
        ? '短终结技高频群攻带动解读、追击或收债'
        : undefined,
    'short-eagle',
  ),
  '1303': specialist('击破效率、速度与全属性穿透'),
  '1305': attacker,
  '8001': attacker,
  '8003': protector('嘲讽、全队减伤与反复补盾'),

  // 2.x
  '1218': specialist('烬煨易伤与高频负面状态'),
  '1220': attacker,
  '1221': attacker,
  '1222': protector('浮元治疗、应急抬血与净化', ({ stars, withAny }) =>
    stars >= 6
      ? '浮元在场降低全属性抗性'
      : withAny(breakTeam)
        ? '醇醉提高击破伤害，浮元协同削韧'
        : undefined,
  ),
  '1223': hybrid(paired(follow, '猎物标记、追击易伤与追加攻击'), 'refresh', 'refresh-energy'),
  '1224': hybrid('拜师提速、强化普攻后强化师父并追加攻击'),
  '1225': specialist('狐祈减防、虚韧性与超击破'),
  '1301': protector('酩酊与强化普攻群体治疗', paired(breakTeam, '酩酊提高击破伤害，终结技连动削韧')),
  '1304': protector('全体护盾与盲注续盾', paired(multiHit, '盲注追加攻击供给队友触发次数')),
  '1306': specialist('供点、拉条与暴伤增益'),
  '1307': hybrid('战技群体减防和奥迹联动'),
  '1308': attacker,
  '1309': specialist('全队拉条、加攻与协奏附伤'),
  '1310': attacker,
  '1312': hybrid(
    ({ stars, role }) => (stars >= 2 && role === 'freeze' ? '冻结配装配合二魂多段减防' : undefined),
    'freeze',
  ),
  '1313': specialist('角色与召唤物拉条、充能与暴击增益'),
  '1314': hybrid('收债人提速与群攻追击联动'),
  '1315': attacker,
  '1317': attacker,
  '8005': specialist('伴舞超击破与击破特攻共享'),

  // 3.x
  '1014': attacker,
  '1015': attacker,
  '1401': attacker, // 双智识暴伤由主攻触发，battery 也是接受供能的爆发配置
  '1402': attacker,
  '1403': specialist('神启穿透与终结技联动追击'),
  '1404': attacker,
  '1405': hybrid(
    ({ stars, withAny }) =>
      withAny(erudition) || stars >= 6
        ? '植入弱点与双智识团队增伤'
        : stars >= 2
          ? '入场植弱与全属性减抗'
          : undefined,
    'support',
  ),
  '1406': hybrid('标记易伤、记录伤害与真伤结算', 'main', 'eagle'),
  '1407': attacker, // 收尾群疗补偿此前耗血，不作常规主生存
  '1408': attacker,
  '1409': protector('群疗、净化与小伊卡应急治疗', ({ stars, withAny }) =>
    stars >= 2 ? '受损后提速' : withAny(life) ? '提高生命上限并为耗血循环补充生命' : undefined,
  ),
  '1410': hybrid(({ stars, withAny }) =>
    stars >= 2 ? '潮汐结界向队友共享增伤' : withAny(dot) ? '持续伤害结界与多种异常联动' : undefined,
  ),
  '1412': specialist('军功、爵位与战技复制'),
  '1413': hybrid(
    ({ stars, withAny }) =>
      stars >= 6 ? '全队属性穿透与忆灵暴伤' : withAny(memory) ? '夜幕向队友的忆灵转赠暴伤' : undefined,
    'main',
    'swift',
  ),
  '1414': protector('同袍、全体护盾与龙灵补盾', '同袍加攻与龙灵协同'),
  '1415': specialist('赠诗、场地增伤与真伤'),
  '8007': specialist('迷迷声援、拉条与真实附伤'),

  // 4.x
  '1321': specialist('结界植弱、减防与未击破超击破'),
  '1501': hybrid(paired([...elation, '1213'], '笑点提供全队暴伤，直播耗点带动团队机制')),
  '1502': specialist('分享欢愉度并触发额外阿哈时刻'),
  '1503': protector('抵御分担、治疗与解控', '终结技推进队友行动或赋予额外回合'),
  '1504': hybrid('饲饵群体减防、暴伤增益与高频追击', 'support'),
  '1505': attacker,
  '1506': attacker,
  '1507': hybrid('煞火缠身提供减防与易伤', 'support'),
  '1508': hybrid(
    ({ role, withAny }) =>
      withAny(['1015']) || role === 'battery' || role === 'battery-eagle'
        ? '扩充战技点、供点与魔术易伤'
        : undefined,
    'battery',
    'battery-eagle',
  ),
  '1509': hybrid(paired(['1014', '1302', '1510'], '按能量上限为终结技队友提高攻击与暴伤')),
  '1510': hybrid('领航旗语与助战协议增益'),
  '1511': specialist('令使授予与命途升格'),
  '1512': specialist('晴空乐手提速、拉条与易伤'),
  '1513': hybrid(({ stars, withAny }) =>
    stars >= 4
      ? '战技提供全队穿防'
      : withAny(elation)
        ? '多欢愉队共享欢愉度'
        : withAny(multiHit)
          ? '单欢愉追击为队友补充触发次数'
          : undefined,
  ),
  '1514': attacker,
  '1515': specialist('普攻增益、团队附伤与舞台易伤'),
  '8009': specialist('指定队友再施放欢愉技并分享好活当赏'),
}

export const roleEligibilityIds = Object.keys(rules)

export function roleEligibility(
  id: string,
  eidolon = 0,
  role = 'main',
  team: readonly string[] = [],
  // 现有三种奇缘只改变持有者的伤害和循环，不额外授予辅助或生存职能。
  _ex = false,
): RoleEligibility {
  const rule = Object.hasOwn(rules, id) ? rules[id] : attacker
  const supportReason =
    typeof rule.support === 'function'
      ? rule.support({
          role,
          stars: eidolon,
          withAny: (ids) => team.some((key) => key !== id && ids.includes(key)),
        })
      : rule.support
  return {
    support: !!supportReason,
    sustain: !!rule.sustain,
    supportBuild: !!supportReason && (rule.builds === 'all' || !!rule.builds?.includes(role)),
    supportReason,
    sustainReason: rule.sustain,
  }
}
