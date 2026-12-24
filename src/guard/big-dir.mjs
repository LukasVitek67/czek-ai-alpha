import { createRequire } from 'node:module';
const { dirNeedsNoSnapshot } = createRequire(import.meta.url)('./big-dir.cjs');

/** Konfigurace jedné otevřené složky: vypne snímky, když by v ní zdržovaly. true = vypnuto teď tady. */
export function noSnapshot(cfg, dir) {
  if (process.env.CZEK_BIGDIR === '0' || !cfg || !dir || cfg.snapshot !== undefined) return false; // volba uživatele platí
  if (!dirNeedsNoSnapshot(dir)) return false;
  cfg.snapshot = false;
  return true;
}
