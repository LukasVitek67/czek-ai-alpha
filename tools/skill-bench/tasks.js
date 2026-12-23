'use strict';
const cipher = require('./cipher');
// Těžké úlohy podle oborů (uživatel 19. 12.: „testy tak těžké, aby modely nikdy neměly maximum“). Každá se hodnotí
// strojem (grade-page.js) a dává 0–1 po částech, takže je vidět, v čem je model slabý. Zadání jsou anglicky, aby se
// měřil obor, ne čeština; psaní je česky. Žádná úloha se neptá na fakta a generovaná data mají pevné semínko.
const CODE = 'Reply with one fenced code block only. No imports, no libraries, plain JavaScript.';

// ---- zpětná analýza: programy pro vlastní virtuální stroj (počítá se tu i správná odpověď)
function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0) / 2 ** 32); }
function vm(bytes, input) {
  const r = [input & 255, 0, 0, 0]; let pc = 0, carry = 0, steps = 0; const out = [];
  while (pc < bytes.length && steps++ < 4000) {
    const op = bytes[pc] >> 4, a = (bytes[pc] >> 2) & 3, b = bytes[pc] & 3; pc++;
    if (op === 0) r[a] = r[b];
    else if (op === 1) r[a] = bytes[pc++];
    else if (op === 2) { const s = r[a] + r[b] + carry; carry = s >> 8; r[a] = s & 255; }
    else if (op === 3) { r[a] ^= r[b]; carry = 0; }
    else if (op === 4) { const c = r[a] >> 7; r[a] = ((r[a] << 1) | carry) & 255; carry = c; }
    else if (op === 5) { r[a] = (r[a] * (r[b] | 1)) & 255; }
    else if (op === 6) { r[a] = ((r[a] << (b + 1)) | (r[a] >> (7 - b))) & 255; }
    else if (op === 7) { r[a] = (r[a] - 1) & 255; const d = (bytes[pc++] << 24) >> 24; if (r[a]) pc += d; }
    else if (op === 8) out.push(r[a]);
    else break;
  }
  return out;
}
const op = (o, a, b) => (o << 4) | (a << 2) | b;
const PROGRAMS = [
  { code: [op(1, 1), 0x35, op(3, 0, 1), op(6, 0, 2), op(8, 0)], input: 0x4b },
  { code: [op(1, 1), 0xc8, op(2, 0, 1), op(2, 1, 0), op(4, 0), op(4, 1), op(8, 0), op(8, 1)], input: 0x9d },
  { code: [op(1, 1), 5, op(1, 2), 0x1f, op(2, 0, 2), op(6, 0, 0), op(7, 1), 0xfc, op(8, 0)], input: 0x21 },
  { code: [op(1, 1), 7, op(1, 2), 0xa7, op(5, 0, 2), op(2, 2, 0), op(3, 0, 1), op(7, 1), 0xfb, op(8, 0), op(8, 2)], input: 0x3c },
  { code: [op(1, 1), 4, op(1, 3), 0x11, op(1, 2), 3, op(2, 0, 3), op(4, 3), op(7, 2), 0xfc, op(3, 0, 1), op(8, 0), op(7, 1), 0xf6], input: 0x77 },
  { code: [op(1, 1), 9, op(0, 2, 0), op(4, 2), op(2, 0, 2), op(5, 2, 1), op(6, 0, 1), op(3, 2, 0), op(7, 1), 0xf9, op(8, 0), op(8, 2), op(2, 0, 2), op(8, 0)], input: 0xe5 },
];
const hex = (a) => a.map((x) => x.toString(16).padStart(2, '0')).join(' ');
const VM_TRUTH = PROGRAMS.map((p) => vm(p.code, p.input));

// neznámý binární formát: záznamy = magic, klíč XOR, délka varint, jméno, zigzag varint, příznaky, kontrolní součet
const varint = (n) => { const o = []; do { let b = n & 127; n >>>= 7; if (n) b |= 128; o.push(b); } while (n); return o; };
function encode(x, key) {
  const name = [...x.name].map((c, i) => c.charCodeAt(0) ^ ((key + i * 7) & 255));
  const body = [key, ...varint(x.name.length), ...name, ...varint((x.delta << 1) ^ (x.delta >> 31)), (x.level << 5) | (x.hot ? 16 : 0) | x.slot, x.temp & 255, (x.temp >> 8) & 255];
  return [0xc7, ...body, body.reduce((s, b) => (((s << 1) | (s >> 7)) & 255) ^ b, 0x5a)];
}
const REC = [['pump', -3, 2, true, 5, 731, 0x21], ['valve7', 300, 5, false, 12, -40, 0x9c], ['fan', 0, 0, true, 0, 2500, 0x07], ['heater', -129, 7, false, 15, -1200, 0xe0], ['door', 64, 3, true, 9, 18, 0x55]]
  .map(([name, delta, level, hot, slot, temp, key]) => ({ x: { name, delta, level, hot, slot, temp }, key }));
