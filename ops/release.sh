#!/usr/bin/env bash
# 仅部署已构建产物，保留旧版本以便回滚。
set -euo pipefail
cd "$(dirname "$0")/.."
test -e dist/web/index.html
test -e dist/api/job.mjs
test -e dist/api/main.mjs
base=/opt/hsr-lab
release="$base/releases/$(date +%Y%m%d-%H%M%S)"
previous=$(readlink "$base/current" || true)
install -d -m 755 "$base" "$base/releases"
mkdir "$release"
cp -a dist/web dist/api "$release/"
chmod -R u=rwX,go=rX "$release"
ln -s "$release" "$base/next"
mv -Tf "$base/next" "$base/current"
systemctl restart hsr-lab.service
if ! curl --noproxy '*' --retry 8 --retry-delay 1 --retry-connrefused -fsS http://127.0.0.1:8897/api/health | grep -q '"ok":true'; then
 if [[ -n "$previous" ]]; then
  ln -s "$previous" "$base/next"
  mv -Tf "$base/next" "$base/current"
  systemctl restart hsr-lab.service
 fi
 exit 1
fi
echo "已部署 $release"
