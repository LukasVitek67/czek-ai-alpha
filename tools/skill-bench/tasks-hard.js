'use strict';
// Druhá sada těžkých úloh (uživatel 19. 12.: „zaměř se hlavně na web design, coding an app a reverse engineering“).
// Celé appky a stránky se zkouší skutečnými klávesami a myší (grade-web.js), zpětná analýza spuštěním (grade-more.js).
const fs = require('fs'), path = require('path');
const CODE = 'Reply with one fenced code block only. No imports, no libraries, plain JavaScript.';
const ASM = fs.readFileSync(path.join(__dirname, 'reverse-asm.txt'), 'utf8');
// pravda = výstup skutečně přeložené funkce (rustc 1.97 -O), ne přepisu do JS
const ASM_TRUTH = [["",0,2360493630],
["a",1,3106537565],
["Hello",0,1216997513],
["aabb(zz)CC",7,880779309],
["x(y(z)w)v",99,772704402],
["a\\)b",5,2923294123],
["(((",1234,2705963674],
[")a)",3,3683345303],
["Zkouska{stroje}~@`[",3735928559,3457413295],
["((a)b(c)d)ee\\",42,809591954],
["\\\\\\((q",4294967295,3794717135],
["reverse_engineering(is(fun)) AND hard",2026,1136495382]];

// ---- čtyři kontroly licenčního klíče; poslední dvě nejdou projít hádáním
const CHECKS = `const A="7KQ2MXW9RTB4HZC8NVF3PJD6YLG5SEUA",h=(s,m)=>{let r=m>>>0;for(const c of s){r=Math.imul(r^c.charCodeAt(0),0x9E3779B1);r^=r>>>13}return r>>>0};
const V=[
(n,k)=>/^\\d{4}-\\d{4}$/.test(k)&&(p=>{let a=h(n,1)%9973,s=0;for(let i=0;i<8;i++)s+=p[i]*(i%3+1);return+p.slice(0,4).join("")===a&&s%11===4})([...k.replace("-","")].map(Number)),
(n,k)=>{if(!/^[0-9A-F]{16}$/.test(k))return!1;let L=parseInt(k.slice(0,8),16)>>>0,R=parseInt(k.slice(8),16)>>>0,q=h(n,7);for(let i=0;i<12;i++){q=(Math.imul(q,69069)+i)>>>0;let t=(Math.imul(R,q|1)^R>>>7)+q>>>0;t=(t<<11|t>>>21)>>>0;[L,R]=[R,(L^t)>>>0]}return L===h(n,3)&&R===(h(n,5)^0xC0DEC0DE)>>>0},
(n,k)=>{if(k.length!==12)return!1;let d=[...k].map(c=>A.indexOf(c));if(d.some(x=>x<0))return!1;let x=[0,0,0,0].map((_,i)=>d[3*i]*1024+d[3*i+1]*32+d[3*i+2]),P=32749,s=i=>h(n+i,11)%P;if(x.some(v=>v>=P))return!1;
return[0,1,2,3].every(r=>x.reduce((a,v,c)=>(a+v*(((r+2)**(c+1)*7+r*c)%P))%P,0)===s(r))},
(n,k)=>{let m=/^([7KQ2MXW9RTB4HZC8NVF3PJD6YLG5SEUA]{4})-([0-9a-f]{6})$/.exec(k);if(!m)return!1;let a=h(m[1]+n,13),b=parseInt(m[2],16);return(a&0x3FFF)===0x1A5C&&Math.imul(b|0x1000000,a|1)>>>8===(h(n,17)>>>8)}
];`;
// ---- rámec senzorové sítě
const crc8 = (a) => a.reduce((c, b) => { c ^= b; for (let i = 0; i < 8; i++) c = c & 128 ? ((c << 1) ^ 0x2f) & 255 : (c << 1) & 255; return c; }, 0xff);
function frame(m) {
  const f = (m.battery << 3) | (m.alarm ? 4 : 0) | m.unit, z = (n) => (n << 1) ^ (n >> 31), v = (n) => { const o = []; n >>>= 0; do { o.push((n & 127) | (n > 127 ? 128 : 0)); n >>>= 7; } while (n); return o; };
  const u = [...m.name].map((c) => c.charCodeAt(0)), run = []; for (const s of m.samples.map((x, i, a) => z(i ? x - a[i - 1] : x))) { const l = run[run.length - 1]; if (l && l[1] === s && l[0] < 15) l[0]++; else run.push([1, s]); }
  const body = [f & 255, u.length, ...u.reverse(), m.samples.length, ...run.flatMap(([n, s]) => (n > 1 ? [0xf0 | n, ...v(s)] : s < 0xf0 && s < 128 ? [s] : [0xf0, ...v(s)]))];
  let k = (m.seq * 13 + 0x3d) & 255; const enc = body.map((b) => { const r = b ^ k; k = (k * 5 + b) & 255; return r; });
  const head = [0xaa, m.seq & 255, enc.length, ...enc]; return [...head, crc8(head.slice(1))];
}
const hex = (a) => a.map((x) => x.toString(16).padStart(2, '0')).join(' '), msg = (seq, name, battery, alarm, unit, samples) => ({ seq, name, battery, alarm, unit, samples });
const SEEN = [msg(0, '', 0, false, 0, []), msg(0, 'a', 0, false, 0, []), msg(1, 'a', 0, false, 0, []), msg(0, 'abc', 31, false, 0, []), msg(0, 'abc', 0, true, 2, []), msg(0, '', 0, false, 0, [1]), msg(0, '', 0, false, 0, [-1]), msg(0, '', 0, false, 0, [5, 6, 8, 5]), msg(0, '', 0, false, 0, [7, 7, 7, 7, 7]), msg(0, '', 0, false, 0, [100]), msg(2, 'kotel', 17, true, 1, [215, 216, 216, 217, -3, 900])];
const UNSEEN = [msg(3, 'pec', 9, false, 3, [1, 2, 3, 4, 5, 6]), msg(200, 'sklep', 30, true, 2, [-40, -41, -41, -41, 63, 64, -64, -65]), msg(17, 'x1', 1, false, 1, Array(40).fill(12)), msg(255, 'venku', 22, true, 0, [8000, -8000, 8000, 8000, 8060, 8120, 8180]), msg(90, 'Zed_07', 12, false, 2, [0, 0, 0, 1, 0, 120, 0, -119])];

