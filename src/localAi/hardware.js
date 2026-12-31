'use strict';
// Co je v počítači: paměť, grafiky a volné místo. Podle toho se vybírá model (catalog.js).
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');

const GB = 1024 ** 3;
const VENDOR = [[/nvidia|geforce|quadro|tesla|\brtx\b|\bgtx\b/i, 'nvidia'], [/amd|radeon|\bati\b/i, 'amd'], [/intel|\barc\b|iris|uhd/i, 'intel'], [/adreno|qualcomm|snapdragon/i, 'qualcomm']];
const vendorOf = (name) => VENDOR.find(([re]) => re.test(name))?.[1] || 'other';
const VIRTUAL = /basic (?:display|render)|remote|virtual|parsec|citrix|displaylink|idd|mirage|hyper-v|vmware|vbox|meta\b/i;
// grafika v procesoru: paměť si bere z RAM (Radeon 760M, Radeon(TM) Graphics, Intel UHD/Iris, Arc 140V)
const SHARED = /radeon(?:\(tm\)|\s+tm)?\s+graphics|radeon\s+\d{3}m\b|vega\s+\d+\s+graphics|\buhd\b|\biris\b|\bhd graphics|arc(?:\(tm\))?\s+(?:graphics|\d{3}[vthu]\b)|adreno/i;

// velikost paměti z ovladače (Win32_VideoController ji hlásí nejvýš 4 GB) a jen grafiky, které jsou opravdu připojené
const PS = `$ErrorActionPreference='SilentlyContinue';[Console]::OutputEncoding=[Text.Encoding]::UTF8
$on=@(Get-CimInstance Win32_VideoController|?{$_.ConfigManagerErrorCode -eq 0}|%{$_.Name})
$k='HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}'
$g=@(gci $k|?{$_.PSChildName -match '^\\d{4}$'}|%{$p=gp $_.PSPath;if($on -contains $p.DriverDesc){@{name=$p.DriverDesc;mem=[string]$p.'HardwareInformation.qwMemorySize'}}})
foreach($n in $on){if(-not($g|?{$_.name -eq $n})){$g+=@{name=$n;mem='0'}}}
ConvertTo-Json -Compress -InputObject @($g)`;

const run = (file, args, timeout = 15000) => new Promise((resolve) => execFile(file, args, { windowsHide: true, timeout, maxBuffer: 1 << 20 }, (e, out) => resolve(e ? '' : String(out))));

/** Hrubý výpis grafik → [{ name, vendor, gb, shared }], nejsilnější první. */
function gpusFrom(rows, ramGb) {
  const list = (Array.isArray(rows) ? rows : []).filter((g) => g?.name && !VIRTUAL.test(g.name)).map((g) => {
    const own = Number(g.mem) / GB || 0, shared = g.shared ?? (SHARED.test(g.name) || own < 2.5);
    return { name: String(g.name).replace(/\((?:tm|r)\)|\bTM\b/gi, '').replace(/\s+/g, ' ').trim(), vendor: vendorOf(g.name), gb: Math.round((shared ? Math.max(own, ramGb / 2) : own) * 10) / 10, shared };
  });
  const seen = new Set();
  return list.sort((a, b) => a.shared - b.shared || b.gb - a.gb).filter((g) => { const k = g.name + g.gb; if (seen.has(k) && g.shared) return false; seen.add(k); return true; });
}

async function linuxGpus() {
  const rows = [], nv = await run('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']);
  for (const l of nv.split('\n').filter(Boolean)) { const [name, mb] = l.split(',').map((s) => s.trim()); rows.push({ name, mem: Number(mb) * 1024 ** 2, shared: false }); }
  try {
    for (const c of fs.readdirSync('/sys/class/drm').filter((n) => /^card\d+$/.test(n))) {
      const d = `/sys/class/drm/${c}/device`, read = (f) => { try { return fs.readFileSync(path.join(d, f), 'utf8').trim(); } catch { return ''; } }, v = read('vendor');
      if (v === '0x1002') rows.push({ name: 'AMD Radeon', mem: read('mem_info_vram_total') });
      else if (v === '0x8086') rows.push({ name: 'Intel Graphics', mem: 0 });
    }
  } catch {}
  return rows;
}

function diskFree(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    try { const s = fs.statfsSync(d); return s.bavail * s.bsize; } catch { if (path.dirname(d) === d) return null; }
  }
}

/** @returns {{platform, arch, cpu, threads, ramGb, gpus, diskGb}} */
async function detect(dir, { platform = process.platform, exec = run } = {}) {
  const ramGb = Math.round(os.totalmem() / GB * 10) / 10;
  let rows = [];
  if (platform === 'win32') { try { rows = JSON.parse(await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS]) || '[]'); } catch {} } else if (platform === 'linux') rows = await linuxGpus();
  const free = diskFree(dir);
  return { platform, arch: process.arch, cpu: (os.cpus()[0]?.model || '').trim(), threads: os.cpus().length, ramGb, gpus: gpusFrom([rows].flat(), ramGb), diskGb: free === null ? null : Math.round(free / GB) };
}

module.exports = { detect, gpusFrom, vendorOf, diskFree, GB };
