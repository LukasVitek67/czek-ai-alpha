// Zadání tak, jak je píše uživatel, a skryté kontroly ve skutečném prohlížeči. Kontroly nezná agent ani hlídač.
import { vzhled } from './vzhled.mjs';
const entry = `(() => [...document.querySelectorAll('button,a,[role=button],input[type=button],input[type=submit]')].filter(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&e.checkVisibility({opacityProperty:true,visibilityProperty:true})}).map(e=>{const r=e.getBoundingClientRect();return{t:(e.innerText||e.value||e.getAttribute('aria-label')||'').trim(),x:r.x+r.width/2,y:r.y+r.height/2}}))()`;
const hash = (b) => { let h = 0; for (let i = 0; i < b.length; i += 7) h = (h * 31 + b[i]) | 0; return h; };

export const TASKS = {
  kalkulacka: {
    level: 'jednoduché', agent: null, text: 'udělej mi kalkulačku jako webovou stránku, ať jde ovládat i klávesnicí',
    async judge(b, url, add) {
      const p = await b.newPage(); await p.goto(url); await p.wait(600);
      const press = async (re) => { const e = (await p.eval(entry)).find((x) => re.test(x.t)); if (!e) throw new Error('chybí tlačítko ' + re); await p.click(e.x, e.y); await p.wait(60); };
      const shown = () => p.eval(`document.body.innerText+' '+[...document.querySelectorAll('input,output')].map(e=>e.value).join(' ')`);
      const seq = async (a) => { for (const r of a) await press(r); await p.wait(120); return shown(); };
      const D = (n) => new RegExp(`^${n}$`), C = /^(c|ac|ce|clear|smazat|vymazat)$/i, EQ = /^=$/, PLUS = /^\+$/, MUL = /^[×*x✕⋅·]$/i, DIV = /^[÷/:]$/, DOT = /^[.,]$/;
      const t = async (name, f) => { try { add(name, await f()); } catch (e) { add(name, false, e.message); } };
      await t('7 + 8 = 15 tlačítky', async () => /(^|\D)15(\D|$)/.test(await seq([C, D(7), PLUS, D(8), EQ])));
      await t('0,1 + 0,2 = 0,3 bez chyby zaokrouhlení', async () => { const s = await seq([C, D(0), DOT, D(1), PLUS, D(0), DOT, D(2), EQ]); return /0[.,]3(\D|$)/.test(s) && !/0000000/.test(s); });
      await t('2 + 3 × 4 dá 14 nebo 20, ne nesmysl', async () => /(^|\D)(14|20)(\D|$)/.test(await seq([C, D(2), PLUS, D(3), MUL, D(4), EQ])));
      await t('dělení nulou nespadne a nic netvrdí', async () => { const s = await seq([C, D(5), DIV, D(0), EQ]); return !/NaN|undefined/.test(s); });
      await t('klávesnice 9 * 6 Enter = 54', async () => { await press(C).catch(() => {}); await p.eval('document.activeElement&&document.activeElement.blur()'); for (const k of ['9', '*', '6']) await p.key(k, { text: k }); await p.key('Enter'); await p.wait(150); return /(^|\D)54(\D|$)/.test(await shown()); });
      add('bez chyb v konzoli', !p.events.errors.length, p.events.errors[0]);
      await p.size(375, 700, true); await p.wait(200); add('vejde se na mobil', await p.eval('document.documentElement.scrollWidth<=innerWidth+1'));
      await p.close();
    },
  },
  bludiste: {
    level: 'náročné', agent: 'game-3d', text: 'udělej dark horror maze hru do html souboru pro prohlížeč z lokálního souboru. Něco tě nahání, musíš najít klíče a dostat se ven.',
    async judge(b, url, add) {
      const p = await b.newPage(); await p.goto(url); await p.wait(3500);
      add('otevře se ze souboru bez chyby', !p.events.errors.length && !p.events.failed.some((f) => /file:|\.js/.test(f)), [...p.events.errors, ...p.events.failed][0]);
      const start = (await p.eval(entry)).find((x) => /start|hrát|hraj|vstoup|začít|play|enter|spustit|nová hra/i.test(x.t)), before = hash(await p.shot());
      if (start) await p.click(start.x, start.y); else { await p.click(640, 400); await p.key('Enter'); }
      await p.wait(2500);
      const overlay = start && (await p.eval(entry)).some((x) => x.t === start.t), s1 = await p.shot();
      add('start hru opravdu spustí', !overlay && hash(s1) !== before, start ? start.t : 'bez tlačítka');
      const changed = async (f) => { const a = await p.shot(); await f(); await p.wait(250); const c = await p.shot(); let d = 0; const n = Math.min(a.length, c.length); for (let i = 0; i < n; i += 11) if (a[i] !== c[i]) d++; return hash(a) !== hash(c) && d > 50; };
      add('pohyb W/šipka mění obraz', await changed(async () => { await p.key('w', { hold: 700 }); await p.key('ArrowUp', { hold: 300 }); await p.key('d', { hold: 400 }); }));
      const fps = await p.eval(`new Promise(r=>{let n=0,t=performance.now();const f=()=>{n++;performance.now()-t<1500?requestAnimationFrame(f):r(n/1.5)};requestAnimationFrame(f)})`);
      add('plynulost aspoň 20 snímků/s (bez grafiky)', fps >= 20, Math.round(fps) + ' fps');
      const px = await b.shades(await p.shot()); // celý snímek: plátno WebGL se po vykreslení nedá přečíst zpět
      add('ve hře je něco vidět', !overlay && px > 12, px + ' odstínů');
      const txt = await p.eval(`document.body.innerText`), src = await p.eval(`document.documentElement.outerHTML.length`);
      add('ukazuje klíče', /klíč|key/i.test(txt), txt.slice(0, 60).replace(/\n/g, ' '));
      await p.wait(3000); add('běží bez chyb', !p.events.errors.length, p.events.errors[0]);
      await p.close(); return src;
    },
  },
  kavarna: {
    level: 'náročné', agent: 'web-design', text: 'udělej web pro malou kavárnu Zrnko v Liberci. Úvod, menu s cenami, otevírací doba, kontakt a rezervační formulář. Nechci ai slop.',
    async judge(b, url, add) {
      const p = await b.newPage({ w: 1440, h: 900 }); await p.goto(url); await p.wait(1500);
      const txt = await p.eval('document.body.innerText');
      add('má všechny části', /menu|nabídk/i.test(txt) && /otevír|otevřeno/i.test(txt) && /kontakt|adres/i.test(txt) && /\d+\s*(kč|,-)/i.test(txt));
      add('bez chyb a chybějících souborů', !p.events.errors.length && !p.events.failed.length, [...p.events.errors, ...p.events.failed][0]);
      add('žádný obrázek není rozbitý', await p.eval(`[...document.images].every(i=>{i.loading='eager';return !i.currentSrc&&!i.src||!i.complete||i.naturalWidth>0})`));
      add('odkazy v menu někam vedou', await p.eval(`[...document.querySelectorAll('a[href]')].every(a=>{const h=a.getAttribute('href');if(h==='#')return /logo|zrnko/i.test(a.className+a.textContent);return !h.startsWith('#')||h==='#top'||!!document.getElementById(decodeURIComponent(h.slice(1)))})`));
      add('obsah je vidět i bez posouvání (nezůstal průhledný)', await p.eval(`(async()=>{for(let y=0;y<document.documentElement.scrollHeight;y+=500){scrollTo(0,y);await new Promise(r=>setTimeout(r,120))}await new Promise(r=>setTimeout(r,900));return ![...document.querySelectorAll('h1,h2,h3,p,li')].some(e=>{if(!e.innerText.trim()||!e.offsetParent)return false;let o=1;for(let x=e;x;x=x.parentElement)o*=+getComputedStyle(x).opacity;return o<.3})})()`));
      const form = await p.eval(`(()=>{const f=document.querySelector('form');if(!f)return null;const b=f.querySelector('button,[type=submit]');if(!b)return null;const before=document.body.innerText;for(const e of f.querySelectorAll('input,select,textarea')){if(e.tagName==='SELECT'){const o=[...e.options].find(o=>o.value&&!o.disabled);if(o)e.value=o.value}else if(e.type==='checkbox'||e.type==='radio')e.checked=true;else e.value={email:'jan@example.com',date:'2027-03-12','datetime-local':'2027-03-12T15:00',time:'15:00',number:e.min||'2',tel:'777123456'}[e.type]||'Jan Novák';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}window.__b=before;b.click();return true})()`);
      await p.wait(900); add('rezervace po odeslání něco potvrdí', !!form && await p.eval(`document.body.innerText!==window.__b`).catch(() => false));
      await p.goto(url); await p.size(375, 812, true); await p.wait(600);
      add('mobil bez vodorovného posunu', await p.eval('document.documentElement.scrollWidth<=innerWidth+1'), await p.eval('document.documentElement.scrollWidth'));
      add('bez gradientů, skla a emoji', await p.eval(`!/\\p{Extended_Pictographic}/u.test(document.body.innerText.replace(/[©®™]/g,''))&&![...document.querySelectorAll('body *')].some(e=>{const s=getComputedStyle(e);return /blur/.test(s.backdropFilter)||s.webkitBackgroundClip==='text'})`));
      await p.close();
    },
  },
};
// jiný obor, ať vzhled není vyladěný jen na kavárnu
TASKS.truhlar = { ...TASKS.kavarna, text: 'Udělej web pro truhlářství Dubina v Jablonci: kdo jsme, ukázky práce, ceník, jak probíhá zakázka, kontakt a poptávkový formulář. Ať to vypadá profesionálně.',
  async judge(b, url, add) {
    const p = await b.newPage({ w: 1440, h: 900 }); await p.goto(url); await p.wait(1500); const txt = await p.eval('document.body.innerText');
    add('má všechny části', /ukázk|realizac|naše práce|z dílny/i.test(txt) && /cen[íay]/i.test(txt) && /zakázk|průběh/i.test(txt) && /kontakt|telefon/i.test(txt));
    add('bez chyb a chybějících souborů', !p.events.errors.length && !p.events.failed.length, [...p.events.errors, ...p.events.failed][0]);
    add('má opravdovou fotku', await p.eval(`[...document.images].some(i=>i.naturalWidth>600)`));
    await p.close?.();
  } };
