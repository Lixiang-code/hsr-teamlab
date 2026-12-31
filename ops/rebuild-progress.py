"""只读统计独立重建任务，向旧榜发布目录写一份有时效的进度。"""
import argparse
import json
import os
from pathlib import Path
import tempfile
import time


def read(path):
    return json.loads(path.read_bytes())


def checked_rows(work, progress, shard):
    # 分片结束前只累计本批次最近一次完整检查点，忽略其他输出和最后一行的半条记录。
    path = work / ('replay-%d.log' % shard)
    if not path.is_file():
        return 0
    with path.open('rb') as stream:
        stream.seek(max(0, path.stat().st_size - 32768))
        for line in reversed(stream.read().splitlines()):
            if not line.startswith(b'{'):
                continue
            try:
                row = json.loads(line)
            except ValueError:
                continue
            if (row.get('revision') == progress['revision'] and row.get('mode') == 'full'
                    and row.get('shards') == progress['shards'] and row.get('shard') == shard):
                return row['bench'] + row['season']
    return 0


def report(work, cache, serving, candidate=None):
    progress = read(work / 'progress.json')
    stage = progress['stage']
    if stage not in ('base', 'optimizers', 'replay', 'cutover', 'blocked'):
        return None
    value = dict(revision=serving, phase=stage, updatedAt=int(time.time() * 1000))
    if stage == 'replay':
        finished = read(work / 'finished.json')
        if finished['revision'] != progress['revision'] or finished['jobId'] != progress['job']:
            return None
        # 八列是四个输出靶和四个速通靶。原配、变体和复算场数不占用分母。
        total = finished['covered'] * 8 + finished['seasonRows']
        done = sum(checked_rows(work, progress, i) for i in range(progress['shards']))
        value.update(done=done, total=total)
    elif stage == 'base':
        stats = read(cache / 'status.json')
        if stats['jobId'] != progress['job']:
            return None
        value.update(done=stats['completed'], total=stats['total'])
    elif stage == 'optimizers':
        # 复用旧成果时，未运行过的阶段没有单独进度文件。先读本任务的候选清单，
        # 只用相同计划在此之后完成的切片推进计数。
        baseline = {}
        if candidate and (candidate / 'manifest.json').is_file():
            manifest = read(candidate / 'manifest.json')
            if manifest.get('jobId') == progress['job']:
                baseline = manifest
        stats = []
        for name in ('order', 'tactic', 'warehouse'):
            total = baseline.get(name + 'Total')
            done = baseline.get(name + 'Done')
            path = cache / (name + '-progress.json')
            if path.is_file():
                row = read(path)
                if row.get('jobId') == progress['job'] and (total is None or (
                    total == row['total'] and path.stat().st_mtime * 1000 >= baseline['publishedAt']
                )):
                    total, done = row['total'], max(done or 0, row['done'])
            if isinstance(done, int) and isinstance(total, int) and 0 <= done <= total:
                stats.append((done, total))
        if len(stats) == 3:
            value.update(done=sum(n for n, _ in stats), total=sum(n for _, n in stats))
    return value


def publish(work, cache, live, revision, candidate=None):
    if read(live / 'manifest.json')['revision'] != revision:
        return False
    value = report(work, cache, revision, candidate)
    if not value:
        return False
    with tempfile.NamedTemporaryFile(mode='w', dir=str(live), delete=False) as tmp:
        json.dump(value, tmp)
        os.fchmod(tmp.fileno(), 0o644)
    os.replace(tmp.name, str(live / 'rebuild.json'))
    return True


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('work', 'cache', 'live'):
        parser.add_argument('--' + name, type=Path, required=True)
    parser.add_argument('--candidate', type=Path)
    parser.add_argument('--revision', required=True)
    args = parser.parse_args()
    while publish(**vars(args)):
        time.sleep(30)
    target = args.live / 'rebuild.json'
    if not target.is_symlink() and target.is_file() and read(target).get('revision') == args.revision:
        target.unlink()
