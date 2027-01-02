'use strict';
// Synchronizace přes soukromý GitHub repozitář (uživatel 10. 12. 2026: „všechny chaty, historii, kontext a API klíče
// na github private repo, ze kterého si to appka vždy načte … ať agent ví, že práce byla na jiném PC“).
// Repozitář: devices/<id>.json, chats/<id relace>.json = { device, updated, data: {info, messages} } (formát
// `opencode export`), keys.json (formát src/keysync.js). Každý soubor patří jedné relaci a vyhrává novější, takže
// není co slučovat: stáhni → naimportuj novější cizí → zapiš novější místní → commit → push.
// Bez Electronu; OpenCode a GitHub dostane zvenku (testy: test/sync.js s místním bare repozitářem).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const REPO_NAME = 'czek-ai-sync';
const MAX_CHAT = 95 * 1024 * 1024;

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 120000, ...opts, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GH_PROMPT_DISABLED: '1', ...(opts.env || {}) } },
      (e, stdout, stderr) => (e ? reject(new Error(String(stderr || e.message).trim().split('\n').slice(-2).join(' '))) : resolve(String(stdout).trim())));
  });
}

/** GitHub přes přihlášený `gh`. Repozitář se založí soukromý; veřejný se nikdy nepoužije. */
const github = {
  async ready() { try { await run('gh', ['auth', 'status']); return true; } catch { return false; } },
  async view(name) {
    try { return JSON.parse(await run('gh', ['repo', 'view', name, '--json', 'url,visibility,nameWithOwner'])); } catch (e) {
      if (/could not resolve|not found/i.test(e.message)) return null;
      throw e;
    }
  },
  async create(name) { await run('gh', ['repo', 'create', name, '--private']); return this.view(name); },
  /** Založí (nebo najde) soukromý repozitář a vrátí adresu pro git. */
  async ensurePrivate(name) {
    const r = (await this.view(name)) || (await this.create(name));
    if (!r) throw new Error('repozitář se nepodařilo založit');
    if (r.visibility !== 'PRIVATE') throw new Error(`repozitář ${r.nameWithOwner} není soukromý – nic se do něj nenahraje`);
    return { url: `${r.url}.git`, name: r.nameWithOwner };
  },
};

const git = (dir, ...args) => run('git', ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', '-c', 'core.autocrlf=false', ...args], { cwd: dir });

const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(v)); fs.renameSync(tmp, f); };
const safeId = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{4,80}$/.test(id);
const normUrl = (u) => String(u || '').trim().replace(/\/+$/, '').toLowerCase();
function mergeCustomProviders(theirsList, mineList) {
  const out = [];
  const match = (list, c) => list.find((x) => x && ((c.id && x.id === c.id) || (c.baseUrl && normUrl(x.baseUrl) === normUrl(c.baseUrl))));
  for (const c of Array.isArray(mineList) ? mineList : []) {
    if (!c || typeof c !== 'object' || (!c.key && !c.baseUrl)) continue;
    const prev = match(Array.isArray(theirsList) ? theirsList : [], c);
    out.push(!c.key && prev?.key ? { ...c, key: prev.key } : { ...c });
  }
  for (const c of Array.isArray(theirsList) ? theirsList : []) {
    if (!c || typeof c !== 'object' || (!c.key && !c.baseUrl)) continue;
    if (!match(out, c)) out.push({ ...c });
  }
  return out;
}
const cleanClones = new Set();

async function openClone(dir, url) {
  const cfgPath = path.join(dir, '.git', 'config');
  if (!fs.existsSync(path.join(dir, '.git'))) {
    cleanClones.delete(dir);
    fs.mkdirSync(dir, { recursive: true });
    await git(dir, 'init', '-q', '-b', 'main');
    await git(dir, 'remote', 'add', 'origin', url);
    await git(dir, 'config', 'user.name', 'czek-ai');
    await git(dir, 'config', 'user.email', 'czek-ai@localhost');
    return;
  }
  let cfg = '';
  try { cfg = fs.readFileSync(cfgPath, 'utf8'); } catch {}
  if (!cfg.includes(`url = ${url}\n`) && !cfg.includes(`url = ${url}\r\n`)) await git(dir, 'remote', 'set-url', 'origin', url);
  if (!/name\s*=\s*czek-ai\b/.test(cfg)) await git(dir, 'config', 'user.name', 'czek-ai');
  if (!/email\s*=\s*czek-ai@localhost\b/.test(cfg)) await git(dir, 'config', 'user.email', 'czek-ai@localhost');
}

