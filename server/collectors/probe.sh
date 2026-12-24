#!/bin/sh
# Compact POSIX probe. Prints labeled sections for the collector to parse.
set -u

section() { printf '\n==%s==\n' "$1"; }

cpu_line() {
  awk '/^cpu / { print $2,$3,$4,$5,$6,$7,$8,$9 }' /proc/stat
}

section CPU0
cpu_line
sleep 0.25
section CPU1
cpu_line

section NPROC
if command -v nproc >/dev/null 2>&1; then nproc; else grep -c '^processor' /proc/cpuinfo; fi

section LOAD
cat /proc/loadavg

section MEM
awk '
  /^MemTotal:/ { mt=$2 }
  /^MemAvailable:/ { ma=$2 }
  /^SwapTotal:/ { st=$2 }
  /^SwapFree:/ { sf=$2 }
  END { printf "%s %s %s %s\n", mt+0, ma+0, st+0, sf+0 }
' /proc/meminfo

section DISK
df -B1 -P 2>/dev/null | awk 'NR>1 { print $1, $2, $3, $4, $6 }'

section TEMP
found=0
for z in /sys/class/thermal/thermal_zone*; do
  [ -r "$z/temp" ] || continue
  type="unknown"
  [ -r "$z/type" ] && type=$(cat "$z/type" 2>/dev/null)
  temp=$(cat "$z/temp" 2>/dev/null)
  printf '%s %s\n' "$type" "$temp"
  found=1
done
[ "$found" -eq 0 ] && echo "none 0"

section NET
awk 'NR>2 { gsub(":", "", $1); print $1, $2, $10 }' /proc/net/dev

section UPTIME
cut -d' ' -f1 /proc/uptime

section OS
if [ -r /etc/os-release ]; then
  . /etc/os-release
  printf '%s\n' "${PRETTY_NAME:-Linux}"
else
  echo Linux
fi

section KERNEL
uname -sr

section HOST
hostname 2>/dev/null || cat /etc/hostname 2>/dev/null || echo unknown

section SERVICES
for svc in "$@"; do
  if command -v systemctl >/dev/null 2>&1; then
    state=$(systemctl is-active "$svc" 2>/dev/null || true)
    [ -n "$state" ] || state=unknown
  else
    state=unknown
  fi
  printf '%s %s\n' "$svc" "$state"
done

section DOCKER
if command -v docker >/dev/null 2>&1; then
  docker stats --no-stream --format '{{.Name}}|{{.CPUPerc}}|{{.MemUsage}}' 2>/dev/null || true
fi

section PS
ps -eo pid=,pcpu=,pmem=,comm= --sort=-pcpu 2>/dev/null | head -n 8

section GPU
if command -v nvidia-smi >/dev/null 2>&1; then
  nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null || true
fi
