// Měřicí obal pluginu czek-guard (jen v kopii appky, kterou dělá record.cjs): skutečný plugin je vedle jako main-guard.mjs.
// Do CZEK_TRACE_DIR zapisuje, kdy který háček běžel, jak dlouho a co na vstupu modelu změnil (celý obsah v obsah/).
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const DIR = process.env.CZEK_TRACE_DIR;
const h = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 12);
const put = (o) => { try { fs.appendFileSync(path.join(DIR, 'hacky.jsonl'), JSON.stringify(o) + '\n'); } catch {} };
const blob = (kind, s) => { const id = h(s); try { const f = path.join(DIR, 'obsah', `${kind}-${id}.txt`); if (!fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); } } catch {} return id; };
const J = (x) => { try { return JSON.stringify(x) ?? ''; } catch { return '«kruh»'; } };
const t0load = Date.now(); const { CzekGuard: real } = await import('./main-guard.mjs'); const loadMs = Date.now() - t0load;
export const CzekGuard = async (ctx, options) => {
  if (!DIR) return real(ctx, options);
  const a = Date.now(); const hooks = await real(ctx, options); put({ t: a, hook: '(načtení pluginu)', ms: Date.now() - a, importMs: loadMs, pid: process.pid, dir: ctx.directory, hooks: Object.keys(hooks), tools: Object.keys(hooks.tool || {}) });
  const out = { ...hooks };
  for (const [name, fn] of Object.entries(hooks)) {
    if (name === 'tool') { out.tool = {}; for (const [tn, td] of Object.entries(fn)) out.tool[tn] = { ...td, execute: async (args, c) => { const s = performance.now(), t = Date.now(); try { const r = await td.execute(args, c); put({ t, hook: 'tool:' + tn, ms: +(performance.now() - s).toFixed(1), session: c?.sessionID, call: c?.callID, argLen: J(args).length, outLen: typeof r === 'string' ? r.length : J(r).length }); return r; } catch (e) { put({ t, hook: 'tool:' + tn, ms: +(performance.now() - s).toFixed(1), err: String(e?.message || e).slice(0, 300) }); throw e; } } }; continue; }
    if (typeof fn !== 'function') continue;
    out[name] = async (input, output) => {
      const t = Date.now(); let before = null;
      if (name !== 'event') before = J(output);
      const s = performance.now(); let err;
      try { return await fn(input, output); } catch (e) { err = String(e?.message || e).slice(0, 400); throw e; }
      finally {
        const ms = +(performance.now() - s).toFixed(2); const o = { t, hook: name, ms, ...(err ? { err } : {}) };
        if (name === 'event') { o.type = input?.event?.type; if (ms >= 1 || !/part\.(delta|updated)/.test(o.type || '')) put(o); }
        else {
          const after = J(output); o.session = input?.sessionID || input?.message?.sessionID; o.in = J(input).length; o.pred = before.length; o.po = after.length; o.zmena = before !== after;
          if (/system\.transform/.test(name)) { o.casti = (output.system || []).map((x) => x.length); o.obsahPred = blob('system-pred', JSON.parse(before).system?.join('\n\n=====\n\n') || ''); o.obsahPo = blob('system-po', (output.system || []).join('\n\n=====\n\n')); o.model = input?.model?.id; }
          if (/messages\.transform/.test(name)) { const ms0 = JSON.parse(before).messages || []; const d = []; (output.messages || []).forEach((m, i) => { const p = ms0.find((x) => x.info?.id === m.info?.id); if (!p || J(p) !== J(m)) d.push(`${i}:${m.info?.role}:${p ? J(p).length : 'nová'}→${J(m).length}`); }); o.zprav = [ms0.length, output.messages?.length]; o.zmeneno = d.slice(0, 40); o.obsahPred = blob('zpravy-pred', before); o.obsahPo = blob('zpravy-po', after); }
          if (/tool\.definition/.test(name)) { o.tool = input?.toolID; o.obsahPred = blob('def-' + o.tool + '-pred', before); o.obsahPo = blob('def-' + o.tool + '-po', after); }
          if (/tool\.execute/.test(name)) { o.tool = input?.tool; o.call = input?.callID; if (o.zmena || o.po < 4000) { o.a = before.slice(0, 3000); o.b = after.slice(0, 3000); } o.obsahPred = blob('volani-pred', before); o.obsahPo = blob('volani-po', after); }
          if (/chat\.(params|headers|message)|autocontinue|shell\.env/.test(name)) { o.a = before.slice(0, 1500); o.b = after.slice(0, 1500); }
          put(o);
        }
      }
    };
  }
  return out;
};