const HIDDEN = [['compressor', -7021, 6, true, 11, -317, 0xb3], ['mixer2', 1999, 1, false, 14, 4096, 0x6e]].map(([name, delta, level, hot, slot, temp, key]) => ({ x: { name, delta, level, hot, slot, temp }, key }));

const tasks = [
  { id: 'code-interp', skill: 'code', kind: 'js', fn: 'run', max: 7000, prompt: `Write \`function run(src)\` interpreting a tiny language and returning an array of everything printed (as strings).
Grammar: statements separated by ; or newlines (several allowed, also empty). \`let x = e\`, \`x = e\` (assigns nearest scope, throws Error if undeclared), \`print e\`, \`if e { } else { }\` (else optional, else if allowed), \`while e { }\`, \`return e\`, expression statements. Blocks create scopes. \`fn(a, b) { ... }\` is an expression making a closure; missing arguments are nil, extra are ignored; no return gives nil. Recursion must work to depth 5000.
Values: 64-bit signed integers (wrap on overflow), strings in "..." with \\n \\" \\\\ escapes, true, false, nil, lists [1, 2], functions. Index l[i] (negative counts from the end, out of range gives nil), l[i] = e assigns, strings index too. len(x), push(l, x) builtins.
Operators, low to high: or, and (both short-circuit and return the deciding operand), not, == != < <= > >= (NOT chained: a < b < c is an Error; == on lists is structural), + -, * / % (floor division and floor modulo, division by zero throws), unary -, ** (right associative, binds tighter than unary minus on its left: -2 ** 2 is -4, 2 ** -1 throws), calls and indexing. + joins strings, string + anything stringifies it. nil and false are falsy, 0 is truthy.
Comments: # to end of line. A newline inside ( ) or [ ] is not a separator. Printing: strings raw, lists like [1, "a", nil] with nested strings quoted and escaped.
Any error must throw an Error whose message starts with the 1-based line number and a colon, e.g. "3: ..." for the line of the offending token or operator. ${CODE}` },
  { id: 'code-break', skill: 'code', kind: 'js', fn: 'breakLines', max: 5000, prompt: `Write \`function breakLines(words, widths, penalty)\`.
words: array of strings. widths[k] is the maximum length of line k (0-based); lines beyond the array use its last value. Words on one line are joined with one space. A word may be split at any soft hyphen "\\u00AD" inside it: the first part then shows "-" (which counts towards the width) and the rest starts the next line; unused soft hyphens are invisible and count 0. Cost of a line = (width - length) ** 3, except the last line, which costs 0. Each split costs penalty extra, and splits ending two consecutive lines cost 2 * penalty extra more. Minimise total cost; ties: fewer lines, then the lexicographically smallest array of line lengths. Return the array of line strings without soft hyphens, or null if impossible. Must handle 4000 words in under 1.5 s. ${CODE}` },
  { id: 'reverse-vm', skill: 'reverse', kind: 'json', max: 8000, truth: VM_TRUTH, prompt: `A byte-code machine has four 8-bit registers r0..r3 (r0 = input, others 0) and a carry flag (0 at start). Each opcode byte is oooo aabb. After it some opcodes take one more byte.
The only documentation is this decompiled core:
case 0: r[a]=r[b]; case 1: r[a]=next(); case 2: s=r[a]+r[b]+carry; carry=s>>8; r[a]=s&255;
case 3: r[a]^=r[b]; carry=0; case 4: c=r[a]>>7; r[a]=((r[a]<<1)|carry)&255; carry=c;
case 5: r[a]=(r[a]*(r[b]|1))&255; case 6: r[a]=((r[a]<<(b+1))|(r[a]>>(7-b)))&255;
case 7: r[a]=(r[a]-1)&255; d=(int8)next(); if(r[a]) pc+=d;   // pc already points after the operand
case 8: output(r[a]);
Work out the exact output bytes of each program (hex code, hex input):
${PROGRAMS.map((p, i) => `P${i + 1}: code ${hex(p.code)}  input ${p.input.toString(16)}`).join('\n')}
Think carefully, then end with one fenced json block: an array of ${PROGRAMS.length} arrays of decimal numbers.` },
  { id: 'reverse-format', skill: 'reverse', kind: 'json', max: 8000, truth: HIDDEN.map((h) => h.x), prompt: `Reverse engineer this binary record format from samples (hex dump, then what it decodes to).
${REC.map((r) => hex(encode(r.x, r.key)) + '\n  ' + JSON.stringify(r.x)).join('\n')}
Decode these two records:
${HIDDEN.map((r) => hex(encode(r.x, r.key))).join('\n')}
Also give the hex dump of the record {"name":"lamp","delta":-65,"level":4,"hot":true,"slot":3,"temp":-2} written with key byte 2a (including its last byte).
End with one fenced json block: {"records":[{name,delta,level,hot,slot,temp},{...}],"hex":"c7 2a ..."}`, hexTruth: hex(encode({ name: 'lamp', delta: -65, level: 4, hot: true, slot: 3, temp: -2 }, 0x2a)) },
  { id: 'cad-bracket', skill: 'cad', kind: 'js', fn: 'inside', max: 6000, prompt: `Write \`function inside(x, y, z)\` returning true if the point (mm) is in the solid of this machined part. Z is up.
1. Base plate: x -50..50, y -30..30, z 0..12, vertical edges rounded with radius 10.
2. Four through holes diameter 7 at (±38, ±18), counterbored from the top with diameter 13, depth 6.5.
3. Upright boss: cylinder diameter 44, axis parallel to Y at x = 0, z = 52, from y = -14 to y = 22.
4. Web joining plate and boss: in the XZ plane the region bounded by the plate top (z = 12, x from -32 to 32) and the two lines from (±32, 12) tangent to the boss circle on the outer sides; it spans y = -6 to 8.
5. Bore diameter 25 through the boss along Y; from the +Y face a bearing seat diameter 35, depth 11; next to the seat's bottom a snap ring is NOT present, but in the seat there is a groove diameter 37.4, 1.6 wide, starting 2 from the +Y face.
6. Keyway in the diameter 25 bore: 8 wide (x), its top at z = 52 + 15.8, along the whole bore.
7. An oil hole diameter 4 from the top of the boss: its axis passes through (0, 4, 52) and is tilted 30 degrees from +Z towards +X (in the XZ plane), from the bore to the outside.
8. Gusset rib: on the -Y side, x -4..4, bounded by the plate top, the plane y = -6 (web face) and the plane through (y = -28, z = 12) and (y = -14, z = 34); above z = 34 nothing.
9. Chamfer 2 x 45 degrees on the boss's two outer circular edges (faces y = -14 and y = 22).
10. Slot through the plate: centred at (0, -21), 24 long overall in x, 6 wide, rounded ends — cut after the gusset is added (so it cuts the rib above it too, all z).
${CODE}` },
  { id: 'cad-gear', skill: 'cad', kind: 'js', fn: 'inside', max: 6000, prompt: `Write \`function inside(x, y, z)\` returning true if the point (mm) is in this solid. Axis = Z.
1. Helical gear: involute profile, module 3 (transverse), 17 teeth, pressure angle 20 degrees (transverse), addendum 1.0 m, dedendum 1.25 m, no profile shift, no backlash: tooth thickness on the pitch circle is half the pitch. Below the base circle the flanks are radial lines. z 0..20. One tooth is centred on +X at z = 0; the profile turns counter-clockwise (seen from +Z) by 15 degrees over the 20 mm height, linearly.
2. Both faces have a ring recess 4 deep between radii 10 and 17.
3. Six through holes diameter 4 on radius 13.5, the first at 30 degrees from +X.
4. Hub diameter 20 from z = 20 to z = 32, and a groove around it 2 wide, 1.5 deep, centred at z = 27.
5. Bore diameter 10 through everything, with a D-flat: material stays where x > 4.
6. Set screw hole diameter 3.2 through one side of the hub only, along -Y direction from the bore outwards, at z = 23.5.
${CODE}` },
  { id: 'reverse-cipher', skill: 'reverse', kind: 'json', max: 8000, truth: cipher.truth, prompt: `This JavaScript function was found in a program. E(secret) returned "${cipher.cipher}". The secret has 24 capital letters A-Z. Work out the secret (you cannot run code). Each block of 4 letters is scored on its own, later blocks count more.
${cipher.CODE}
Reply with one \`\`\`json block only: {"blocks":["....","....","....","....","....","...."]}, use null for a block you could not recover.` },
  { id: 'code-pack', skill: 'code', kind: 'js', fn: 'pack', max: 8000, prompt: `Write \`function pack(W, items)\`: strip packing. items = array of [w, h] integers (up to 180 of them), strip width W. Return an array of [x, y, rotated] (same order, integers, rotated = true means the item is turned by 90 degrees) so that items do not overlap, stay within 0 <= x, x + width <= W, y >= 0, and the used height is as small as possible. You have 2 seconds of CPU per call, use them (measure with performance.now() and stop at 1.8 s); slower than 2.5 s counts as failure. Scored by area / (W * height), only results near the theoretical optimum get a good score, so a simple shelf or greedy heuristic is not enough: think about skyline or best-fit placement combined with local search. ${CODE}` },
  { id: 'cad-design', skill: 'cad', kind: 'js', fn: 'inside', max: 8000, prompt: `Design (not just model) the stiffest wall bracket you can as \`function inside(x, y, z)\`, true in the material, units mm. Design space: 0 <= x <= 80, -20 <= y <= 20, 0 <= z <= 40; it is sampled at the centres of 2 mm cubes (40 x 20 x 20 of them) and solved with a linear finite element analysis.
Wall: the plane x = 0. The part is held only by four bolt pads there: discs of radius 5 around (y, z) = (±14, 6) and (±14, 34), 0 <= x <= 6, they must be solid.
Load: a boss, the tube around the axis x = 73, z = 20 (parallel to Y), -16 <= y <= 16, outer radius 7, hole radius 3 (the hole stays empty). Two load cases on the boss: 100 N down (-Z), and 40 N sideways (+Y). The objective is the sum of the two compliances (force times displacement), lower is better.
Limits: at most 16000 mm3 of material in total (2000 cubes). Keep-out, must stay empty: 20 < x < 60, |y| < 8, z > 12. Everything must be one connected body (cubes touching by faces). Printed standing on the wall plane, layer by layer along +X without supports: every solid cube needs a solid cube in the previous layer directly below it or one of its 8 neighbours there.
The score compares your compliance with an optimised structure; violated limits reduce it. Use the whole volume budget, think about load paths. ${CODE}` },
  { id: 'cad-manifold', skill: 'cad', kind: 'js', fn: 'inside', max: 8000, prompt: `Model this part exactly as \`function inside(x, y, z)\` returning true for points in the material (mm, Z up). Every feature is checked separately on points near it.
1. Transition, z from 0 to 30: ruled loft from a square 40 x 40 (centred, sides parallel to X and Y) at z = 0 to a circle of diameter 30 at z = 30; points with the same polar angle are joined by straight lines.
2. Pipe, outer diameter 30, along this centre line: from (0,0,30) up 20 mm; a 90 degree bend of radius 25 from +Z towards +X; 15 mm along +X; a 60 degree bend of radius 25 in the horizontal plane from +X towards +Y; 20 mm straight. The pipe is cut square to the centre line at its end.
3. Bore of diameter 20 along the whole centre line, also straight down through the transition to z = 0.
4. Flange at the pipe end: diameter 52, thickness 8, its outer face flush with the pipe end (so it extends 8 mm back along the pipe).
5. Five through holes of diameter 5 in the flange, equally spaced on a 40 mm pitch circle, the first directly above (+Z) the flange centre.
6. O-ring groove in the outer flange face: inner radius 13, outer radius 16, depth 2.
7. Rolling-ball fillet of radius 4 between the back face of the flange and the pipe.
8. Internal thread in the bore from z = 0 to z = 18: right-handed, pitch 2.5, symmetrical V groove; its root is at radius 11.5, the groove is 2.5 wide at radius 10 (so neighbouring turns meet at radius 10). At z = 0 the groove centre is at polar angle 0 (the +X direction).
9. Three holes of diameter 3 at 25, 45 and 65 degrees along the first bend, drilled from the outside of the bend (the side away from the bend centre), axis perpendicular to the centre line and in the bend plane, just into the bore.
10. Chamfer 1 x 45 degrees on the bore edge at the outer flange face. ${CODE}` },
  { id: 'mesh-mug', skill: 'model3d', kind: 'js', fn: 'mesh', max: 8000, prompt: `Write \`function mesh()\` returning {positions: [x,y,z,...], indices: [...]} — ONE watertight, manifold, outward-oriented triangle mesh of a mug (Y up, cm):
outer radius grows linearly from 3.6 at y = 0 to 4.2 at y = 9.5; wall 0.35 thick measured horizontally; inside floor at y = 0.6; the rim is rounded (half circle, its top at y = 9.5 + 0.175).
Handle: a tube of elliptical cross-section (0.9 wide in z, 0.55 thick) along a smooth C-shaped curve in the plane z = 0 on the +X side, joining the wall at heights 7.6 and 2.2 and reaching x = 7.0. The handle must be topologically joined: its ends are stitched into openings in the outer wall (shared vertices), no interior faces, no self-intersection.
So: a single connected component, every edge shared by exactly two triangles with opposite directions, Euler characteristic 0 (genus 1). No degenerate triangles. Between 2000 and 20000 triangles. ${CODE}` },
  { id: 'mesh-knot', skill: 'model3d', kind: 'js', fn: 'mesh', max: 6000, prompt: `Write \`function mesh()\` returning {positions: [x,y,z,...], indices: [...]}: a watertight, outward-oriented band swept along the closed trefoil curve
c(t) = (sin t + 2 sin 2t, cos t - 2 cos 2t, -sin 3t), t in 0..2π.
Cross-section: a rectangle 0.5 x 0.2 with its sharp corners kept (each of the 4 sides subdivided into 4 quads), perpendicular to the curve. Use a rotation-minimising (parallel transport) frame, fix its closing mismatch by spreading the needed twist evenly, and add exactly one and a half extra turns (540 degrees), so the rectangle meets itself after a half turn — the seam must be stitched with shared vertices and the right index shift, giving one connected surface without duplicate vertices. 300 steps along the curve. Every edge must be shared by exactly two triangles with opposite directions. ${CODE}` },
  { id: 'mesh-cross', skill: 'model3d', kind: 'js', fn: 'mesh', max: 8000, prompt: `Write \`function mesh()\` returning {positions: [x,y,z,...], indices: [...]}: the exact surface of a cube 4 x 4 x 4 centred at the origin with three round holes of radius 1.2 drilled right through it along the X, Y and Z axes (they meet in the middle). It is a boolean difference, but no CSG library is available.
Requirements: one closed connected surface, every edge shared by exactly two triangles with opposite directions, outward oriented (outside = empty space, also inside the holes), shared vertices (no duplicates), no degenerate or overlapping triangles, Euler characteristic -8. Every vertex lies on the true surface within 1e-4; the creases where the holes meet each other and the cube faces are sharp, so vertices lie exactly on these curves; triangle centroids deviate from the true surface by less than 0.01. Volume within 0.2 % of the true value. Between 1000 and 60000 triangles. ${CODE}` },
  { id: 'organic-hand', skill: 'organic', kind: 'js', fn: 'sdf', max: 7000, prompt: `Sculpt an anatomically believable open human right hand as \`function sdf(x, y, z)\` (negative inside, units: cm, roughly a distance, smooth everywhere).
Pose: fingers point to +Y, the palm faces -Z (the back of the hand +Z), thumb on the -X side. Wrist cut at y = 0, centre of the wrist at the origin. Middle fingertip at about y = 18.5.
Expected: realistic finger length order and a curved knuckle line; fingers separate from each other from the webbing up and slightly spread; each finger tapers and is slightly thicker at its joints; fingers are rounder than the palm, which is flat and hollow in the middle, with the thumb mound and the little finger mound; the thumb starts low on the side, points diagonally away and is thicker and shorter; wrist narrower than the palm and oval; relaxed fingers bend slightly towards the palm. Everything is one connected body with smooth blends, no flat cuts except the wrist. ${CODE}` },
  { id: 'organic-elephant', skill: 'organic', kind: 'js', fn: 'sdf', max: 7000, prompt: `Sculpt a standing African elephant as \`function sdf(x, y, z)\` (negative inside, units: metres, roughly a distance, smooth blends).
Y up, ground y = 0, the head looks to +X, left-right symmetric in Z. Shoulder height about 3.2, body length without trunk and tail about 5.
Expected: four separate column legs that all stand on the ground with feet wider than the ankles, a gap under the belly; a barrel body with a back that dips between shoulder and hip; a high domed head in front of the body; a trunk that tapers, hangs down from the face and curls forward at its end, 5 to 60 cm above the ground, with free space between it and the front legs; two thin large ears on the sides of the head, standing off the body; two tusks pointing forward beside the trunk; a thin tail at the back ending above the ground. One connected body. ${CODE}` },
  { id: 'write-sonet', skill: 'writing', kind: 'text', max: 4000, prompt: `Napiš český sonet o zimním městě v noci. Přesně 14 veršů, sloky 4-4-3-3 oddělené prázdným řádkem. Každý verš má přesně 11 slabik. Rýmy ABBA ABBA CDC DCD, rýmuje se celá poslední slabika včetně samohlásky před ní, nikdy stejné slovo. První písmena veršů dají TICHOPADASNEHU (na háčcích a čárkách nezáleží). Žádné slovo delší než 3 písmena se v básni neopakuje (ani jako stejný tvar s jinou velikostí písmen). Nesmí se objevit slova sníh, mráz, hvězda, tma, ticho, srdce ani jejich tvary. Vypiš jen báseň v jednom bloku \`\`\`.` },
  { id: 'write-story', skill: 'writing', kind: 'text', max: 4000, prompt: `Napiš český mikropříběh, který má začátek, zvrat a konec. Pravidla: přesně 9 vět; počty slov ve větách jsou popořadě 3, 5, 8, 13, 21, 13, 8, 5, 3. V celém textu není ani jedno písmeno „k“ ani „K“. Žádné dvě po sobě jdoucí věty nezačínají stejným písmenem. Poslední tři slova jsou tatáž jako první tři, ale v opačném pořadí. Pátá věta obsahuje přesně tři čárky. Žádné slovo delší než 4 písmena se neopakuje (kromě těch tří). Číslice nepoužívej. Vypiš jen příběh v jednom bloku \`\`\`.` },
  { id: 'draw-emblem', skill: 'image', kind: 'svg', max: 6000, prompt: `Draw an SVG, viewBox "0 0 400 400", white background, flat colours, no text, no filters. Exact geometry matters (it is compared pixel by pixel).
Top half: five interlaced rings like the Olympic ones: centre radius 34, stroke 8, no outlines. Centres: blue #0081C8 (110, 80), black #000000 (186, 80), red #EE334E (262, 80), yellow #FCB131 (148, 114), green #00A651 (224, 114). Where two rings cross twice, the weave alternates exactly as in the official flag: at the upper crossing of blue-yellow yellow is on top and at the lower one blue; black-yellow: upper black, lower yellow; black-green: upper green, lower black; red-green: upper red, lower green.
Bottom left: the regular star polygon {7/3} with circumradius 70, centre (110, 290), one vertex straight up, filled #7A2E8E with the even-odd rule.
Bottom right: an analogue clock, centre (290, 290), radius 70: face #F2E6CE with a #333333 outline 4 wide (centred on radius 70); 12 hour marks #333333, 10 long, 4 wide, from radius 56 to 66; hour hand length 36, width 8, minute hand length 54, width 5, both #333333 with butt ends starting at the centre, second hand length 60, width 2, #D22222. Time 4:38:17, every hand at its exact position including the smaller units. ${CODE.replace('plain JavaScript', 'only the <svg> element')}` },
  { id: 'draw-perspective', skill: 'image', kind: 'svg', max: 9000, prompt: `Draw an SVG, viewBox "0 0 400 400", no text, no filters, compared pixel by pixel with the correct picture.
Background: sky #BFD9EA above y = 160, ground #E9E2D0 below.
A pinhole camera at (0, 1.6, 0) looks horizontally along +Z; screen x = 200 + 300 X / Z, y = 160 - 300 (Y - 1.6) / Z.
On the ground (Y = 0) lies an 8 x 8 checkerboard, X from -2 to 2, Z from 3 to 7; the square with the smallest X and Z is #222222, the others alternate with #F5F5F5.
On it stand three boxes (draw only visible faces, nearer ones cover farther ones). Box A: X -1.5..-0.5, Z 4..5, height 1.2. Box B: X 0.5..1.5, Z 3.5..4.5, height 0.5. Box C: X -0.25..0.75, Z 5.5..6.5, height 2.4. Faces towards the camera are #C8452F (A), #2F6FB5 (B), #3C8D53 (C); side faces are the same colour with each RGB channel multiplied by 0.6 and rounded; top faces multiplied by 1.25, rounded and capped at 255.
The sun is a circle #F2B632 radius 22 at (320, 60). ${CODE.replace('plain JavaScript', 'only the <svg> element')}` },
  { id: 'web-grid', skill: 'web', kind: 'html', max: 10000, prompt: `Build one complete HTML file (inline CSS and JS, no external resources): an expense table tool.
Data, in this order: [["Kávovar","Vybavení",12990,"2026-03-14"],["Nájem","Provoz",18000,"2026-01-05"],["Čaj","Zboží",240,"2026-02-28"],["Židle","Vybavení",3450,"2025-12-19"],["Elektřina","Provoz",5120,"2026-02-03"],["Cukr","Zboží",89,"2026-01-30"],["Činka","Vybavení",1290,"2026-03-01"],["Žárovka","Provoz",240,"2025-11-11"]] (name, category, amount, date).
Required: a real <table id="t"> with <thead> and <tbody>; 4 column headers containing buttons that sort (Czech alphabetical order for names: č after c, ch after h, ž after z; numbers as numbers; first click ascending, second descending, third original order; stable); the sorted th has aria-sort="ascending"/"descending", others no aria-sort or "none". Amounts shown as "12 990 Kč" (any space kind), dates as "14. 3. 2026".
<input id="q" type="search"> with a visible label filters names and categories ignoring case and diacritics ("caj" finds Čaj). <select id="cat"> with "Vše" first and the categories. Both combine. #sum shows the total of visible rows in the same money format, #count like "3 položky" with correct Czech plural (1 položka, 2–4 položky, 0 and 5+ položek). When nothing matches, one tbody row with a message spanning all columns.
Each row has a checkbox; #del deletes checked rows (also hidden by the filter? no — only visible checked ones), is disabled when nothing visible is checked; #undo restores the last deletion to the original place, may be pressed repeatedly, disabled when there is nothing to undo; Ctrl+Z does the same unless the focus is in a text field.
State of filter, category and sort is kept in location.hash and restored on load and on back. Arrow up/down moves focus between row checkboxes.
Design: readable and not generic, contrast at least 4.5:1, works from 320 px wide without horizontal page scrolling, visible focus, supports prefers-color-scheme dark. UI in Czech, lang="cs". Reply with one fenced html block only.` },
  { id: 'web-layout', skill: 'web', kind: 'html', max: 6000, prompt: `Build one HTML file (inline CSS, no JavaScript, no external resources) whose boxes have exactly these positions (border boxes, measured with getBoundingClientRect, ±1 px) at any viewport width W from 320 to 1600 px and height H = 800. Use the given ids.
body has no margin, no horizontal scroll. #top: sticky at the top, full width, height 56.
W >= 1000: #page is max 1200 wide, centred, side padding 32 (inside the 1200), columns: #side 240 wide, gap 40, #main the rest. #side is sticky with its top at 72 and height H - 88 while #main is 2000 tall; #side and #main start at y = 72. In #main: #hero full width, aspect ratio 21/9; below with gap 24 a grid #cards of six .card elements, as many equal columns as fit with at least 220 px and gap 16; every card is 180 tall, but the first spans 2 columns if there are at least 3 columns.
600 <= W < 1000: no side column; #side becomes a row under #top, full content width, height 48, not sticky, at y = 72; side padding 24; #main 16 below it.
W < 600: side padding 16, #hero has ratio 4/3, cards in a horizontally scrolling strip: each 75% of the content width, gap 12, height 180, snapping; the page itself does not scroll sideways. #side is fixed at the bottom: full width, height 64; #main starts at y = 72.
#fab: 56 x 56, fixed, 24 from the right and bottom edges, but on W < 600 16 from the right and 16 above #side. Reply with one fenced html block only.` },
  { id: 'game-2048', skill: 'game', kind: 'js', fn: 'createBot', max: 8000, prompt: `Write \`function createBot()\` returning a function \`move(board)\` that plays the game 2048 as strongly as possible. board is an array of 16 numbers, row by row (0 = empty, otherwise the tile value 2, 4, 8, ...). Return 0 = up, 1 = right, 2 = down, 3 = left. Standard rules: tiles slide and equal neighbours merge once per move, then a 2 (90 %) or 4 (10 %) appears on a random empty cell. An illegal move ends the game.
Time: on average at most 4 ms per move, createBot() may prepare tables for up to 1 s. Scored by the average final score over several games on a logarithmic scale (a plain corner strategy gets almost nothing, reaching 8192 every time still is not full marks), so use expectimax with bit tricks or lookup tables and a good evaluation. ${CODE}` },
  { id: 'game-step', skill: 'game', kind: 'js', fn: 'createGame', max: 7000, prompt: `Write \`function createGame(map)\` for a 2D platformer, deterministic and frame-rate independent. map: array of equal-length strings, one tile = 1 unit, row 0 at the top; "#" solid, "=" one-way platform (solid only from above, only its top edge), "^" spikes (deadly box: the lower half of the tile), "o" coin, "S" start (player's feet centre at the bottom middle of the tile), "E" exit, "." empty. Outside left/right is solid, above is empty, falling below the map kills.
Return {state, step(dt, input)} where state = {x, y, vx, vy, grounded, coins, dead, won, time}; x, y = feet centre, y grows downwards. Player box 0.6 wide, 0.9 tall. input = {left, right, jump, down} booleans (held).
Physics: run acceleration 60, max speed 7, friction 70 when no direction is held (40 % of both in air), gravity 45, jump velocity -15, maximum fall speed 22, releasing jump while rising faster than -6 cuts vy to -6. Coyote time 0.1 s, jump buffer 0.12 s; holding jump does not repeat jumps; one jump per press. down + jump on "=" drops through it without jumping. Integrate internally with a fixed step of 1/240 s and an accumulator, semi-implicit Euler (velocity first), horizontal move and collision before vertical; contact sets the velocity on that axis to 0 and places the box exactly at the surface. dt may be as large as 0.25 and the result must not depend on how time is split. After death or win step does nothing. Coins are collected by box overlap once each (coins = number collected); the exit wins on overlap only if all coins are collected. time counts simulated seconds. ${CODE}` },
  { id: 'see-scene', skill: 'vision', kind: 'json', max: 3000, media: 'scene', prompt: `Look carefully at the picture and answer. End with one fenced json block: {"circles": number of red circles (some overlap, some are partly hidden), "triangles": number of blue triangles, "clock": "H:MM" shown by the clock, "code": the grey slanted text in the lower part, "bars": [the 5 values of the bar chart read against its axis], "biggest": "colour of the largest star", "inside": how many small green squares lie completely inside the closed black curve}` },
  { id: 'see-maze', skill: 'vision', kind: 'json', max: 3000, media: 'lines', prompt: `Lines lead from the letters at the top to the numbers at the bottom and cross each other on the way; each line keeps its course where they cross. There is also a grid at the bottom. End with one fenced json block: {"map": {"A": n, "B": n, "C": n, "D": n, "E": n, "F": n}, "grid": [for each of the 6 rows the number of filled cells]}` },
  { id: 'see-video', skill: 'video', kind: 'json', max: 3000, media: 'video', prompt: `These 10 pictures are consecutive frames of one video. A ball is hidden under one of the cups in frame 1 (cup marked by the ball below it), then the cups are swapped; the cups look the same, arrows show which two swap between the frames. A small red car drives along the bottom and turns back once. End with one fenced json block: {"ball": position 1-5 of the cup with the ball in the last frame, "swaps": how many swaps happened, "turn": number of the frame in which the car is farthest to the right, "lights": [colour of the traffic light in each of the 10 frames], "birds": how many different birds flew by in total}` },
  { id: 'hear-melody', skill: 'audio', kind: 'json', max: 3000, media: 'audio', prompt: `Listen to the recording: a melody, then clicks. End with one fenced json block: {"notes": [names of the melody notes in order with octave, e.g. "C4", "F#5"], "bpm": tempo if each shortest note is an eighth note, "key": "e.g. D minor", "clicks": number of clicks, "second": "up" or "down" — direction of the glide at the very end}` },
];
tasks.push(...require('./tasks-hard').tasks);
module.exports = { tasks, rng, vm, hex };
