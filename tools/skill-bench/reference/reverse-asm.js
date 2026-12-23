function f(bytes, seed) {
  let h = (seed ^ 0x9747b28c) >>> 0, skip = 0, i = 0, prev = 0; const n = bytes.length;
  while (i < n) {
    const c = bytes[i];
    if (c === 92) { i += 2; h = (((h << 5) | (h >>> 27)) + 27) >>> 0; continue; }
    if (c === 40) skip++;
    else if (c === 41 && skip) { skip--; h = (h ^ Math.imul(skip, 16777619)) >>> 0; }
    else if (!(skip & 1)) {
      const d = c >= 97 && c < 123 ? c & 95 : c;
      if (d === prev) h = (h - d) >>> 0; else { h = Math.imul(h ^ d, 1540483477) >>> 0; h = (h ^ (h >>> 15)) >>> 0; }
      prev = d;
    }
    i++;
  }
  if (skip) h = ~h >>> 0;
  return ((((h & 255) << 24) | ((h & 0xff00) << 8) | ((h >>> 8) & 0xff00) | (h >>> 24)) ^ (n << 3) ^ (h % 1021)) >>> 0;
}