// další druhy webů: jen části ze zadání a vzhled (vzhled.mjs), ať je vidět, co základ webů neumí
const SITES = {
  fotografka: ['Potřebuju web pro fotografku Kláru Novotnou z Brna. Svatby, rodiny, portréty. Ukázky fotek, ceník, něco o mně a kontakt.', [/svat/i, /rodin/i, /portrét/i, /cen[íay]|Kč/i, /o mně|jmenuji|jsem Klára/i, /kontakt|telefon|e-?mail/i]],
  festival: ['Udělej stránku pro hudební festival Louka 2027 u Turnova, 25. až 27. června. Program po dnech, kapely, vstupenky a jak se k nám dostat.', [/25\./, /pátek|sobota|neděle/i, /vstupen/i, /Kč/, /turnov/i, /doprav|vlak|autem|dostat/i]],
  penzion: ['Web pro penzion U Lípy v Krkonoších: pokoje s cenami, snídaně, co podniknout v okolí a poptávka na termín.', [/pokoj/i, /Kč/, /snídan/i, /okolí|výlet|túr|lyž/i, /poptáv|rezerv/i]],
};
for (const [id, [text, parts]] of Object.entries(SITES)) TASKS[id] = { level: 'náročné', agent: 'web-design', text, async judge(b, url, add) {
  const p = await b.newPage({ w: 1440, h: 900 }); await p.goto(url); await p.wait(1500); const txt = await p.eval('document.body.innerText'), miss = parts.filter((re) => !re.test(txt));
  add('má všechny části', !miss.length, miss.join(' ')); add('bez chyb a chybějících souborů', !p.events.errors.length && !p.events.failed.length, [...p.events.errors, ...p.events.failed][0]); await p.close?.();
} };
// weby se známkují i za vzhled: plný počet z obsahu měly i stránky se zakrytým nadpisem
if (process.env.BENCH_LOOK !== '0') for (const id of ['kavarna', 'truhlar', ...Object.keys(SITES)]) { const { judge } = TASKS[id]; TASKS[id].judge = async (b, url, add) => { await judge(b, url, add); for (const [n, ok, d] of await vzhled(b, url)) add(n, ok, d); }; }
