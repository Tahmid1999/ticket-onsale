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

# New connections wait in a queue of the kernel until the API takes them, and Node takes one per
# turn of its event loop. When the queue is full Linux ignores new ones: the third row counts that.
apis=$(for s in api1 api2; do echo "$s $(docker inspect -f '{{.State.Pid}}' "$(of_service "$s")")"; done)
doors() {
  local name pid
  while read -r name pid; do
    awk -v t="$1" -v name="$name" '
      function hex(s, i, n) {
        for (i = 1; i <= length(s); i++) n = n * 16 + index("0123456789ABCDEF", substr(s, i, 1)) - 1
        return n
      }
      # Two lines each: the names, then the values.
      $1 ~ /^Tcp(Ext)?:$/ {
        if ($2 ~ /^[A-Z]/) split($0, names)
        else for (i = 2; i <= NF; i++) value[names[i]] = $i
      }
      # State 0A is listening, and port 4130 is 1022 in hex. Listening sockets come first.
      FILENAME ~ /tcp6?$/ && FNR > 1 {
        if ($4 != "0A") nextfile
        if ($2 ~ /:1022$/) { split($5, queue, ":"); waiting += hex(queue[2]) }
      }
      END {
        printf "%s,%s,connections_opened,%d\n", t, name, value["PassiveOpens"]
        printf "%s,%s,accept_queue,%d\n", t, name, waiting
        printf "%s,%s,accept_queue_full,%d\n", t, name, value["ListenOverflows"]
      }' "/proc/$pid/net/"{snmp,netstat,tcp,tcp6}
  done <<< "$apis"
}

# Docker's own program hands every connection on to Caddy. It quits for good when it runs out of
# open files. Linux before 6.2 says 0 for how many it has.
port=$(docker port "$(of_service caddy)" 80/tcp)
proxy=$(pgrep -f "docker-proxy .*-host-port ${port##*:} ")
forwarder() {
  [ -d "/proc/$proxy/fd" ] || return
  printf '%s,docker-proxy,open_files,%s\n' "$1" "$(stat -c %s "/proc/$proxy/fd")"
  awk -v t="$1" '/^Max open files/ { printf "%s,docker-proxy,open_files_max,%s\n", t, $4 }' \
    "/proc/$proxy/limits"
}

echo 'time,source,metric,value' > "$out"

# One client per container for the whole run, asked through a pipe. Starting one counts against
# the container's own CPU limit, and Redis has only 25 ms in every 100. Both clients end when the
# pipe closes, so they stop with this script.
trap : PIPE # a client that dies must not end the collector
exec 3> >(docker exec -i "$pg" psql -U postgres -d tickets -At -F, >> "$out")
exec 4> >(docker exec -i "$redis" redis-cli |
  while IFS=: read -r key value; do
    value=${value%$'\r'}
    case $key in
      at) at=$value ;;
      instantaneous_ops_per_sec) echo "$at,redis,ops_per_sec,$value" ;;
      connected_clients) echo "$at,redis,clients,$value" ;;
    esac
  done >> "$out")

while true; do
  started=$SECONDS
  now=$(date +%s)
  machine "$now" >> "$out"
  doors "$now" >> "$out"
  forwarder "$now" >> "$out"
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
  echo "select $now, 'postgres', 'connections', count(*)
    from pg_stat_activity where datname = 'tickets'
    union all select $now, 'postgres', 'lock_waits', count(*)
    from pg_stat_activity where datname = 'tickets' and wait_event_type = 'Lock';" >&3
  printf 'echo at:%s\ninfo clients stats\n' "$now" >&4
  # docker stats itself takes a second or two.
  left=$((2 - (SECONDS - started)))
  if [ "$left" -gt 0 ]; then sleep "$left"; fi
done
