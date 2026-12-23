function createGame(map) {
  const H = map.length, L = map[0].length, h = 1 / 240, E = 1e-9, at = (c, r) => (c < 0 || c >= L ? '#' : r < 0 || r >= H ? '.' : map[r][c]), coins = new Map(); let sx = 0, sy = 0, total = 0;
  map.forEach((row, r) => [...row].forEach((t, c) => { if (t === 'S') { sx = c + 0.5; sy = r + 1; } if (t === 'o') { coins.set(c + ',' + r, [c, r]); total++; } }));
  const s = { x: sx, y: sy, vx: 0, vy: 0, grounded: false, coins: 0, dead: false, won: false, time: 0 }; let acc = 0, ticks = 0, air = 99, buf = 99, held = false, drop = -1;
  const floor = () => { const r = Math.round(s.y); if (Math.abs(s.y - r) > 1e-6) return null; let one = false; for (let c = Math.floor(s.x - 0.3 + E); c <= Math.floor(s.x + 0.3 - E); c++) { const t = at(c, r); if (t === '#') return '#'; if (t === '=') one = true; } return one ? '=' : null; };
  const hit = (x0, y0, x1, y1) => s.x - 0.3 < x1 - E && s.x + 0.3 > x0 + E && s.y - 0.9 < y1 - E && s.y > y0 + E;
  function tick(i) {
    ticks++; s.time = ticks * h; const dir = (i.right ? 1 : 0) - (i.left ? 1 : 0), k = s.grounded ? 1 : 0.4;
    if (dir) s.vx = Math.max(-7, Math.min(7, s.vx + dir * 60 * k * h)); else s.vx = Math.sign(s.vx) * Math.max(0, Math.abs(s.vx) - 70 * k * h);
    if (i.jump && !held) buf = 0; else buf += h; held = !!i.jump; air = s.grounded ? 0 : air + h; let jumped = false;
    if (i.down && buf === 0 && s.grounded && floor() === '=') { drop = Math.round(s.y); buf = 99; air = 99; s.grounded = false; } else if (buf <= 0.12 && air <= 0.1) { s.vy = -15; buf = 99; air = 99; s.grounded = false; jumped = true; }
    if (!jumped) s.vy = Math.min(22, s.vy + 45 * h); else s.vy = Math.min(22, s.vy + 45 * h);
    if (!i.jump && s.vy < -6) s.vy = -6;
    const r0 = Math.floor(s.y - 0.9 + E), r1 = Math.floor(s.y - E); s.x += s.vx * h;
    if (s.vx > 0) { const c = Math.floor(s.x + 0.3 - E); for (let r = r0; r <= r1; r++) if (at(c, r) === '#') { s.x = c - 0.3; s.vx = 0; break; } } else if (s.vx < 0) { const c = Math.floor(s.x - 0.3 + E); for (let r = r0; r <= r1; r++) if (at(c, r) === '#') { s.x = c + 1.3; s.vx = 0; break; } }
    const old = s.y, c0 = Math.floor(s.x - 0.3 + E), c1 = Math.floor(s.x + 0.3 - E); s.y += s.vy * h; s.grounded = false;
    if (s.vy >= 0) { const r = Math.floor(s.y - E) ; for (let c = c0; c <= c1; c++) { const t = at(c, r); if (t === '#' || (t === '=' && old <= r + E && drop !== r)) { s.y = r; s.vy = 0; s.grounded = true; break; } } } else { const r = Math.floor(s.y - 0.9 + E); for (let c = c0; c <= c1; c++) if (at(c, r) === '#') { s.y = r + 1.9; s.vy = 0; break; } }
    if (drop >= 0 && s.y - 0.9 > drop) drop = -1; if (drop >= 0 && s.y < drop - 0.01) drop = -1;
    for (const [q, [c, r]] of coins) if (hit(c, r, c + 1, r + 1)) { coins.delete(q); s.coins++; }
    for (let r = Math.floor(s.y - 0.9); r <= Math.floor(s.y); r++) for (let c = c0 - 1; c <= c1 + 1; c++) { const t = at(c, r); if (t === '^' && hit(c, r + 0.5, c + 1, r + 1)) s.dead = true; if (t === 'E' && s.coins === total && hit(c, r, c + 1, r + 1)) s.won = true; }
    if (s.y - 0.9 > H) s.dead = true;
  }
  return { state: s, step(dt, input) { if (s.dead || s.won) return; acc += dt; while (acc >= h - 1e-10) { acc -= h; tick(input); if (s.dead || s.won) return; } } };
}
