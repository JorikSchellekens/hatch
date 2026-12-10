#!/usr/bin/env python3
"""Capture or summarize an Android performance trace using adb and Perfetto."""

import argparse
import csv
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import uuid


def read(command, **kwargs):
    return subprocess.check_output(command, text=True, **kwargs)


def snapshot(adb, package):
    def fields(text, pattern):
        return {key: int(value.replace(",", "")) for key, value in re.findall(pattern, text, re.M)}

    memory = read(adb + ["shell", "cat", "/proc/meminfo"])
    battery = read(adb + ["shell", "dumpsys", "battery"])
    thermal = read(adb + ["shell", "dumpsys", "thermalservice"])
    return {
        "system_kib": fields(memory, r"^(MemAvailable|SwapFree|SwapTotal):\s+(\d+)"),
        "battery": fields(battery, r"^\s*(level|temperature):\s+(\d+)"),
        "thermal": fields(thermal, r"^(Thermal Status):\s+(\d+)"),
        "plugged_in": bool(re.search(r"powered: true", battery)),
        "app_kib": fields(
            read(adb + ["shell", "dumpsys", "meminfo", package]),
            r"(TOTAL PSS|TOTAL RSS|TOTAL SWAP PSS):\s+([\d,]+)",
        ),
    }


def capture(args):
    adb = ["adb", "-s", args.serial]
    trace = args.trace.resolve()
    if trace.exists():
        raise SystemExit(f"Trace already exists: {trace}")
    remote = f"/data/misc/perfetto-traces/hatch-{uuid.uuid4().hex}.pftrace"
    config = f"""
duration_ms: {args.seconds * 1000}
buffers {{ size_kb: 65536 fill_policy: RING_BUFFER }}
data_sources {{
  config {{
    name: "linux.ftrace"
    ftrace_config {{
      ftrace_events: "sched/sched_switch"
      ftrace_events: "sched/sched_waking"
      atrace_categories: "gfx"
      atrace_categories: "view"
      atrace_categories: "input"
      atrace_categories: "wm"
      atrace_categories: "am"
      atrace_apps: "{args.package}"
    }}
  }}
}}
data_sources {{
  config {{
    name: "linux.process_stats"
    process_stats_config {{ scan_all_processes_on_start: true proc_stats_poll_ms: 1000 }}
  }}
}}
data_sources {{ config {{ name: "android.surfaceflinger.frametimeline" }} }}
"""
    if args.power:
        config += """
data_sources {
  config {
    name: "android.power"
    android_power_config {
      battery_poll_ms: 1000
      battery_counters: BATTERY_COUNTER_CHARGE
      battery_counters: BATTERY_COUNTER_CURRENT
      collect_power_rails: true
    }
  }
}
"""
    trace.parent.mkdir(parents=True, exist_ok=True)
    start = snapshot(adb, args.package)
    print(f"Recording {args.package} for {args.seconds} seconds.", file=sys.stderr, flush=True)
    try:
        subprocess.run(adb + ["shell", "perfetto", "--txt", "-c", "-", "-o", remote],
                       input=config, text=True, stdout=sys.stderr, check=True)
        end = snapshot(adb, args.package)
        subprocess.run(adb + ["pull", remote, str(trace)], stdout=sys.stderr, check=True)
    finally:
        subprocess.run(adb + ["shell", "rm", "-f", remote], check=False)
    return {"before": start, "after": end}


def summarize(args):
    package = args.package
    scope = f"""WITH RECURSIVE hatch(upid) AS (
      SELECT upid FROM process WHERE name = '{package}' OR name GLOB '{package}:*'
      UNION SELECT process.upid FROM process JOIN hatch ON process.parent_upid = hatch.upid
    )"""
    queries = {
        "data_loss": "SELECT name, value FROM stats WHERE severity = 'data_loss' AND value > 0",
        "frames": f"""{scope}
          SELECT count(*) AS frames,
            sum(jank_type LIKE '%App Deadline Missed%') AS app_deadline_misses,
            round(percentile(dur, 95)/1e6, 2) AS p95_ms,
            round(max(dur)/1e6, 2) AS max_ms
          FROM actual_frame_timeline_slice
          WHERE upid IN hatch AND dur >= 0 AND layer_name GLOB 'TX - VRI-*'
          GROUP BY true""",
        "cpu": f"""{scope}
          SELECT process.name AS process, round(sum(sched.dur)/1e6, 2) AS cpu_ms,
            round(100.0*sum(sched.dur)/(SELECT end_ts-start_ts FROM trace_bounds), 3) AS percent_one_core
          FROM sched JOIN thread USING(utid) JOIN process USING(upid)
          WHERE process.upid IN hatch AND sched.dur > 0 GROUP BY process.upid ORDER BY cpu_ms DESC""",
        "memory": f"""{scope}
          SELECT process.name AS process, t.name AS counter, count(*) AS samples,
            round(min(c.value)/1048576.0, 1) AS min_mib, round(max(c.value)/1048576.0, 1) AS max_mib
          FROM process_counter_track t JOIN counter c ON t.id=c.track_id JOIN process USING(upid)
          WHERE process.upid IN hatch AND t.name IN ('mem.rss', 'mem.rss.anon', 'mem.swap')
          GROUP BY process.upid, t.name""",
        "native_sections": f"""{scope}
          SELECT s.name, count(*) AS calls, round(sum(s.dur)/1e6, 2) AS total_ms,
            round(max(s.dur)/1e6, 2) AS max_ms
          FROM slice s JOIN thread_track tt ON s.track_id=tt.id JOIN thread USING(utid)
          WHERE thread.upid IN hatch AND s.name GLOB 'Hatch/*' AND s.dur >= 0
          GROUP BY s.name ORDER BY total_ms DESC""",
        "device_power_rails": """INCLUDE PERFETTO MODULE android.power_rails;
          SELECT power_rail_name AS name, count(*) AS samples,
            round((max(energy_since_boot)-min(energy_since_boot))/(max(ts)-min(ts))*1e6, 2) AS average_mw
          FROM android_power_rails_counters
          GROUP BY power_rail_name HAVING max(ts) > min(ts) ORDER BY average_mw DESC""",
    }
    report = {}
    for name, sql in queries.items():
        rows = csv.DictReader(io.StringIO(read(
            [args.processor, "--quiet", "query", "--format", "csv", str(args.trace), sql]
        )))
        report[name] = [
            {key: Path(value).name if key == "process" else
             value if key in ("name", "counter") else json.loads(value)
             for key, value in row.items()}
            for row in rows
        ]
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trace", type=Path, help="Perfetto trace to analyze or create")
    parser.add_argument("--package", default="dev.hatch", help="Android package to measure")
    parser.add_argument("--processor", default="trace_processor", help="Perfetto Trace Processor executable")
    parser.add_argument("--serial", help="Capture to the trace path using this adb device")
    parser.add_argument("--seconds", type=int, default=20, help="Capture length when using --serial")
    parser.add_argument("--power", action="store_true", help="Capture device-wide hardware power rails when supported")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_.]+", args.package):
        parser.error("invalid Android package")
    if args.seconds < 1:
        parser.error("capture length must be positive")
    os.umask(0o077)
    measurements = capture(args) if args.serial else {}
    report = {"package": args.package, **measurements, **summarize(args)}
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
