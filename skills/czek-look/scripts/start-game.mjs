// Nová hra jedním příkazem (totéž co nástroj game_start v czek-ai): node start-game.mjs [--dir složka] first|top|side
import path from 'node:path';
import { gameTool } from './game.mjs';
const a = process.argv.slice(2), i = a.indexOf('--dir'), dir = i < 0 ? '.' : a.splice(i, 2)[1];
if (!/^(first|top|side)$/.test(a[0] || '')) { console.log('usage: node start-game.mjs [--dir folder] first|top|side'); process.exit(2); }
const q = () => ({ describe: q, optional: q }), plug = { tool: Object.assign((x) => x, { schema: { string: q, enum: q } }) };
console.log(await gameTool(plug, { directory: path.resolve(dir) }).execute({ view: a[0] }));
