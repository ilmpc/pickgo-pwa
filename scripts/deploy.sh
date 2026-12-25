#!/usr/bin/env bash
# Собирает и проверяет один исполняемый файл здесь, на сервер отправляет только изменившиеся части.
# scripts/deploy.sh rollback возвращает предыдущий файл.
set -euo pipefail
cd "$(dirname "$0")/.."
# Адрес сервера лежит в .env.deploy, в git его нет.
if [ -f .env.deploy ]; then . ./.env.deploy; fi
server=${DEPLOY_SERVER:?Укажите DEPLOY_SERVER=user@host в .env.deploy}
key=${SSH_KEY:-$HOME/.ssh/id_agent}
dir=/srv/pickgo
runtime=$(sed -n 's/^ *image: *//p' compose.yaml)
remote() { ssh -i "$key" "$server" "$@"; }
restart="cd $dir; podman-compose up -d --force-recreate >/dev/null; for i in 1 2 3 4 5 6 7 8 9 10; do podman exec caddy wget -T 3 -qO- http://pickgo:3000/health 2>/dev/null && exit 0; sleep 1; done; podman logs --tail 20 pickgo; exit 1"

if [ "${1:-}" = rollback ]; then
  remote "set -e; cd $dir/bin; test -f pickgo.previous; mv pickgo pickgo.bad; mv pickgo.previous pickgo; $restart"
  exit
fi

podman build --pull=never --target build -t localhost/pickgo-build .
mkdir -p dist
box=$(podman create localhost/pickgo-build)
trap 'podman rm "$box" >/dev/null' EXIT
podman cp "$box:/pickgo" dist/pickgo

if ! remote "podman image exists $runtime"; then
  podman build --target runtime -t "$runtime" .
  podman save "$runtime" | gzip | remote 'podman load'
fi
remote "mkdir -p $dir/bin; cd $dir/bin; if [ -f pickgo ]; then cp -p pickgo pickgo.previous; fi"
rsync -z --chmod=755 --stats -e "ssh -i $key" dist/pickgo "$server:$dir/bin/pickgo" | grep -E 'Total (file size|bytes sent)'
chmod 600 .env
scp -q -p -i "$key" .env "$server:$dir/.env"
scp -q -i "$key" compose.yaml "$server:$dir/compose.yaml"
remote "$restart"
