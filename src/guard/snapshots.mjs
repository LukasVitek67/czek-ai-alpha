// Snímky složky bez čekání. OpenCode (`snapshot`, tlačítko „vrátit zpět“ a seznam změn u zprávy) fotí složku před každým
// krokem agenta, po něm a potřetí kvůli seznamu změn: 10 i víc spuštění gitu za sebou, agent na ně čeká. Skutečný běh
// 24. 12. 2026 (malý projekt, 38 kroků): 2,3 s v KAŽDÉM kroku, 24 % celého času. První zpráva v novém projektu 2,9 s.
//
// Tady: složka se vyfotí jednou za zprávu uživatele, na pozadí, zatímco model přemýšlí. Čeká na to jen první nástroj, který
// může něco zapsat. Po kroku s takovým nástrojem se (zase na pozadí) zjistí, které soubory se od snímku liší, a zapíšou se
// do zprávy jako část `patch` – z ní OpenCode vrací změny. Poslední krok, který něco změnil, vyfotí OpenCode sám, takže
// seznam změn u zprávy zůstává. Kroky, které jen čtou, nestojí nic.
// Příkazy gitu a složka snímků jsou stejné jako v OpenCode 1.19.5 (packages/opencode/src/snapshot, MIT): snímek má stejný
// otisk, ať ho udělá kdokoli z nich. OpenCode čte `config.snapshot` při každém snímku, proto stačí volbu přepínat.
// Nepovede-li se náš snímek, fotí v té zprávě OpenCode jako dřív. CZEK_LAZY_SNAP=0 vypne.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const LIMIT = 2 * 1024 * 1024; // větší nové soubory OpenCode do snímku nedává
const WAIT_MS = 60000; // nejdelší čekání prvního zapisujícího nástroje na snímek (nový projekt s mnoha soubory; OpenCode sám čeká bez stropu)
const CORE = ['-c', 'core.longpaths=true', '-c', 'core.symlinks=true'];
const CFG = ['-c', 'core.autocrlf=false', ...CORE];
const QUOTE = [...CFG, '-c', 'core.quotepath=false'];
// nástroje, které projekt nemění: nečekají na snímek a nemusí se po nich nic zjišťovat (co přesto vznikne, najde další zápis)
const READS = new Set(['read', 'read_many', 'grep', 'glob', 'list', 'webfetch', 'websearch', 'web_search', 'research', 'codesearch', 'skill', 'todowrite', 'todoread', 'question', 'look', 'browser',
  'browser_js', 'css_find', 'css_inspect', 'css_conditions', 'web_ai', 'brainstorm', 'compress', 'lsp', 'invalid', 'mcp_search', 'list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']);
export const mayWrite = (tool) => !!tool && !READS.has(tool);

/** Git bez obalu: `Git\cmd\git.exe` jen spustí druhý git.exe (na Windows ~300 ms místo ~180 ms). */
export function gitBin(env = process.env, exists = fs.existsSync) {
  if (process.platform !== 'win32') return 'git';
  for (const d of String(env.PATH || env.Path || '').split(path.delimiter)) {
    if (!d || !exists(path.join(d, 'git.exe'))) continue;
    if (!/[\\/](?:cmd|bin)[\\/]?$/i.test(d)) return path.join(d, 'git.exe');
    for (const arch of ['mingw64', 'clangarm64', 'mingw32']) { const f = path.join(d, '..', arch, 'bin', 'git.exe'); if (exists(f)) return path.normalize(f); }
    return path.join(d, 'git.exe');
  }
  return 'git';
}

export const snapshotDir = (projectID, worktree, data = path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'opencode')) =>
  path.join(data, 'snapshot', projectID, crypto.createHash('sha1').update(worktree).digest('hex'));

