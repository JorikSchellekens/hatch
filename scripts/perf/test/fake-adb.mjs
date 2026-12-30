#!/usr/bin/env node
// An adb that answers like a phone, for table.test.mjs. Logs every command it is given.
// The shapes follow AOSP's dumpsys output; names in it must never reach the table.
import fs from 'node:fs';

const cmd = process.argv.slice(5).join(' ');
fs.appendFileSync(process.env.FAKE_ADB_LOG, cmd + '\n');
const n = fs.readFileSync(process.env.FAKE_ADB_LOG, 'utf8').split('\n').length;
const out = (s) => process.stdout.write(s + '\n');
const lock = process.env.FAKE_ADB_TURN ? "  PARTIAL_WAKE_LOCK              'hatch:engine' ACQ=-2s (uid=10500 pid=100)\n" : '';

if (cmd.startsWith('ps ')) {
  out(`  PID  PPID USER            RSS NAME
  100     1 u0_a500      600000 dev.hatch
  110     1 u0_a500       71000 dev.hatch:engine
  120   110 u0_a500       70000 /data/app/x/lib/arm64/libbun.so
  130   120 u0_a500      122000 /data/app/x/lib/arm64/libclaudeexe.so
  140   130 u0_a500       60000 /data/app/x/lib/arm64/libbun.so
  150   100 u0_a500       50000 /data/app/x/lib/arm64/libbare.so
  900     1 u0_a77        90000 com.secret.bank`);
} else if (cmd === 'dumpsys meminfo') {
  out(`Total RSS by process:
    600,000K: dev.hatch (pid 100 / activities)
Total PSS by process:
    400,000K: dev.hatch (pid 100 / activities)            (  200,000K in swap)
     90,000K: com.secret.bank (pid 900)                   (    1,000K in swap)
     40,000K: dev.hatch:engine (pid 110)                  (   10,000K in swap)
     60,000K: libbun.so (pid 120)                         (        0K in swap)
    100,000K: libclaudeexe.so (pid 130)                   (    5,000K in swap)
     50,000K: libbun.so (pid 140)                         (        0K in swap)
     45,000K: libbare.so (pid 150)                        (    1,000K in swap)`);
} else if (cmd === 'dumpsys meminfo 100') {
  out(`                   Pss  Private  Private  SwapPss      Rss     Heap     Heap     Heap
                 Total    Dirty    Clean    Dirty    Total     Size    Alloc     Free
                ------   ------   ------   ------   ------   ------   ------   ------
  Native Heap   214000   213000      100    90000   220000   300000   250000    50000
  Dalvik Heap    18000    17000      100     3000    20000    40000    20000    20000
      Gfx dev   100000   100000        0        0   100000
   EGL mtrack   200000   200000        0        0   200000
    GL mtrack    97000    97000        0        0    97000
 App Summary
                       Pss(KB)                        Rss(KB)
           Java Heap:    18000                          20000
         Native Heap:   214000                         220000
                Code:    27000                          90000
            Graphics:   397000                         397000
       Private Other:   127000
              System:   281000
           TOTAL PSS:  1066000            TOTAL RSS:   900000       TOTAL SWAP PSS:   260000
 Objects
               Views:     1255         ViewRootImpl:        4
          Activities:        4               Assets:       30
 Native Allocations
                        Count                          Total(kB)
        Bitmap (malloced):      194                          20480`);
} else if (cmd.startsWith('dumpsys gfxinfo')) {
  out(`Stats since: 1ns
Total frames rendered: ${1000 + n * 10}
Janky frames: ${100 + n} (10.00%)
Number Missed Vsync: 3
HISTOGRAM: 5ms=${900 + n * 9} 11ms=${n} 18ms=50
CPU Caches:
Total CPU memory usage:
  1048576 bytes, 1.00 MB (0.00 bytes is purgeable)
GPU Caches:
Total GPU memory usage:
  52428800 bytes, 50.00 MB (1.00 MB is purgeable)
View hierarchy:
  dev.hatch/dev.hatch.SecretThing
HISTOGRAM: 5ms=99999`);
} else if (cmd.startsWith('cat /proc/uptime')) {
  out(`${1000 + n}.50 5000.00`);
  for (const pid of [100, 110, 120, 130, 140, 150]) out(`${pid} (a (b) c) S 1 1 0 0 -1 0 0 0 0 0 ${n * 2} ${n} 0 0 20 0 30 0 100`);
} else if (cmd === 'cat /proc/meminfo') out('MemTotal: 7500000 kB\nMemAvailable: 2500000 kB\nSwapTotal: 8000000 kB\nSwapFree: 4000000 kB');
else if (cmd.includes('mCurrentFocus')) out(`  mCurrentFocus=Window{abc u0 ${process.env.FAKE_ADB_FRONT || 'dev.hatch/dev.hatch.launcher.HomeActivity'}}`);
else if (cmd.includes('mWakefulness')) out('  mWakefulness=Awake');
else if (cmd === 'dumpsys power') out(`Wake Locks: size=1\n${lock}  PARTIAL_WAKE_LOCK 'com.secret.bank:sync' (uid=10077)`);
else if (cmd === 'dumpsys battery') out('  USB powered: true\n  level: 90\n  temperature: 351');
else if (cmd.includes('thermalservice')) out('Thermal Status: 1');
else if (cmd.startsWith('getprop ro.product')) out('SM-TEST');
else if (cmd.startsWith('getprop')) out('16');
else if (cmd === 'getconf CLK_TCK') out('100');
else if (cmd === 'wm size') out('Physical size: 1440x3088\nOverride size: 1080x2316');
else if (cmd.startsWith('pm path')) out('package:/data/app/~~a==/dev.hatch-b==/base.apk');
else if (cmd.startsWith('stat -c')) out('195000000');
else if (cmd.startsWith('du -sk')) out(`250000\t${cmd.split(' ')[2]}`);
else if (cmd === 'dumpsys diskstats') out('Package Names: ["com.secret.bank","dev.hatch"]\nApp Sizes: [1,500000000]\nApp Data Sizes: [2,300000000]\nCache Sizes: [3,4000000]');
else if (cmd.startsWith('dumpsys package dexopt')) out('  [dev.hatch]\n    path: x\n      arm64: [status=speed-profile] [reason=install]');
else if (cmd === 'dumpsys gpu --gpuwork') out(`GPU work information.\ngpu_id uid total_active_duration_ns total_inactive_duration_ns\n0 10077 9000000000 5\n0 10500 ${n * 20e6} 5`);
else if (cmd === 'dumpsys display') out('  mActiveRenderFrameRate=120.0');
else if (cmd.startsWith('settings get')) out('120.0');
else if (cmd.startsWith('pidof')) out('100');
else if (cmd.startsWith('dumpsys package')) out('    userId=10500\n    versionCode=399 minSdk=29\n    versionName=0.1.0');
else if (cmd.startsWith('date')) out('12-18 12:00:00.000');
else if (cmd.startsWith('logcat') && cmd.includes('ReactNativeJS')) out("I/ReactNativeJS(100): 'home first full frame 900 ms (complete; 400 ms after home mounted)'");
else if (cmd.startsWith('logcat')) out(`12-18 12:00:01.000  900  950 I ActivityTaskManager: Displayed dev.hatch/dev.hatch.runtime.MiniAppActivity for user 0: +1s20ms
12-18 12:00:01.000  100  100 I HatchOpen: secretapp held 180 ms (content)
12-18 12:00:01.000  100  100 I HatchOpen: secretapp ready 170 ms`);
else if (cmd.startsWith('tail')) out('{"t":1,"kind":"start","outcome":"done","ms":5000}\n{"t":2,"kind":"turn","app":"secretapp","reason":"secret words","ms":60000,"phases":{"claude":50000}}');
