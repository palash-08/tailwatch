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
if command -v nproc >/dev/null 2>&1; then nproc
elif [ -r /proc/cpuinfo ]; then grep -c '^processor' /proc/cpuinfo
else echo 1
fi

section LOAD
if [ -r /proc/loadavg ]; then cat /proc/loadavg; else echo "0 0 0"; fi

section MEM
if [ -r /proc/meminfo ]; then
  awk '
    /^MemTotal:/ { mt=$2 }
    /^MemAvailable:/ { ma=$2 }
    /^SwapTotal:/ { st=$2 }
    /^SwapFree:/ { sf=$2 }
    END { printf "%s %s %s %s\n", mt+0, ma+0, st+0, sf+0 }
  ' /proc/meminfo
else
  echo "0 0 0 0"
fi

section DISK
if df -B1 -P >/dev/null 2>&1; then
  df -B1 -P 2>/dev/null | awk 'NR>1 {
    fs=$1; total=$2; used=$3; avail=$4; mount=$6
    for (i=7; i<=NF; i++) mount=mount " " $i
    print fs, total, used, avail, mount
  }'
else
  df -P 2>/dev/null | awk 'NR>1 {
    fs=$1; total=$2*1024; used=$3*1024; avail=$4*1024; mount=$6
    for (i=7; i<=NF; i++) mount=mount " " $i
    print fs, total, used, avail, mount
  }'
fi

section TEMP
found=0
for z in /sys/class/thermal/thermal_zone*; do
  [ -e "$z" ] || continue
  [ -r "$z/temp" ] || continue
  type="unknown"
  [ -r "$z/type" ] && type=$(cat "$z/type" 2>/dev/null)
  temp=$(cat "$z/temp" 2>/dev/null)
  printf '%s %s\n' "$type" "$temp"
  found=1
done
[ "$found" -eq 0 ] && echo "none 0"

section NET
if [ -r /proc/net/dev ]; then
  awk 'NR>2 { gsub(":", "", $1); print $1, $2, $10 }' /proc/net/dev
fi

section UPTIME
if [ -r /proc/uptime ]; then cut -d' ' -f1 /proc/uptime; else echo 0; fi

section OS
if [ -r /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  printf '%s\n' "${PRETTY_NAME:-Linux}"
else
  echo Linux
fi

section KERNEL
uname -sr 2>/dev/null || echo Linux

section HOST
hostname 2>/dev/null || cat /etc/hostname 2>/dev/null || echo unknown

section SERVICES
for svc in "$@"; do
  case "$svc" in
    *[!A-Za-z0-9@_.+-]*|"") continue ;;
  esac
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
if ps -eo pid=,pcpu=,pmem=,comm= --sort=-pcpu >/dev/null 2>&1; then
  ps -eo pid=,pcpu=,pmem=,comm= --sort=-pcpu 2>/dev/null | head -n 8
elif ps w >/dev/null 2>&1; then
  ps w 2>/dev/null | awk 'NR>1 { print $1, 0, 0, $NF }' | head -n 8
fi

section GPU
if command -v nvidia-smi >/dev/null 2>&1; then
  nvidia-smi --query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu --format=csv,noheader,nounits 2>/dev/null || true
fi
