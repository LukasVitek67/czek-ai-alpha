// Modely a motor pro lokální AI: připne přesnou verzi souborů (revize, velikost, SHA-256) do src/localAi/files.json.
//   node tools/local-models.mjs            ukáže, co je na Hugging Face a GitHubu
//   node tools/local-models.mjs --write    zapíše (motor: --engine b13876, jinak zůstane připnutý)
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const OUT = fileURLToPath(new URL('../src/localAi/files.json', import.meta.url)), old = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return {}; } })();
const MODELS = {
  'qwen3.5-4b': ['unsloth/Qwen3.5-4B-MTP-GGUF', /^Qwen3\.5-4B-Q4_K_M\.gguf$/],
  'bolt-e4b': ['unsloth/NVIDIA-Nemotron-3.5-Bolt-E4B-GGUF', /UD-Q4_K_XL\.gguf$/],
  'ornith-9b': ['ornith-ai/Ornith-1.5-9B-GGUF', /Q4_K_M\.gguf$/i],
  'minicpm5-15b': ['openbmb/MiniCPM5-15B-A2.5B-GGUF', /Q4_K_M\.gguf$/i],
  'gpt-oss-20b': ['ggml-org/gpt-oss-20b-GGUF', /^gpt-oss-20b-MXFP4\.gguf$/],
  'ajax-9b': ['pewdsiepie/Ajax-9B-GGUF', /^ajax-(?:base-Q4_K_M|adapter-f32)\.gguf$/], // výzkumník pro ostatní modely; doplněk (adaptér) je povinný
  'qwen4-35b': ['unsloth/Qwen4-35B-A3B-GGUF', /^UD-IQ4_XS\/.*\.gguf$/],
};
const ENGINE = { vulkan: /-bin-win-vulkan-x64\.zip$/, cuda: /^llama-.*-bin-win-cuda-13\.\d-x64\.zip$/, 'cuda-dll': /^cudart-llama-bin-win-cuda-13\.\d-x64\.zip$/, 'vulkan-arm64': /-bin-win-vulkan-arm64\.zip$/, 'linux-vulkan': /-bin-ubuntu-vulkan-x64\.tar\.gz$/ };
const get = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: ${r.status}`); return r.json(); };
const arg = process.argv.indexOf('--engine'), tag = arg > 0 ? process.argv[arg + 1] : old.engine?.tag || 'b13876';
const rel = await get(`https://api.github.com/repos/ggml-org/llama.cpp/releases/tags/${tag}`), engine = { tag, files: {} };
for (const [k, re] of Object.entries(ENGINE)) { const a = rel.assets.find((x) => re.test(x.name)); if (!a) { console.log('motor chybí:', k); continue; } engine.files[k] = { name: a.name, url: a.browser_download_url, size: a.size, sha256: a.digest.replace('sha256:', '') }; }
const models = {};
for (const [id, [repo, re]] of Object.entries(MODELS)) {
  const info = await get(`https://huggingface.co/api/models/${repo}`), rows = (await get(`https://huggingface.co/api/models/${repo}/tree/${info.sha}?recursive=true`)).filter((f) => re.test(f.path) && !/mmproj|mtp-|dflash/i.test(f.path));
  models[id] = { repo, rev: info.sha, license: info.cardData?.license || null, files: rows.sort((a, b) => /adapter/.test(a.path) - /adapter/.test(b.path)).map((f) => ({ path: f.path, size: f.size, sha256: f.lfs?.oid })) };
  console.log(id, repo, models[id].license, rows.map((f) => `${f.path} ${(f.size / 1e9).toFixed(2)} GB`).join(', '));
}
for (const [k, f] of Object.entries(engine.files)) console.log(k, f.name, Math.round(f.size / 1e6), 'MB');
if (process.argv.includes('--write')) { fs.writeFileSync(OUT, JSON.stringify({ engine, models }, null, 1) + '\n'); console.log('zapsáno'); }
