#!/usr/bin/env python3
"""核对用于数值分析界面的图标。取图和检查均不改变原图。"""

from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import json
from collections import Counter
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
DESTINATION = ROOT / 'public/icons'
REFERENCE = ROOT / 'scripts/icons.sha256'
STAR = 'Mar-7th/StarRailRes', '03907e798b46f9eb109a1f882055cdf49ce3d374'
FRIBBELS = 'fribbels/hsr-optimizer', 'd777202f0eaf414736e0886db18d78117f374c77'
BWIKI = {
    '1514': 'https://patchwiki.biligame.com/images/sr/2/2f/6fd6pv7al0wlmghwdu8t11975qonmdp.png',
    '1515': 'https://patchwiki.biligame.com/images/sr/d/d4/hyu672nrihtb0b1i07kiaxe4tlhm4pz.png',
}
FIELDS = {
    'hp': 'MaxHP', 'atk': 'Attack', 'def': 'Defence', 'spd': 'Speed',
    'crit': 'CriticalChance', 'cd': 'CriticalDamage', 'break': 'BreakUp',
    'heal': 'HealRatio', 'energy': 'EnergyLimit', 'err': 'EnergyRecovery',
    'ehr': 'StatusProbability', 'res': 'StatusResistance', 'elation': 'Joy',
}
PATHS = {
    '存护': ('Knight', 'Preservation'), '毁灭': ('Warrior', 'Destruction'),
    '巡猎': ('Rogue', 'Hunt'), '智识': ('Mage', 'Erudition'), '同谐': ('Shaman', 'Harmony'),
    '虚无': ('Warlock', 'Nihility'), '丰饶': ('Priest', 'Abundance'),
    '记忆': ('Memory', 'Remembrance'), '欢愉': ('Elation', 'Elation'),
}
ELEMENTS = {
    '物理': 'Physical', '火': 'Fire', '冰': 'Ice', '雷': 'Thunder',
    '风': 'Wind', '量子': 'Quantum', '虚数': 'Imaginary',
}


def sources(repo: tuple[str, str], path: str) -> tuple[str, str]:
    project, commit = repo
    return (
        f'https://raw.githubusercontent.com/{project}/{commit}/{path}',
        f'https://cdn.jsdelivr.net/gh/{project}@{commit}/{path}',
    )


def manifest():
    catalog = json.loads((ROOT / 'src/engine/catalog.json').read_text(encoding='utf-8'))
    for hero in catalog['characters']:
        key = hero['id']
        if key in BWIKI:
            yield f'character/{key}.png', 160, (BWIKI[key],)
        else:
            yield f'character/{key}.png', 256, sources(STAR, f'icon/character/{key}.png')
        yield f'face/{key}.webp', 128, sources(FRIBBELS, f'public/assets/icon/avatar/{key}.webp')
    for cone in catalog['cones']:
        key = cone['id']
        if key in ('23066', '23067'):
            yield f'cone/{key}.webp', 128, sources(FRIBBELS, f'public/assets/icon/light_cone/{key}.webp')
        else:
            yield f'cone/{key}.png', 128, sources(STAR, f'icon/light_cone/{key}.png')
    for relic in catalog['sets']:
        key = relic['id']
        yield f'set/{key}.png', 128, sources(STAR, f'icon/relic/{key}.png')
    for name in sorted({x['path'] for x in catalog['characters'] + catalog['cones']}):
        key, original = PATHS[name]
        yield f'path/{key}.png', 512, sources(STAR, f'icon/path/{original}.png')
    for name in sorted({x['element'] for x in catalog['characters']}):
        key = ELEMENTS[name]
        yield f'element/{key}.png', 256, sources(STAR, f'icon/element/{key}.png')
    for key, original in FIELDS.items():
        yield f'stat/{key}.png', 128, sources(STAR, f'icon/property/Icon{original}.png')


def dimensions(data: bytes, suffix: str) -> tuple[int, int]:
    if suffix == '.png' and data.startswith(b'\x89PNG\r\n\x1a\n') and data[12:16] == b'IHDR':
        return int.from_bytes(data[16:20], 'big'), int.from_bytes(data[20:24], 'big')
    if suffix == '.webp' and data.startswith(b'RIFF') and data[8:12] == b'WEBP':
        if data[12:16] == b'VP8X':
            return 1 + int.from_bytes(data[24:27], 'little'), 1 + int.from_bytes(data[27:30], 'little')
        if data[12:16] == b'VP8L':
            size = int.from_bytes(data[21:25], 'little')
            return (size & 16383) + 1, ((size >> 14) & 16383) + 1
    raise ValueError('未识别的图像类型')


def read_reference():
    return {name: digest for digest, name in (
        line.split() for line in REFERENCE.read_text(encoding='utf-8').splitlines()
    )}


def check_one(entry, reference: dict[str, str], fetch: bool):
    name, size, urls = entry
    file = DESTINATION / name

    def check(data: bytes) -> int:
        if hashlib.sha256(data).hexdigest() != reference[name]:
            raise ValueError(f'{name} 文件内容与固定来源不符')
        if dimensions(data, file.suffix) != (size, size):
            raise ValueError(f'{name} 尺寸不符')
        return len(data)

    if file.exists() or not fetch:
        return check(file.read_bytes())
    errors = []
    for url in urls:
        try:
            with urlopen(Request(url, headers={'User-Agent': 'HSR-Lab-Icons/1'}), timeout=22) as response:
                data = response.read(1 << 20)
            length = check(data)
        except (OSError, ValueError) as error:
            errors.append(f'{url} {error}')
            continue
        file.parent.mkdir(exist_ok=True, parents=True)
        file.write_bytes(data)
        return length
    raise RuntimeError('下载失败 ' + ' | '.join(errors))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument('--check', action='store_true', help='离线核对，默认行为')
    action.add_argument('--fetch', action='store_true', help='从固定来源补缺图，已有文件只核对')
    action.add_argument('--sources', action='store_true', help='打印每个文件的来源')
    args = parser.parse_args()
    entries = list(manifest())
    if args.sources:
        for name, _, urls in entries:
            print(name, urls[0])
        return
    reference = read_reference()
    names = {entry[0] for entry in entries}
    if names != reference.keys() or len(entries) != len(names):
        raise ValueError(f'目录和图标索引不同步 {sorted(names ^ reference.keys())}')
    extras = {
        file.relative_to(DESTINATION).as_posix() for file in DESTINATION.glob('*/*')
        if file.suffix in ('.png', '.webp')
    } - names
    if extras:
        raise ValueError(f'存在未登记的图标 {sorted(extras)}')
    if len(set(reference.values())) != len(entries):
        raise ValueError('存在相同的图标，请复查编号')
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as workers:
        total = sum(workers.map(lambda item: check_one(item, reference, args.fetch), entries))
    print('已核对', len(entries), '张图标', total, '字节')
    print(dict(sorted(Counter(name.split('/')[0] for name in names).items())))


if __name__ == '__main__':
    main()