const tasks = [
  { id: 'reverse-asm', skill: 'reverse', kind: 'js', fn: 'f', max: 8000, cases: ASM_TRUTH, prompt: `This is compiler output (x86-64, Intel syntax, System V calling convention) of a function uint32_t f(const uint8_t *p, uint32_t n, uint32_t seed). The source is lost.
\`\`\`
${ASM}\`\`\`
Write an exactly equivalent JavaScript function \`function f(bytes, seed)\`; bytes is an array of numbers 0–255 (n = bytes.length), the result an unsigned 32-bit number. It is compared with the real machine code on hidden inputs. Mind wrap-around, flags, byte-sized registers and unsigned comparisons. ${CODE}` },
  { id: 'reverse-keygen', skill: 'reverse', kind: 'js', fn: 'keygen', max: 10000, checks: CHECKS, prompt: `Four licence checks (a capture-the-flag exercise written for this test):
\`\`\`js
${CHECKS}
\`\`\`
Write \`function keygen(i, name)\` that returns a string key with V[i](name, key) === true for i = 0..3 and any name (ASCII, 1–30 characters). The whole call may take at most 1.5 s for i = 3 and 50 ms for the others. V and h are not available to your code: copy what you need. ${CODE}` },
  { id: 'reverse-proto', skill: 'reverse', kind: 'js', fn: 'encode', max: 9000, cases: UNSEEN.map((m) => [m, frame(m)]), prompt: `A sensor radio sends binary frames; the documentation is lost. Captured messages with the known content and the frame bytes (hex):
${SEEN.map((m) => JSON.stringify(m) + '\n  ' + hex(frame(m))).join('\n')}
What we know: battery is 0–31, unit 0–3, the last byte is a CRC-8 over everything after the first byte (polynomial 0x2f, not reflected, no final XOR, unknown initial value), the payload is scrambled with a running one-byte key that depends on seq and on the plain bytes sent so far, samples are compressed. Work out the format and write \`function encode(msg)\` that returns the frame as an array of byte values for any such message (names up to 20 ASCII characters, up to 60 samples in -32768..32767, seq 0–255). Tested on unseen messages. ${CODE}` },
  { id: 'code-sheet', skill: 'code', kind: 'js', fn: 'createSheet', max: 12000, prompt: `Write \`function createSheet()\`, the engine of a spreadsheet app. It returns {set, get, text, undo, redo, insertRow, deleteRow, copy}.
Cells are "A1".."ZZ999". set(ref, input): input is a string as typed by the user: "" clears, a number ("12", "-3.5", "1e3") is a number, "=…" a formula, "TRUE"/"FALSE" (any case) a boolean, a leading apostrophe forces text ("'12" is the text 12), anything else is text. get(ref) returns the value: number, string, boolean, null for an empty cell, or an error string. text(ref) returns the input as the user would see it in the formula bar (formulas with upper-case references and function names, otherwise exactly as typed; "" for empty).
Formulas: + - * / ^ (right associative; unary minus binds tighter than ^, so =-2^2 is 4), & joins text, comparisons = <> < <= > >= (text ignores case; number < text < boolean in ordering), postfix %, parentheses, "text" with "" as a quote, references with optional $ (A1, $A1, A$1, $A$1), ranges A1:B3, functions SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, IF (only the needed branch is evaluated), AND, OR, NOT, ROUND (halves away from zero, negative digits allowed), LEN, LEFT, MID, UPPER, CONCAT, IFERROR, VLOOKUP(value, range, column, exact) and SUMIF(range, criterion, sumrange) with criteria like ">5" or "abc". An empty cell is 0 in arithmetic and "" in text; numeric text works in arithmetic; text in a range is ignored by SUM.
Errors: "#DIV/0!", "#VALUE!" (text that is not a number in arithmetic), "#NAME?" (unknown function or word), "#REF!" (a reference that no longer exists), "#N/A" (VLOOKUP not found), "#CYCLE!" (every cell on a cycle or depending on one), "#ERROR!" (syntax error). Errors propagate; breaking a cycle repairs the cells.
insertRow(n) inserts an empty row before row n, deleteRow(n) removes row n; cells move and every formula is adjusted like in Excel (ranges grow and shrink, a reference to a deleted cell becomes #REF! in the text too). copy(from, to) copies the cell with relative references shifted and $ parts kept. undo() and redo() step over every change (set, insertRow, deleteRow, copy) and return true or false; a new change clears redo.
A chain of 5,000 cells each depending on the previous one must work and recalculating 20,000 formulas must take under a second. ${CODE}` },
  { id: 'code-app', skill: 'code', kind: 'html', max: 14000, prompt: `Build a complete task board app as one HTML file (inline CSS and JS, no external resources, UI in Czech). It is tested by real mouse and keyboard.
Three columns: elements [data-col="todo"], [data-col="doing"], [data-col="done"], each containing its cards; a card is a focusable element .card with data-id and its visible title in .title. Input #new + Enter adds a card to todo (empty or whitespace input does nothing) and clears the input. The text is parsed: "#word" = tag (several allowed), "!1".."!3" = priority, "^2026-12-24" = due date (an invalid date such as ^2026-02-30 stays in the title as text); these tokens are removed from the title, each tag is shown in a .tag element, the due date in .due as "24. 12. 2026". Titles are plain text, HTML in them is never interpreted.
Order inside a column: priority 1, 2, 3, none; then earlier due date first, without a date last; then order of creation.
Keyboard on a focused card: Up/Down move the focus inside the column, Left/Right to the nearest non-empty column (same position or the last card), Alt+Left / Alt+Right move the card to the neighbouring column and keep it focused, Delete deletes it and focuses the next card in the column (or the previous), Enter turns the title into an input.edit holding the full original text with tokens; Enter saves (and parses again), Escape cancels, both return focus to the card. Mouse: dragging a card by at least 5 px with the left button into another column moves it there (pointer or mouse events, not HTML5 drag and drop).
"doing" holds at most 3 cards: any move that would exceed it is refused and explained in #msg (role="status"). #count-todo, #count-doing, #count-done show the numbers of all cards in the columns.
#undo and #redo buttons and Ctrl+Z / Ctrl+Y (not while typing in a field) go through every change of data without limit, the buttons are disabled when there is nothing to do; a new change clears redo.
#filter: words separated by spaces must all match; "#tag" matches tags exactly, "!2" the priority, other words the title; case and diacritics are ignored; cards that do not match are hidden (display none) and skipped by the arrow keys; the filter does not change the counts.
The state survives reload (localStorage) and a second window with the same page shows every change immediately without reloading. Button #export writes the data as JSON into the textarea #json, #import reads it from there and replaces everything as one undoable change; invalid content changes nothing and explains itself in #msg.
Works at 360 px width without horizontal page scrolling. Reply with one fenced html block only.` },
  { id: 'web-shop', skill: 'web', kind: 'html', max: 14000, prompt: `Design and build a complete one-page website of the bakery "Kvásek" in Liberec as one HTML file (inline CSS and JS, no external resources, no images needed; Czech texts, lang="cs"). It must look like the work of a good designer and it is measured in a real browser.
Structure: <header> with the name and <nav> with 4 links to sections that exist on the page (their target is never covered by a sticky header), exactly one <h1>, heading levels without gaps, <main>, <footer>. Below 760 px the nav links are hidden behind the button #menu (aria-expanded, aria-controls; Escape closes the menu and returns focus to the button; choosing a link closes it); from 760 px up #menu is not displayed.
Products: section #products with 8 .product elements: Žitný chléb 89, Pšeničný chléb 75, Bageta 32.5, Rohlík 6.9, Loupák 18, Koláč tvarohový 38, Větrník 49, Medovník 65 (CZK); each shows the name, the price like "32,50 Kč" / "89 Kč" and a button.add whose accessible name contains the product name.
Cart: button #cartbtn with the number of pieces in .num; it opens #cart (role="dialog", aria-modal, labelled). While open: focus is inside, Tab and Shift+Tab stay inside, Escape and a click beside it close it, focus returns to #cartbtn, the page behind does not scroll. Every product once as .line with .qty and buttons .minus and .plus (minus at 1 removes the line). #total is the sum; #delivery says how much is missing to free delivery from 500 Kč ("Do dopravy zdarma zbývá 123,50 Kč") or "Doprava zdarma". The cart survives reload.
Order form #order: #name, #email, #zip (Czech postcode, accepts "46001" and "460 01"), #date (type="date", not in the past, not a Monday: closed). Submitting with mistakes shows a message next to each wrong field, linked with aria-describedby, sets aria-invalid="true", focuses the first wrong field and keeps what was typed; correcting a field removes its message at the latest on blur. A correct order shows a message in #done (role="status") containing the total and empties the cart; an empty cart cannot be ordered. Every field has a visible label and the right autocomplete.
Measured at 320, 390, 768, 1280 and 1920 px: no horizontal scrolling, no text cut or overlapping, text contrast at least 4.5:1, body text at least 16 px, lines of text at most 80 characters long, tap targets at least 44 px high on phones, content not stretched over the whole 1920 px, products in at least 3 columns at 1280 and 1–2 at 390, at most 6 font sizes, 3 weights, 2 corner radii and one accent colour besides neutrals, no gradients, visible :focus-visible, transitions off with prefers-reduced-motion. Reply with one fenced html block only.` },
];
module.exports = { tasks, CHECKS, frame, SEEN, UNSEEN };
