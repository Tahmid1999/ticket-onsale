#!/bin/sh
# A hard reboot can leave zeros at the end of the append-only file, and Redis refuses to
# start on those. This cuts a short damaged tail off, keeps a copy, then starts Redis.
set -eu

manifest=/data/appendonlydir/appendonly.aof.manifest
backup=/data/aof-before-repair
max_cut=1048576 # bytes; more than this is not a torn tail, so a person should look

if [ -f "$manifest" ] && ! report=$(redis-check-aof "$manifest" 2>&1); then
  cut=$(echo "$report" | sed -n 's/.*diff=\([0-9]*\).*/\1/p' | tail -n 1)
  if [ "${cut:-0}" -gt 0 ] && [ "$cut" -le "$max_cut" ]; then
    echo "redis-start: cutting $cut damaged bytes, the old files are in $backup"
    rm -rf "$backup"
    cp -a /data/appendonlydir "$backup"
    yes | redis-check-aof --fix "$manifest" || echo 'redis-start: the repair failed'
  else
    echo "redis-start: not repairing, ${cut:-unknown} damaged bytes: $report"
  fi
fi

exec docker-entrypoint.sh "$@"
