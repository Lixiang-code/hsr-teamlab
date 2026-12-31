"""可选。只读拉取分机上的已发布榜单；同机部署不需要这一步。"""
import fcntl
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tarfile
import tempfile

REVISION = re.compile(r'[0-9]{13}-[a-f0-9]{8}')
SEASON = re.compile(r'season/(?:hall|as|king|peak|pf)-[a-z0-9-]+\.json')
CORE = {'team-scores.json', 'outfit-scores.json', 'benchPicks.json', 'seasonPicks.json'}


def prepare_transfer(folder, manifest, dest, meta):
    # 本机可能跳过源站的好几次发布。只基于本站成功接收的两批生成差异。
    meta.pop('transfer', None)
    meta.pop('fileSet', None)
    manifest.write_text(json.dumps(meta), encoding='utf-8')
    tool = Path(os.getenv('BOARD_TRANSFER_TOOL', '/opt/hsr-lab/current/api/board-transfers.mjs'))
    if not tool.is_file():
        return
    try:
        raw = subprocess.check_output(
            ['node', '--max-old-space-size=256', str(tool), str(folder), str(manifest), str(dest)],
            timeout=45, umask=0o022)
        data = json.loads(raw)
        if not isinstance(data, dict) or data.get('v') != 1 or not data.get('files'):
            raise ValueError('无效的增量索引')
        meta['transfer'] = data
        manifest.write_text(json.dumps(meta, separators=(',', ':')), encoding='utf-8')
    except (OSError, ValueError, subprocess.SubprocessError) as err:
        print('本次同步使用完整文件', err, file=sys.stderr)


def sync():
    host = os.environ['BOARD_SSH_HOST']
    source = os.environ['BOARD_REMOTE_DIR']
    dest = Path(os.environ['HSR_BOARD_DIR']).resolve()
    if not source.startswith('/') or not host or host.startswith('-') or dest == Path('/'):
        raise ValueError('请核对来源与本机目录')
    dest.mkdir(parents=True, exist_ok=True)
    lock = (dest / '.sync.lock').open('a')
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    ssh = ['ssh', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
           '-o', 'ConnectTimeout=12', '-o', 'ServerAliveInterval=15',
           '-o', 'ServerAliveCountMax=2']
    if os.getenv('BOARD_SSH_IDENTITY'):
        ssh.extend(['-o', 'IdentitiesOnly=yes', '-i', os.environ['BOARD_SSH_IDENTITY']])
    ssh.append(host)
    # 进度独立于正式数据，复用一次连接。同一批次也要同步进度及其撤销。
    manifest_path = shlex.quote(source + '/manifest.json')
    progress_path = shlex.quote(source + '/rebuild.json')
    command = (f"cat {manifest_path} || exit 1; "
               f"if test -f {progress_path} && ! test -L {progress_path}; then "
               f"printf '\\000'; head -c 4097 {progress_path} || :; fi")
    response = subprocess.check_output(ssh + [command], timeout=30)
    raw, _, progress = response.partition(b'\0')
    meta = json.loads(raw)
    rev = meta.get('revision', '')
    if not REVISION.fullmatch(rev) or meta.get('active') is not True:
        raise ValueError('未知发布批次')
    status = dest / 'rebuild.json'
    try:
        if progress and len(progress) <= 4096:
            with tempfile.NamedTemporaryFile(dir=dest, delete=False) as tmp:
                tmp.write(progress)
                os.fchmod(tmp.fileno(), 0o644)
            os.replace(tmp.name, status)
        else:
            status.unlink(missing_ok=True)
    except OSError as err:
        print('暂时无法更新重建进度', err, file=sys.stderr)
    current = dest / 'manifest.json'
    if current.exists() and json.loads(current.read_bytes()).get('revision') == rev:
        print('当前已是最新批次', rev)
        return
    with tempfile.TemporaryDirectory(dir=dest) as work:
        bundle = Path(work) / 'boards.tar.gz'
        with bundle.open('wb') as out:
            subprocess.run(ssh + ['cd ' + shlex.quote(source + '/' + rev) +
                                   ' && tar -czf - benchPicks.json seasonPicks.json team-scores.json outfit-scores.json season'],
                           stdout=out, check=True, timeout=120)
        folder = Path(work) / 'ready'
        (folder / 'season').mkdir(parents=True)
        seen = set()
        with tarfile.open(bundle, 'r:gz') as data:
            for item in data:
                if item.isdir() and item.name.rstrip('/') == 'season':
                    continue
                name = item.name
                if (name in seen or not item.isfile() or item.size > 32 * 1024**2 or
                        not (name in CORE or SEASON.fullmatch(name))):
                    raise ValueError('收到意外文件')
                seen.add(name)
                body = data.extractfile(item).read()
                if not body or len(body) != item.size:
                    raise ValueError('不完整的榜单文件')
                (folder / name).write_bytes(body)
                (folder / name).chmod(0o644)
        if not CORE <= seen:
            raise ValueError('缺少核心榜单文件')
        def read(name):
            return json.loads((folder / name).read_bytes())
        for name in ('team-scores.json', 'benchPicks.json', 'outfit-scores.json'):
            if read(name)['stamp'] != meta['stamp']:
                raise ValueError('配装与分数不属于同一批次')
        for stage, stamp in read('seasonPicks.json')['stamps'].items():
            name = 'season/' + stage + '.json'
            if name not in seen or read(name)['stamp'] != stamp:
                raise ValueError('节点与索引不匹配')
        folder.chmod(0o755)
        (folder / 'season').chmod(0o755)
        manifest = Path(work) / 'manifest.json'
        prepare_transfer(folder, manifest, dest, meta)
        manifest.chmod(0o644)
        if not (dest / rev).exists():
            folder.rename(dest / rev)
        manifest.replace(current)
    print('已切换到', rev, meta['completed'], '/', meta['total'])
    # 浏览器在读旧版明细时仍可请求前几轮的文件。
    generations = sorted((p for p in dest.iterdir() if REVISION.fullmatch(p.name)), reverse=True)
    for p in generations[6:]:
        if p.name != rev and not p.is_symlink() and (p / 'benchPicks.json').is_file():
            shutil.rmtree(p)


if __name__ == '__main__':
    sync()
