#!/bin/bash
# Damages a real append-only file the way a power cut does and starts Redis on it.
# Needs Docker: bash deploy/redis-start.test.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1 # Git Bash on Windows would rewrite the container paths

image=redis:7.4-alpine
name=redis-start-test-$$
here="$(cd "$(dirname "$0")" && { pwd -W 2>/dev/null || pwd; })"
aof=/data/appendonlydir/appendonly.aof.1.incr.aof

cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker volume rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "FAIL: $1"
  docker logs --tail 20 "$name" 2>&1 || true
  exit 1
}

start() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker run -d --name "$name" -v "$name:/data" \
    -v "$here/redis-start.sh:/usr/local/bin/redis-start.sh:ro" "$image" \
    sh /usr/local/bin/redis-start.sh redis-server --appendonly yes >/dev/null
}

# True once Redis answers, false if it is still down after 10 seconds.
up() {
  for _ in $(seq 1 20); do
    [ "$(docker exec "$name" redis-cli ping 2>/dev/null)" = PONG ] && return 0
    sleep 0.5
  done
  return 1
}

in_volume() {
  docker run --rm -v "$name:/data" "$image" sh -c "$1"
}

start
up || fail 'a first start with an empty volume'
docker exec "$name" sh -c 'for i in $(seq 1 200); do echo "SET k$i v$i"; done | redis-cli' >/dev/null
docker stop "$name" >/dev/null

in_volume '[ ! -e /data/aof-before-repair ]' || fail 'repaired a healthy file'
good=$(in_volume "wc -c < $aof")
in_volume "head -c 2605 /dev/zero >> $aof"
start
up || fail 'a tail of zeros kept Redis down'
[ "$(docker exec "$name" redis-cli get k200)" = v200 ] || fail 'the last good write was lost'
[ "$(docker exec "$name" stat -c %U "$aof")" = redis ] || fail 'the file is not owned by redis'
docker exec "$name" redis-cli set after 1 >/dev/null
docker stop "$name" >/dev/null
[ "$(in_volume "wc -c < /data/aof-before-repair/$(basename "$aof")")" -eq $((good + 2605)) ] ||
  fail 'the damaged file was not kept'
echo 'ok: a zeroed tail is cut, the rest is kept'

start
up || fail 'a restart after the repair'
[ "$(docker exec "$name" redis-cli get after)" = 1 ] || fail 'a write after the repair was lost'
docker stop "$name" >/dev/null
echo 'ok: the repaired file takes writes and loads again'

# Two megabytes of damage is not a torn tail, and cutting it could lose hours of jobs.
in_volume "head -c 2097152 /dev/zero >> $aof"
size=$(in_volume "wc -c < $aof")
start
up && fail 'started on a badly damaged file'
[ "$(in_volume "wc -c < $aof")" -eq "$size" ] || fail 'cut a badly damaged file'
# Read whole first: grep -q hangs up early and pipefail would report that as a failure.
logs=$(docker logs "$name" 2>&1)
[[ $logs == *'not repairing'* ]] || fail 'did not say why it stayed down'
echo 'ok: heavy damage is left for a person'
