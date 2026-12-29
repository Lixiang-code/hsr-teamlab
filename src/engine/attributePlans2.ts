import { opener, type AttributeBook } from './attributePlans'

const feixiao = 'https://www.gamersky.com/handbook/202409/1815072.shtml'
const rappa = 'https://www.taptap.cn/moment/598215470184661206'

export const attributePlans2: AttributeBook = {
  '1306': [
    {
      key: 'eagle',
      title: '供点拉条 · 翔鹰',
      cavern: '110',
      priority: { spd: 10, cd: 4 },
      basis: '攻略',
      source: 'https://www.gamersky.com/handbook/202403/1714106.shtml',
      note: '为低速饮月或 Archer 供点，保留露莎卡。与司铎比较开大后的下一次拉条是否赶上窗口、战技点是否够连发，同时检查失去的暴伤增益。',
    },
    {
      key: 'eagle-first',
      title: '翔鹰 · 翁瓦克',
      from: 'eagle',
      planar: '308',
      basis: '攻略',
      source: 'https://news.17173.com/z/xqtd/content/08272024/134247951.shtml',
      note: '需要花火第一次战技抢在主输出前时，用翁瓦克代替露莎卡。若输出也带翁瓦克，重新检查两人的实际首动差，以及花火拉条是否浪费。',
    },
  ],
  '1307': [
    {
      key: 'dot-atk',
      title: '奥迹 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 3 },
      basis: '攻略',
      source: 'https://www.prydwen.gg/star-rail/characters/black-swan',
      note: '高速卡芙卡负责引爆，黑天鹅保留各档效果命中取舍。比较奥迹结算伤害、首次减防是否赶在引爆前，以及换波后叠层速度。',
    },
  ],
  '1304': [
    {
      key: 'shield',
      title: '追击续盾 · 防御鞋',
      feet: 'defPct',
      priority: { spd: 3, defPct: 10 },
      basis: '攻略',
      source: 'https://www.prydwen.gg/star-rail/characters/aventurine',
      note: '敌方单次伤害较高、双追击队友能够帮助续盾时使用。对照速度鞋，检查 4000 防御、首次破盾、队友追击叠盲注的次数上限重置与普攻产点。',
    },
  ],
  '1308': [
    {
      key: 'active',
      title: '死水 · 速度鞋',
      feet: 'spd',
      priority: { spd: 7 },
      basis: '攻略',
      source: 'https://wiki.biligame.com/sr/黄泉/攻略',
      note: '两魂黄泉搭配椒丘和慢一速星期日时，比较本人回合和战技带来的残梦能否提前开大。保留攻击绳，充能效率不增加残梦。奇缘开启时另看队友攻击前是否已有印记。',
    },
    {
      key: 'eagle-active',
      title: '翔鹰 · 速度鞋',
      from: 'active',
      cavern: '110',
      basis: '机制对照',
      source: 'https://www.prydwen.gg/star-rail/characters/acheron',
      note: '与死水速度鞋比较整队频繁挂负面的短局。保留同一套双暴取向，核对终结技后提前的实际行动值、下一次战技和大招时点，留意失去死水暴击。',
    },
    opener(
      '从死水速度鞋出发。先让椒丘铺负面、瓦尔特挂失重，再用黄泉首动积残梦。换下出云后要复查暴击率，翁瓦克的充能效率对残梦无效。',
      {
        title: '死水 · 翁瓦克',
        from: 'active',
      },
    ),
  ],
  '1309': [
    {
      key: 'active',
      title: '协奏回转 · 速度鞋',
      feet: 'spd',
      basis: '攻略',
      source: 'https://www.gamersky.com/handbook/202405/1741773.shtml',
      note: '队友攻击次数少、协奏结束后差一次行动回能时，与攻击鞋对照。两套都带翁瓦克。速度只影响知更鸟自己的自然行动，协奏倒计时仍是 90 速。',
    },
  ],
  '1315': [
    opener(
      '先由忘归人与大丽花布置击破增益，波提欧决斗击破后让布洛妮娅拉起。对照塔利亚，比较首轮口袋戏法层数、破韧时点和战技点。',
      {
        title: '先决斗 · 翁瓦克',
      },
    ),
    {
      key: 'eagle',
      title: '连续决斗 · 翔鹰',
      cavern: '110',
      basis: '机制对照',
      source: 'https://www.prydwen.gg/star-rail/characters/boothill',
      note: '在能连续击破或击杀转火的场合，对照铁骑与翔鹰。保留击破绳和塔利亚，检查终结技后的提前是否让下一次强化普攻赶在敌人恢复前。',
    },
  ],
  '1310': [
    opener(
      '大丽花、忘归人、阮·梅同队。比较战技启动完全燃烧的时间，检查第一次强化战技前狐祈和结界是否就绪。换下劫火后复查战内速度与击破特攻档位。',
      {
        title: '抢开完全燃烧 · 翁瓦克',
      },
    ),
  ],
  '1314': [
    {
      key: 'collector-energy',
      title: '追击 · 充能绳',
      rope: 'err',
      basis: '攻略',
      source: 'https://www.gamersky.com/handbook/202407/1785374.shtml',
      note: '大黑塔或黑塔作为高频群攻收债人时，保持攻击鞋、大公与出云，比较强化追击覆盖和每次追击伤害。群怪减少时重新看终结技回转。',
    },
  ],
  '1221': [
    {
      key: 'parry-energy',
      title: '格挡 · 充能绳',
      rope: 'err',
      basis: '攻略',
      source: 'https://www.prydwen.gg/star-rail/characters/yunli',
      note: '少受击或没有外部回能时，保持攻击鞋和反击配装。看关键敌方行动前能否赶上格挡、强化反击实际触发次数和前 300 行动值内的伤害。能量经常溢出时比较攻击绳。',
    },
  ],
  '1224': [
    {
      key: 'master-atk',
      title: '拜师追击 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 3, atkPct: 9 },
      basis: '攻略',
      source: 'https://www.prydwen.gg/star-rail/characters/march-7th-swordmaster',
      note: '搭配飞霄或高频师父，借开场行动提前争取先拜师。确认首轮没有错过师父攻击，再比较七点充能触发的强化普攻次数和伤害。',
    },
  ],
  '1220': [
    {
      key: 'assisted',
      title: '追击联动 · 攻击鞋',
      feet: 'atkPct',
      priority: { spd: 3, atkPct: 9 },
      basis: '攻略',
      source: 'https://www.prydwen.gg/star-rail/characters/feixiao',
      note: '巡猎三月、知更鸟和高频追击队友提供加速、拉条与飞黄。对照速度鞋，重点看飞霄回合开始时的追击次数刷新和协奏窗口内的大招伤害。',
    },
    {
      key: 'eagle',
      title: '追击联动 · 翔鹰',
      cavern: '110',
      priority: { spd: 9, atkPct: 6 },
      basis: '攻略',
      source: feixiao,
      note: '保留速度鞋和都蓝，换风套争取多次终结技后的行动提前。逐次确认是否接近自然出手，记录额外战技、追击与飞黄消耗，别把四次提前直接当作多一动。',
    },
    opener(
      '不死途与赛飞儿协助叠飞黄，测试飞霄在协奏群拉前先打战技的价值。相对勇烈都蓝只换内圈。充能效率不影响飞黄，提前后别抢在饲饵前。',
      {
        title: '协奏前出手 · 翁瓦克',
      },
    ),
  ],
  '1222': [
    {
      key: 'break-rope',
      title: '超击破 · 击破绳',
      from: 'break',
      rope: 'break',
      basis: '攻略',
      source: 'https://www.prydwen.gg/star-rail/characters/lingsha',
      note: '与铁骑充能绳保持同一光锥和治疗衣。火弱群怪、外部供能充足时比较浮元的超击破伤害，以及少一次终结技催动带来的治疗与击破易伤缺口。',
    },
    {
      key: 'eagle',
      title: '催动浮元 · 翔鹰',
      from: 'break',
      cavern: '110',
      priority: { spd: 10, break: 7 },
      basis: '攻略',
      source: 'https://news.17173.com/content/10032024/122103460.shtml',
      note: '铁骑换翔鹰，保留劫火和充能绳。看灵砂开大后是否早一回合给浮元补次数，额外战技会不会挤占流萤或乱破的战技点。',
    },
  ],
  '1223': [
    {
      key: 'refresh-energy',
      title: '翔鹰转火 · 充能绳',
      from: 'refresh',
      rope: 'err',
      basis: '攻略',
      source: 'https://news.17173.com/content/07312025/103303280.shtml',
      note: '飞霄队需要频繁换猎物时，对照翔鹰攻击绳。分别检查离场期间开大、离场结束和换波后的实际行动位置，以及重新标记前队友空打次数。',
    },
  ],
  '1317': [
    {
      key: 'eagle',
      title: '群怪连破 · 翔鹰',
      cavern: '110',
      priority: { spd: 10, break: 9, atkPct: 6 },
      basis: '攻略',
      source: rappa,
      note: '虚构后备多、回能充足时对照铁骑。保留击破绳与塔利亚。开大自带额外行动，要看风套是否真的缩短下一次自然行动的等待，核对 3200 攻击与 145 速。',
    },
    opener(
      '在忘归人、大丽花、阮·梅的队伍中，确认乱破首动前增益是否到位。记录首个强化普攻和第一个精英击破时的行动值，再对照塔利亚的击破特攻损失。',
      {
        title: '抢先入阵 · 翁瓦克',
      },
    ),
  ],
}
