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

echo 'time,source,metric,value' > "$out"
while true; do
  started=$SECONDS
  now=$(date +%s)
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