/** Stáhne stav ze serveru; místní klon je jen pracovní kopie, proto se přepíše. */
async function pull(dir) {
  await git(dir, 'fetch', '-q', 'origin');
  const refs = new Map();
  const raw = await git(dir, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads/main', 'refs/remotes/origin/main').catch(() => '');
  for (const line of raw.split(/\r?\n/)) {
    const [ref, oid] = line.trim().split(' ');
    if (ref && oid) refs.set(ref, oid);
  }
  const remoteOid = refs.get('refs/remotes/origin/main') || '';
  const localOid = refs.get('refs/heads/main') || '';
  if (remoteOid && (localOid !== remoteOid || !cleanClones.has(dir))) {
    await git(dir, 'reset', '-q', '--hard', 'origin/main');
    cleanClones.add(dir);
    return { remoteOid, localOid: remoteOid };
  }
  return { remoteOid, localOid };
}

/**
 * Jedno kolo synchronizace.
 * o: dir, url, device {id,name,platform}, oc {list() → [{id, time:{updated}, directory}], read(id) → {info,messages},
 *    write({info,messages}) }, keys {export() → obj|null, merge(obj) → počet}, originsFile, log
 */
async function syncOnce(o) {
  await openClone(o.dir, o.url);
  for (let attempt = 1; ; attempt++) {
    const sure = cleanClones.has(o.dir), { remoteOid, localOid } = await pull(o.dir);
    cleanClones.delete(o.dir); // spadne-li kolo uprostřed, příští projde celou cestu i s `git add`, jinak by zapsaný chat vypadal jako nahraný
    const { wrote, ...result } = await exchange(o);
    if (sure && !wrote && remoteOid && localOid === remoteOid) { cleanClones.add(o.dir); return result; }
    await git(o.dir, 'add', '-A');
    const dirty = await git(o.dir, 'status', '--porcelain');
    if (dirty) await git(o.dir, 'commit', '-q', '-m', `sync: ${o.device.name} (${o.device.id})`);
    const ahead = dirty || (await git(o.dir, 'log', '--oneline', 'origin/main..HEAD').catch(() => 'x'));
    if (!ahead) { cleanClones.add(o.dir); return result; }
    try { await git(o.dir, 'push', '-q', 'origin', 'HEAD:main'); cleanClones.add(o.dir); return result; } catch (e) {
      if (attempt >= 3) throw e; // jiný počítač nahrál mezitím → znovu od stažení
    }
  }
}

/** Z chatu v repozitáři stačí vědět, čí je a z kdy. Celé soubory (2. 1. 2027: 43 chatů, 129 MB) se dřív četly při každém kole a appka kvůli tomu stála 1,1 s. */
async function head(file) {
  const fh = await fs.promises.open(file, 'r'); let s; try { const b = Buffer.alloc(4096); s = b.toString('utf8', 0, (await fh.read(b, 0, b.length, 0)).bytesRead); } finally { await fh.close(); }
  const m = /^\{"device":(\{[^{}]*\}|null),"updated":(\d+),"data":\{"info":\{"id":"([A-Za-z0-9_-]{4,80})"/.exec(s); if (m) try { return { device: JSON.parse(m[1]), updated: Number(m[2]), id: m[3] }; } catch { /* jiný zápis */ }
  let c; try { c = JSON.parse(await fs.promises.readFile(file, 'utf8')); } catch { return null; } return c?.data?.info ? { device: c.device, updated: c.updated, id: c.data.info.id } : null;
}
async function exchange(o) {
  const chats = path.join(o.dir, 'chats');
  fs.mkdirSync(chats, { recursive: true });
  const origins = (o.originsFile && readJson(o.originsFile)) || {};
  const local = new Map((await o.oc.list()).filter((s) => safeId(s.id)).map((s) => [s.id, s]));
  let pulled = 0;
  let pushed = 0;
  let wrote = false;
  let originsChanged = false;
  const failed = [];
  const remote = new Map();
  for (const d of [chats, o.dir]) for (const f of fs.readdirSync(d)) if (f.endsWith('.json.tmp')) fs.rmSync(path.join(d, f), { force: true }); // zbytek po pádu uprostřed zápisu
  const chatFiles = fs.readdirSync(chats).filter((f) => f.endsWith('.json'));
  for (let i = 0; i < chatFiles.length; i += 16) {
    const batch = await Promise.all(chatFiles.slice(i, i + 16).map(async (f) => {
      const id = f.slice(0, -5);
      if (!safeId(id)) return null;
      const c = await head(path.join(chats, f)).catch(() => null);
      return c && c.id === id ? [id, c] : null;
    }));
    for (const pair of batch) if (pair) remote.set(pair[0], pair[1]);
  }
  for (const [id, c] of remote) {
    const mine = local.get(id);
    if (mine && mine.time.updated >= c.updated) continue;
    if (!c.device || c.device.id === o.device.id) { if (mine) continue; }
    try {
      const { data } = JSON.parse(await fs.promises.readFile(path.join(chats, `${id}.json`), 'utf8'));
      await o.oc.write(data);
      pulled++;
      if (c.device && c.device.id !== o.device.id) { origins[id] = { device: c.device, directory: data.info.directory || '', at: c.updated }; originsChanged = true; }
    } catch (e) { failed.push(`${id}: ${e.message}`); }
  }
  for (const [id, s] of local) {
    const r = remote.get(id);
    if (r && r.updated >= s.time.updated) continue;
    try {
      const chat = { device: o.device, updated: s.time.updated, data: await o.oc.read(id) };
      // GitHub soubor nad 100 MB odmítne a s ním celé nahrání → takový chat zůstane jen tady
      const text = JSON.stringify(chat);
      if (Buffer.byteLength(text) > (o.maxBytes || MAX_CHAT)) throw new Error('chat je pro GitHub moc velký');
      const dst = path.join(chats, `${id}.json`), tmp = dst + '.tmp';
      await fs.promises.writeFile(tmp, text);
      await fs.promises.rename(tmp, dst);
      pushed++; wrote = true;
    } catch (e) { failed.push(`${id}: ${e.message}`); }
  }
  if (o.originsFile && originsChanged) writeJson(o.originsFile, origins);

  let keys = 0;
  const keysFile = path.join(o.dir, 'keys.json');
  if (o.keys) {
    const theirs = readJson(keysFile);
    if (theirs) keys = o.keys.merge(theirs);
    const mine = o.keys.export();
    if (mine) {
      // klíče, které tu nejsou, z repozitáře nemazat
      const hasCustom = Array.isArray(theirs?.customProviders) || Array.isArray(mine.customProviders);
      const merged = {
        ...mine,
        providers: { ...(theirs?.providers || {}), ...mine.providers },
        ...(hasCustom ? { customProviders: mergeCustomProviders(theirs?.customProviders, mine.customProviders) } : {}),
      };
      if (JSON.stringify(merged) !== JSON.stringify(theirs)) { writeJson(keysFile, merged); wrote = true; }
    }
  } else if (fs.existsSync(keysFile)) { fs.rmSync(keysFile); wrote = true; } // synchronizace klíčů vypnutá

  const dev = path.join(o.dir, 'devices', `${o.device.id}.json`);
  const known = readJson(dev);
  if (!known || known.name !== o.device.name || pushed) { writeJson(dev, { ...o.device, lastSync: new Date().toISOString() }); wrote = true; }
  if (failed.length) o.log?.(`[sync] ${failed.length} chatů se nepřeneslo: ${failed.slice(0, 3).join('; ')}`);
  return { pulled, pushed, keys, failed: failed.length, wrote };
}

module.exports = { REPO_NAME, run, git, github, syncOnce };
