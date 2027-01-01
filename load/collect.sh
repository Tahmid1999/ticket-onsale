#!/usr/bin/env bash
# load/collect.sh out.csv [compose project]    samples every 2 s until Ctrl-C
set -u
out=${1:?usage: collect.sh out.csv [project]}
project=${2:-tonsale-local}

of_service() {
  docker ps -q --filter "label=com.docker.compose.project=$project" \
    --filter "label=com.docker.compose.service=$1"
}

ids=$(docker ps -q --filter "label=com.docker.compose.project=$project")
pg=$(of_service postgres)
redis=$(of_service redis)
if [ -z "$ids" ] || [ -z "$pg" ] || [ -z "$redis" ]; then
  echo "no running stack for project $project" >&2
  exit 1
fi

cores=$(nproc)
last=
# The whole machine, and k6 if it runs here. /proc counts clock ticks since boot, so CPU is
# the difference of two samples.
machine() {
  local pid this
  pid=$(pgrep -xo k6)
  this=$(awk -v cores="$cores" '
    $1 == "cpu" { for (i = 2; i <= 9; i++) all += $i; busy = all - $5 - $6 }
    $1 == "MemTotal:" { used = $2 }
    $1 == "MemAvailable:" { used -= $2 }
    $2 == "(k6)" { k6 = $14 + $15; rss = $24 * 4 }
    END { printf "%.2f %.0f %.0f %.1f %.1f", all / cores, busy, k6, used / 1024, rss / 1024 }' \
    /proc/stat /proc/meminfo ${pid:+"/proc/$pid/stat"})
  echo "${last:-$this} $this" | awk -v t="$1" '$6 > $1 {
    printf "%s,host,cpu_pct,%.1f\n%s,host,mem_mib,%s\n", t, ($7 - $2) / ($6 - $1) * 100, t, $9
    if ($10 > 0) printf "%s,k6,cpu_pct,%.1f\n%s,k6,mem_mib,%s\n", t, ($8 - $3) / ($6 - $1) * 100, t, $10
  }'
  last=$this
}

echo 'time,source,metric,value' > "$out"
while true; do
  started=$SECONDS
  now=$(date +%s)
  machine "$now" >> "$out"
  # CPU is percent of one core; memory is turned into MiB.
  docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' $ids |
    awk -v t="$now" -v p="$project-" '{
      name = $1; sub("^" p, "", name); sub("-[0-9]+$", "", name)
      cpu = $2; sub("%", "", cpu)
      mem = $3 + 0
      if ($3 ~ /GiB/) mem *= 1024
      if ($3 ~ /KiB/) mem /= 1024
      printf "%s,%s,cpu_pct,%s\n%s,%s,mem_mib,%.1f\n", t, name, cpu, t, name, mem
    }' >> "$out"
  docker exec "$pg" psql -U postgres -d tickets -At -F' ' -c \
    "select count(*), count(*) filter (where wait_event_type = 'Lock')
     from pg_stat_activity where datname = 'tickets'" |
    awk -v t="$now" '{ printf "%s,postgres,connections,%s\n%s,postgres,lock_waits,%s\n", t, $1, t, $2 }' >> "$out"
  docker exec "$redis" redis-cli info | tr -d '\r' |
    awk -F: -v t="$now" '
      $1 == "instantaneous_ops_per_sec" { print t ",redis,ops_per_sec," $2 }
      $1 == "connected_clients" { print t ",redis,clients," $2 }' >> "$out"
  # docker stats itself takes a second or two.
  left=$((2 - (SECONDS - started)))
  if [ "$left" -gt 0 ]; then sleep "$left"; fi
done
