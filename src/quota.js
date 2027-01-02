'use strict';
// Kniha limitů: kolik dotazů a tokenů který model dostal a kolik mu zbývá, ať na limit appka nenarazí, ale ví o něm předem.
// Do 26. 12. 2026 se o limitu dozvěděla až z odmítnutí (429): krok čekal, konverzaci převzal jiný model a celý dotaz (průměrně
// 47 000 tokenů) se počítal znovu. Čísla jsou z podmínek služeb nebo z jejich hlaviček. Kde limit nikdo neuvádí, naučí se:
// při odmítnutí „denní limit vyčerpán“ si zapíše, kolik dotazů toho dne prošlo. CZEK_QUOTA=0 vypne.
const fs = require('fs'), path = require('path');
const MIN = 60000, HOUR = 60 * MIN;

// [model (bez z-), { minute, day: dotazů; tokMinute, tokDay: tokenů }, sdílí ho celý účet]
const LIMITS = [
  // „up to 5 requests per minute, 100 requests per day, and a daily token allowance of 1 million“ (aihubmix.com/model/coding-glm-5.3-free), od 30. 12. 2026 jen po dobití účtu → block()
  [/^aihubmix\/coding-minimax-m3-free$/, { minute: 5, day: 500, tokDay: 1e6 }],
  [/^aihubmix\/.*-free$/, { minute: 5, day: 100, tokDay: 1e6 }],
  [/^openrouter\/(?:~|.*(?::free|\/free)$)/, { minute: 20, day: 50 }, true],
  [/^groq\//, { day: 100, tokMinute: 8000 }], // hlavičky x-ratelimit-limit-requests/-tokens, 26. 12. 2026
  [/^nvidia\//, { minute: 40, day: 10000 }, true],
  [/^sambanova\//, { day: 20, tokDay: 200000 }],
  [/^inferbase\//, { day: 100 }, true],
  [/^vaaya\//, { minute: 30, tokDay: 200000 }, true],
  [/^navy\//, { minute: 20, tokDay: 150000 }, true],
  [/^anyapi\//, { tokDay: 100000 }, true],
  [/^routeway\//, { day: 200 }, true],
];
const DAILY = /per[- ]?day|daily|exceeded your current quota|free-models-per-day|denní/i;
const plain = (ref) => String(ref || '').replace(/^z-/, '');
const resetHour = (id) => (id.startsWith('gemini/') ? 8 : 0); // Gemini o půlnoci v Kalifornii, ostatní o půlnoci UTC
const dayOf = (id, t) => new Date(t - resetHour(id) * HOUR).toISOString().slice(0, 10);
const nextReset = (id, t) => Date.parse(dayOf(id, t) + 'T00:00:00Z') + 24 * HOUR + resetHour(id) * HOUR;

function createQuota({ file = null, delay = 2000, clock = Date.now } = {}) {
  const on = () => process.env.CZEK_QUOTA !== '0';
  let days = {}, learned = {}, over = {}, unpaid = {}, today = null, timer = null;
  const recent = new Map(); // účet nebo model → [{ t, tok }] za poslední minutu
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); days = j.days || {}; learned = j.learned || {}; over = j.over || {}; unpaid = j.unpaid || {}; today = j.today || null; } catch { /* první spuštění */ }
  const write = () => { clearTimeout(timer); timer = null; if (!file) return; try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ days, learned, over, unpaid, today })); } catch { /* jen počítadlo */ } };
  const save = () => { if (file && !timer) { timer = setTimeout(write, delay); timer.unref?.(); } };

  function rule(ref) {
    const id = plain(ref), hit = LIMITS.find(([re]) => re.test(id));
    const key = hit?.[2] ? id.split('/')[0] : id, lim = hit ? { ...hit[1] } : {};
    if (over[key]) { delete lim.day; delete lim.tokDay; } // účet má víc, než služba uvádí (třeba po dobití)
    if (!hit && learned[key]) lim.day = learned[key];
    return { id, key, lim, known: !!Object.keys(lim).length, learned: !hit && !!learned[key] };
  }
  const dayRow = (key, id, t) => { const d = dayOf(id, t); if (days[key]?.d !== d) days[key] = { d, req: 0, tok: 0 }; return days[key]; };
  const minuteList = (key, t) => { const l = (recent.get(key) || []).filter((x) => t - x.t < MIN); recent.set(key, l); return l; };

  /** Služba chce nejdřív dobít účet: do té doby od ní appka nic nečeká. Zkusí to znovu po `ms`; první odpověď blok zruší. */
  const owner = (ref) => plain(ref).split('/')[0], blockedTill = (ref) => (unpaid[owner(ref)] > clock() ? unpaid[owner(ref)] : 0);
  function block(ref, ms) { unpaid[owner(ref)] = clock() + ms; save(); }

  /** Dotaz odchází (počítá se i ten, který závod zruší). Vrací záznam pro done/back. */
  function sent(ref, tok = 0) {
    const t = clock(), { id, key } = rule(ref), e = { t, tok, key, id, d: dayOf(id, t) };
    const row = dayRow(key, id, t); row.req++; row.tok += tok; minuteList(key, t).push(e); save();
    return e;
  }
  /** Skutečné tokeny z odpovědi místo odhadu. */
  function done(e, tok) {
    if (!e) return;
    let changed = false;
    if (unpaid[owner(e.id)]) { delete unpaid[owner(e.id)]; changed = true; }
    const row = days[e.key];
    if (tok > 0) {
      if (row?.d === e.d) row.tok = Math.max(0, row.tok + tok - e.tok);
      e.tok = tok;
      changed = true;
    }
    const lim = rule(e.id).lim;
    // prošlo jich víc, než limit dovoluje → pro tenhle účet neplatí
    if (row?.d === e.d && ((lim.day && row.req > lim.day * 1.1 + 2) || (lim.tokDay && row.tok > lim.tokDay * 1.2))) { if (learned[e.key]) learned[e.key] = row.req; else over[e.key] = true; changed = true; }
    if (changed) save();
  }
  /** Služba dotaz odmítla: do limitu se nepočítá; hlásí-li denní limit, zapamatuje si, kolik jich prošlo. */
  function refused(e, why = '') {
    if (!e) return;
    const row = days[e.key]; if (row?.d === e.d) { row.req = Math.max(0, row.req - 1); row.tok = Math.max(0, row.tok - e.tok); }
    recent.set(e.key, (recent.get(e.key) || []).filter((x) => x !== e));
    if (row?.d === e.d && DAILY.test(why) && !LIMITS.some(([re]) => re.test(e.id)) && row.req >= 5) learned[e.key] = row.req;
    save();
  }
  /**
   * Kolik modelu zbývá: { req, reqOf, tok, tokOf, until, wait, out, low, tight, learned } nebo null, když se limit neví.
   * wait = za kolik ms se uvolní minutový limit; out = tenhle dotaz už se nevejde; low = nezačínat s ním novou práci.
   */
  function left(ref, need = 0) {
    if (!on()) return null;
    const till = blockedTill(ref); if (till) return { req: 0, reqOf: rule(ref).lim.day || 1, tok: null, tokOf: null, until: till, wait: 0, out: true, learned: false, low: true, tight: true, pay: true };
    const { id, key, lim, known, learned: guess } = rule(ref); if (!known) return null;
    const t = clock(), row = dayRow(key, id, t), list = minuteList(key, t);
    const req = lim.day ? Math.max(0, lim.day - row.req) : null, tok = lim.tokDay ? Math.max(0, lim.tokDay - row.tok) : null;
    let wait = lim.minute && list.length >= lim.minute ? list[list.length - lim.minute].t + MIN - t : 0;
    const never = !!lim.tokMinute && need > lim.tokMinute; // delší než celý minutový příděl
    if (lim.tokMinute && !never) { let sum = need; for (let i = list.length - 1; i >= 0; i--) { sum += list[i].tok; if (sum > lim.tokMinute) { wait = Math.max(wait, list[i].t + MIN - t); break; } } }
    const spent = (req !== null && req < 1 && !guess) || (tok !== null && tok < need) || never;
    return { req, reqOf: lim.day || null, tok, tokOf: lim.tokDay || null, until: nextReset(id, t), wait, out: spent, learned: guess,
      low: spent || (req !== null && req < Math.max(4, Math.min(10, lim.day * 0.1))) || (tok !== null && tok < Math.max(4 * need, lim.tokDay * 0.1)),
      tight: !!((lim.day && lim.day <= 1000) || (lim.tokDay && lim.tokDay <= 2e6)) };
  }
  /** Hotový krok agenta: kolik dnes stál a kolik dotazů bylo navíc (místní den). */
  function step(rec) {
    const u = rec?.response?.usage; if (rec?.kind !== 'agent' || !u?.prompt_tokens) return;
    const n = new Date(clock()), d = `${n.getFullYear()}-${n.getMonth() + 1}-${n.getDate()}`;
    if (today?.d !== d) today = { d, steps: 0, tok: 0, cached: 0, extra: 0 };
    today.steps++; today.tok += u.prompt_tokens; today.cached += Math.min(u.prompt_tokens, u.prompt_tokens_details?.cached_tokens || 0);
    today.extra += (rec.runners || []).filter((r) => !r.won && !(r.status >= 400)).length; save();
  }
  /** Pro Využití: po poskytovatelích, co má známý denní limit; účet = jedno číslo, jinak součet modelů. */
  function view(refs) {
    const per = new Map(), seen = new Set();
    for (const ref of refs) {
      const { key, id } = rule(ref), l = left(ref); if (!l || seen.has(key) || (l.reqOf === null && l.tokOf === null)) continue;
      seen.add(key);
      const p = id.split('/')[0], r = per.get(p) || { req: null, reqOf: null, tok: null, tokOf: null, models: 0, until: l.until };
      for (const k of ['req', 'reqOf', 'tok', 'tokOf']) if (l[k] !== null) r[k] = (r[k] || 0) + l[k];
      r.models++; if (l.pay) r.pay = true; r.guess = r.guess || l.learned; per.set(p, r);
    }
    const n = new Date(clock()), d = `${n.getFullYear()}-${n.getMonth() + 1}-${n.getDate()}`;
    return { left: Object.fromEntries(per), today: today?.d === d ? { ...today } : null };
  }
  return { sent, done, refused, block, left, step, view, write };
}
module.exports = { createQuota, LIMITS, nextReset };
