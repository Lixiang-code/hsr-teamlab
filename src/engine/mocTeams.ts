import { defaultConfig, defaultEncounter, template, type Member, type Config } from './model'

/** 面板用于比较行动轴。省略依赖特定遗器套装或专属光锥的触发。 */

const unit = (id: string, spd: number, rest: Partial<Member>): Member => ({
  ...template(id, spd),
  cone: '',
  eidolon: 0,
  hp: 4100,
  def: 1150,
  start: 50,
  ...rest,
})
const team = (team: Member[], techniques: string[]): Config => ({
  ...defaultConfig(),
  strategy: 'auto',
  samples: 32,
  team,
  encounter: { ...defaultEncounter(), techniques },
})
export function penaconyExample() {
  return {
    upper: team(
      [
        unit('1310', 151, { atk: 2600, crit: 5, cd: 50, break: 215, bonus: 0 }),
        unit('8005', 154, { atk: 1750, break: 205 }),
        unit('1303', 146, { atk: 1850, break: 183 }),
        unit('1301', 157, { atk: 1630, break: 140, heal: 34.56 }),
      ],
      ['8005', '1303', '1310'],
    ),
    lower: team(
      [
        unit('1220', 138, { atk: 3030, crit: 89, cd: 151 }),
        unit('1224', 145, { atk: 2680, crit: 77, cd: 141 }),
        unit('1309', 121, { atk: 4010, err: 124.44 }),
        unit('1304', 135, { atk: 1420, def: 4250, crit: 12, cd: 138 }),
      ],
      ['1304', '1309', '1224', '1220'],
    ),
  }
}

export function amphoreusExample() {
  return {
    upper: team(
      [
        unit('1401', 135, { atk: 3090, crit: 81, cd: 142 }),
        unit('1405', 145, { atk: 2890, crit: 80, cd: 128 }),
        unit('1403', 99, { hp: 7500, crit: 73, cd: 138, bonus: 38.88 }),
        unit('1414', 149, { atk: 3550, def: 1430 }),
      ],
      ['1401', '1403', '1414', '1405'],
    ),
    lower: team(
      [
        unit('1407', 95, { hp: 8100, crit: 78, cd: 159, bonus: 38.88, err: 100 }),
        unit('1413', 124, { hp: 7000, crit: 73, cd: 162, bonus: 38.88 }),
        unit('1415', 165, { hp: 6600, crit: 60, cd: 145 }),
        unit('1409', 201, { hp: 5750, crit: 5, cd: 130, heal: 34.56 }),
      ],
      ['1413', '1409', '1407'],
    ),
  }
}

// 三支示例互不重复。第三队也用于在较早的双队草稿上打开星启模式。
export function planarcadiaExample() {
  return {
    upper: team(
      [
        unit('1501', 138, { atk: 3200, crit: 80, cd: 165, elation: 35 }),
        unit('1502', 165, { atk: 2200, crit: 65, cd: 140, elation: 40, err: 119.44 }),
        unit('8009', 150, { atk: 3000, crit: 74, cd: 145, elation: 36 }),
        unit('1503', 154, { atk: 2400, crit: 60, cd: 120, hp: 6000, elation: 30, err: 119.44 }),
      ],
      ['1501', '1502', '8009', '1503'],
    ),
    lower: team(
      [
        unit('1514', 139, { atk: 3300, crit: 80, cd: 170, bonus: 38.88 }),
        unit('1515', 160, { atk: 3500, crit: 56, cd: 132, err: 119.44 }),
        unit('1512', 153, { hp: 7400, crit: 68, cd: 155, err: 119.44 }),
        unit('1414', 146, { atk: 3650, def: 1450, err: 119.44 }),
      ],
      ['1514', '1515', '1512', '1414'],
    ),
    third: team(
      [
        unit('1506', 135, { atk: 3150, crit: 86, cd: 172, elation: 38 }),
        unit('1505', 146, { atk: 3100, crit: 78, cd: 155, elation: 36 }),
        unit('1511', 149, { hp: 6100, crit: 64, cd: 135, elation: 36 }),
        unit('1409', 201, { hp: 6200, cd: 165, heal: 34.56 }),
      ],
      ['1506', '1505', '1511', '1409'],
    ),
  }
}