let last = 0n;
/** Id části zprávy ve tvaru OpenCode: řadí se podle času, takže část skončí za tím, co už ve zprávě je. */
export function partId(now = Date.now()) {
  let n = BigInt(now) * 0x1000n + 1n; if (n <= last) n = last + 1n; last = n;
  const abc = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  return 'prt_' + (n & 0xffffffffffffn).toString(16).padStart(12, '0') + [...crypto.randomBytes(14)].map((b) => abc[b % 62]).join('');
}

/** Fotografie složky ve skladu OpenCode: take() = otisk stromu nebo null, changed(otisk) = soubory, které se od něj liší. */
export class Shots {
  constructor({ directory, worktree, projectID, gitdir, bin }) {
    Object.assign(this, { directory, worktree, gitdir: gitdir || snapshotDir(projectID, worktree), bin: bin || gitBin(), queue: Promise.resolve() });
  }
  git(args, { cwd = this.directory, input, env } = {}) {
    return new Promise((done) => {
      const out = [], err = []; let child;
      try { child = spawn(this.bin, args, { cwd, windowsHide: true, env: { ...process.env, ...env } }); } catch (e) { done({ code: 1, text: '', err: String(e?.message || e) }); return; }
      child.on('error', (e) => done({ code: 1, text: '', err: String(e?.message || e) }));
      child.stdout.on('data', (d) => out.push(d)); child.stderr.on('data', (d) => err.push(d));
      child.on('close', (code) => done({ code, text: Buffer.concat(out).toString('utf8'), err: Buffer.concat(err).toString('utf8') }));
      child.stdin.on('error', () => {}); child.stdin.end(input ?? '');
    });
  }
  at(args) { return ['--git-dir', this.gitdir, '--work-tree', this.worktree, ...args]; }
  one(work) { const run = this.queue.then(work, work); this.queue = run.catch(() => {}); return run; }
  async projectGit() {
    const own = path.join(this.worktree, '.git');
    try { if (fs.statSync(own).isDirectory()) return own; } catch {}
    const r = await this.git(['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: this.worktree });
    return r.code === 0 ? r.text.trim() : null;
  }
  // OpenCode při vracení víc souborů najednou čte `ls-tree` bez quotepath=false: jméno s diakritikou nepozná, má soubor za
  // nový a SMAŽE ho. Náš jeden snímek na zprávu takové vracení po dávkách spouští, proto se to nastaví přímo ve skladu.
  names() {
    const f = path.join(this.gitdir, 'config');
    if (!/quotepath\s*=\s*false/i.test(fs.readFileSync(f, 'utf8'))) fs.appendFileSync(f, '[core]\n\tquotepath = false\n');
    return true;
  }
  async init() {
    if (fs.existsSync(path.join(this.gitdir, 'HEAD'))) return this.names();
    fs.mkdirSync(this.gitdir, { recursive: true });
    const r = await this.git(['init', '-q'], { cwd: this.worktree, env: { GIT_DIR: this.gitdir, GIT_WORK_TREE: this.worktree } });
    if (r.code !== 0) return false;
    // totéž, co OpenCode nastaví sedmi příkazy `git config`
    fs.appendFileSync(path.join(this.gitdir, 'config'), '[core]\n\tautocrlf = false\n\tlongpaths = true\n\tsymlinks = true\n\tfsmonitor = false\n\tuntrackedCache = true\n[feature]\n\tmanyFiles = true\n[index]\n\tversion = 4\n\tthreads = true\n'); this.names();
    const source = await this.projectGit(); if (!source) return true;
    // objekty a rejstřík projektu se půjčí: uložené soubory se nemusí znovu číst
    const objects = path.join(source, 'objects'); let more = [];
    try { more = fs.readFileSync(path.join(objects, 'info', 'alternates'), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean); } catch {}
    const alt = [objects, ...more].filter((d) => fs.existsSync(d));
    if (alt.length) {
      fs.mkdirSync(path.join(this.gitdir, 'objects', 'info'), { recursive: true }); fs.writeFileSync(path.join(this.gitdir, 'objects', 'info', 'alternates'), alt.join('\n') + '\n');
      try { fs.copyFileSync(path.join(source, 'index'), path.join(this.gitdir, 'index')); } catch {}
    }
    return true;
  }
  async exclude(big = []) {
    let own = ''; const source = await this.projectGit();
    try { own = fs.readFileSync(path.join(source, 'info', 'exclude'), 'utf8').trimEnd(); } catch {}
    const text = [own, ...big.map((f) => '/' + f.replaceAll('\\', '/'))].filter(Boolean).join('\n');
    fs.mkdirSync(path.join(this.gitdir, 'info'), { recursive: true }); fs.writeFileSync(path.join(this.gitdir, 'info', 'exclude'), text ? text + '\n' : '');
  }
  async ignored(files) {
    if (!files.length) return new Set();
    const r = await this.git([...QUOTE, '--git-dir', path.join(this.worktree, '.git'), '--work-tree', this.worktree, 'check-ignore', '--no-index', '--stdin', '-z'],
      { cwd: this.worktree, input: files.map((f) => (f.startsWith(':') ? './' + f : f)).join('\0') + '\0' });
    return r.code === 0 ? new Set(r.text.split('\0').filter(Boolean).map((f) => (f.startsWith('./:') ? f.slice(2) : f))) : new Set();
  }
  big(file) { try { const s = fs.statSync(path.join(this.worktree, file)); return s.isFile() && s.size > LIMIT; } catch { return false; } }
  take() {
    return this.one(async () => {
      if (!await this.init()) return null;
      await this.exclude();
      const [diff, other] = await Promise.all([this.git([...QUOTE, ...this.at(['diff-files', '--name-only', '-z', '--', '.'])]),
        this.git([...QUOTE, ...this.at(['ls-files', '--full-name', '--others', '--exclude-standard', '-z', '--', '.'])])]);
      if (diff.code !== 0 || other.code !== 0) return null;
      const fresh = other.text.split('\0').filter(Boolean), all = [...new Set([...diff.text.split('\0').filter(Boolean), ...fresh])];
      if (all.length) {
        const skip = await this.ignored(all), spec = (l) => l.map((f) => `:(top,literal)${f}`).join('\0') + '\0', from = ['--pathspec-from-file=-', '--pathspec-file-nul'];
        if (skip.size) await this.git([...CFG, ...this.at(['rm', '--cached', '-f', '--ignore-unmatch', ...from])], { cwd: this.worktree, input: spec([...skip]) });
        const allow = all.filter((f) => !skip.has(f)), isNew = new Set(fresh), big = new Set(allow.filter((f) => isNew.has(f) && this.big(f)));
        if (big.size) await this.exclude([...big]);
        const add = allow.filter((f) => !big.has(f));
        if (add.length) { const r = await this.git([...CFG, ...this.at(['add', '--all', '--sparse', ...from])], { cwd: this.worktree, input: spec(add) }); if (r.code !== 0) return null; }
      }
      const tree = await this.git(this.at(['write-tree'])), hash = tree.text.trim();
      return tree.code === 0 && /^[0-9a-f]{40,64}$/.test(hash) ? hash : null;
    });
  }
  /** Absolutní cesty souborů, které se od snímku liší. Jen čte. Nové soubory se ptají první: kdyby je mezitím OpenCode zařadil, najde je druhý dotaz. */
  async changed(hash) {
    const other = await this.git(['--no-optional-locks', ...QUOTE, ...this.at(['ls-files', '--full-name', '--others', '--exclude-standard', '-z', '--', '.'])]);
    const diff = await this.git(['--no-optional-locks', ...QUOTE, ...this.at(['diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', hash, '--', '.'])]);
    if (other.code !== 0 || diff.code !== 0) return null;
    const fresh = other.text.split('\0').filter(Boolean).filter((f) => !this.big(f)), all = [...new Set([...diff.text.split('\0').filter(Boolean), ...fresh])];
    const skip = await this.ignored(all);
    return all.filter((f) => !skip.has(f)).map((f) => path.join(this.worktree, f).replaceAll('\\', '/'));
  }
}

/**
 * Kdy se fotí. Volá se z háčků pluginu: config, chat.message, tool.execute.before, messages.transform, text.complete, event.
 * save(část) zapíše část zprávy přes API OpenCode, log(druh, text, data) do záznamu guardu.
 */
export class LazySnapshots {
  constructor({ shots, save, log = () => {}, waitMs = WAIT_MS }) {
    Object.assign(this, { shots, save, log, waitMs, cfg: null, turns: new Map(), now: new Map(), parent: new Map(), busy: new Set() });
  }
  config(cfg) { if (cfg && cfg.snapshot === undefined) this.cfg = cfg; } // volba uživatele a velké složky platí
  native(on) { if (this.cfg) { if (on) delete this.cfg.snapshot; else this.cfg.snapshot = false; } }
  keep(map, key, value, max = 300) { map.delete(key); map.set(key, value); if (map.size > max) map.delete(map.keys().next().value); return value; }
  /** Nová zpráva: vyfotit složku na pozadí a OpenCode nechat snímky vynechat. */
  message(sid, messageID) {
    if (!this.cfg || !sid || !messageID) return;
    const at = Date.now(), turn = { sid, id: messageID, hash: null, listed: new Set(), dirty: new Set(), tools: new Set(), wrote: false, first: null, marked: false, failed: false };
    turn.ready = this.shots.take().catch(() => null).then((hash) => {
      if (turn.late) return null; // nástroj už mezitím mohl soubory změnit → takový snímek by vracel špatný stav
      turn.hash = hash;
      if (!hash) { turn.failed = true; this.native(true); this.log('snapshot-fallback', 'snímek složky se nepovedl → v téhle zprávě fotí OpenCode sám', { session: sid }); }
      else { this.log('snapshot-take', `složka vyfocená na pozadí za ${Date.now() - at} ms`, { session: sid, ms: Date.now() - at, hash }); this.mark(turn); }
      return hash;
    });
    this.keep(this.turns, messageID, turn); this.keep(this.now, sid, turn); this.busy.add(sid); this.native(false);
    return turn.ready;
  }
  turnOf(sid, messageID) { return this.turns.get(this.parent.get(messageID)) || this.now.get(sid); }
  /** Před nástrojem: zapisující počká, až je složka vyfocená. */
  async before(sid, tool) {
    const turn = this.now.get(sid); if (!turn || !this.cfg) return;
    if (!turn.failed) this.native(false); // krok s nástrojem není poslední
    if (!mayWrite(tool)) return;
    turn.wrote = true;
    if (turn.hash || turn.failed || turn.late) return;
    let timer; const at = Date.now();
    const got = await Promise.race([turn.ready, new Promise((r) => { timer = setTimeout(() => r('late'), this.waitMs); timer.unref?.(); })]); clearTimeout(timer);
    if (got === 'late') turn.late = true;
    if (Date.now() - at > 50) this.log('snapshot-wait', `${tool} čekal ${Date.now() - at} ms na snímek složky${got === 'late' ? ', dál už ne → změny z této zprávy nepůjdou vrátit tlačítkem' : ''}`, { session: sid, tool, ms: Date.now() - at });
  }
  /** Události OpenCode: která zpráva odpovídá na kterou, kde se zapisovalo, první krok odpovědi. */
  part(p) {
    if (!this.cfg || !p?.messageID) return;
    if (p.type === 'tool') { const turn = this.turnOf(p.sessionID, p.messageID); turn?.tools.add(p.messageID); if (turn && mayWrite(p.tool) && p.state?.status === 'running') { turn.dirty.add(p.messageID); turn.wrote = true; } }
    if (p.type === 'step-start') { const turn = this.turnOf(p.sessionID, p.messageID); if (turn && !turn.first) { turn.first = p; this.mark(turn); } }
  }
  info(m) {
    if (!this.cfg || m?.role !== 'assistant' || !m.parentID) return;
    if (!this.parent.has(m.id)) this.keep(this.parent, m.id, m.parentID, 2000);
    // po zkrácení historie pokračuje OpenCode vlastní zprávou, která háčkem chat.message neprojde → má mít svůj snímek
    if (!m.summary && !m.time?.completed && this.now.has(m.sessionID) && !this.turns.has(m.parentID)) this.message(m.sessionID, m.parentID);
  }
  /** Snímek patří k prvnímu kroku odpovědi: z něj OpenCode počítá seznam změn u zprávy. */
  mark(turn) {
    if (turn.marked || !turn.first || !turn.hash || turn.first.snapshot) return turn.marking;
    turn.marked = true;
    return (turn.marking = Promise.resolve(this.save({ ...turn.first, snapshot: turn.hash })).catch((e) => this.log('snapshot-error', String(e?.message || e), { session: turn.sid })));
  }
  /** Po kroku, který mohl zapisovat: změněné soubory jako část `patch` jeho zprávy. Neblokuje. */
  flush(sid) {
    const work = [...this.turns.values()].filter((t) => t.sid === sid && t.dirty.size);
    for (const turn of work) {
      const messageID = [...turn.dirty].sort()[0]; turn.dirty.clear();
      turn.flushing = Promise.resolve(turn.flushing).then(async () => {
        const hash = await turn.ready; if (!hash) return;
        const files = await this.shots.changed(hash); if (!files) return this.log('snapshot-error', 'změněné soubory se nepodařilo zjistit', { session: sid });
        const fresh = files.filter((f) => !turn.listed.has(f)); if (!fresh.length) return;
        fresh.forEach((f) => turn.listed.add(f));
        await this.save({ id: partId(), sessionID: sid, messageID, type: 'patch', hash, files: fresh });
      }).catch((e) => this.log('snapshot-error', String(e?.message || e), { session: sid }));
    }
    return Promise.all(work.map((t) => t.flushing));
  }
  /** Konec textu odpovědi: krok bez nástroje v odpovědi, která něco změnila, je poslední → OpenCode ji vyfotí a spočítá změny. */
  async text(sid, messageID) {
    const turn = this.turnOf(sid, messageID); if (!this.cfg || !turn?.wrote || turn.failed || turn.tools.has(messageID)) return;
    await turn.marking; this.native(true);
  }
  idle(sid) {
    this.busy.delete(sid); const done = this.flush(sid);
    // „vrátit zpět“ se dělá mezi zprávami a potřebuje snímky zapnuté; běží-li vedle jiný chat (subagent), zůstanou vypnuté
    this.native(!this.busy.size || [...this.busy].some((id) => this.now.get(id)?.failed));
    return done;
  }
}

/** Zápis části zprávy přes API OpenCode (PATCH /session/:id/message/:id/part/:id), stejným klientem jako zbytek pluginu. */
export const savePart = (ctx) => async (part) => {
  const url = `/session/${part.sessionID}/message/${part.messageID}/part/${part.id}`, http = ctx?.client?._client;
  for (let go = 0; ; go++) {
    try {
      const r = http?.patch ? await http.patch({ url, body: part, headers: { 'content-type': 'application/json' } })
        : await fetch(new URL(`${url}?directory=${encodeURIComponent(ctx.directory)}`, ctx.serverUrl), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(part) });
      const status = r?.response?.status ?? r?.status;
      if (r?.error || (status && status >= 400)) throw new Error(`zápis části zprávy: HTTP ${status} ${JSON.stringify(r.error || '').slice(0, 200)}`);
      return;
    } catch (e) { if (go > 2 || !/ECONNRESET|socket connection was closed|ECONNREFUSED|EPIPE/i.test(`${e?.code} ${e?.message || e}`)) throw e; await new Promise((ok) => setTimeout(ok, 100 * (go + 1))); }
  }
};
