#!/usr/bin/env bash
# De jobcontainer en de buildengine hebben elk een eigen bestandssysteem en loopback.
# Chromium draait naast de simulator in een eigen netwerknamespace. Alleen het proefvolume
# staat in beide containers op hetzelfde pad, ook bij de databasekopie tijdens de upgrade.
set -euo pipefail
modus=${1:?fork, stock of upgrade}
uitvoer=${2:?uitvoermap}
image=${3:?serverimage}
browser=mcr.microsoft.com/playwright/python:v1.63.0-noble@sha256:72bd171a9ffc2b4b59532aaa6210e21014d07093120dc25528870c0b840da1f0
versie=$(sed -n 's/^playwright==//p' tools/jelly-leon-web/requirements-dev.txt)
[[ "$browser" == *":v${versie}-"* ]]
case "$modus" in
  fork|stock) proef=(web_smoke.py --modus "$modus") ;;
  upgrade) proef=(upgrade_proef.py --oude-image "${4:?oude serverimage}" --negatief-verwacht start) ;;
  *) exit 2 ;;
esac

mkdir -p "$uitvoer"
wielen="$RUNNER_TEMP/jlw-playwright"
python3.12 -m pip download --disable-pip-version-check --only-binary=:all: --dest "$wielen" "playwright==$versie"
engine=$(docker info --format '{{.ID}}')
volume=$(docker volume create)
map=$(docker volume inspect --format '{{.Mountpoint}}' "$volume")
naam="jlw-proef-$volume"
runner=
opruimen() {
  local status=$?
  if [[ -n "$runner" ]]; then
    docker cp "$runner:$map/rapport/." "$uitvoer/" || status=1
    # Ook bij afbreken alleen de server van deze proef opruimen.
    docker rm -f "$naam-server" >/dev/null 2>&1 || true
    docker rm -f "$runner" >/dev/null
  fi
  docker volume rm "$volume" >/dev/null
  exit "$status"
}
trap opruimen EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

runner=$(docker create --name "$naam" --init --network none --shm-size=512m \
  --mount "type=volume,src=$volume,dst=$map" \
  --mount type=bind,src=/var/run/docker.sock,dst=/var/run/docker.sock \
  --workdir "$map" --env "TMPDIR=$map/tmp" --env "JLW_PROEFRUNNER=$naam" "$browser" sleep infinity)
docker start "$runner" >/dev/null
docker cp -L "$(command -v docker)" "$runner:/usr/local/bin/docker"
[[ -n "$engine" && "$(docker exec "$runner" docker info --format '{{.ID}}')" == "$engine" ]]
docker exec "$runner" mkdir -p tmp rapport tools
docker cp tools/jelly-leon-web "$runner:$map/tools/"
if [[ "$modus" != stock ]]; then
  docker cp dist "$runner:$map/dist"
fi
docker cp "$wielen" "$runner:$map/wielen"
docker exec "$runner" python -m pip install --no-index --find-links=wielen "playwright==$versie"
docker exec "$runner" python "tools/jelly-leon-web/e2e/${proef[0]}" "${proef[@]:1}" \
  --dist dist --image "$image" --layouts modern,legacy --poort 8096 --uitvoer "$map/rapport"
# Een ontbrekend rapport moet ook na een geslaagde simulatoropdracht een fout blijven.
docker exec "$runner" sh -c 'test -n "$(find rapport -type f -name "*.json" -print -quit)"'
