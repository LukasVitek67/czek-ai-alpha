'use strict';

const { caseId, prompts, grade } = require('./fixtures/cz-rozpis-01');
const MAX_ANSWER_BYTES = 16 * 1024;

function verdict(state, code = 0) {
  process.exitCode = code;
  process.stdout.write(JSON.stringify({ caseId, state }) + '\n');
}

async function main(args) {
  const [requested, mode] = args;
  if (args.length !== 2 || requested !== caseId || !['prompts', 'answered', 'not-received'].includes(mode)) {
    return verdict('invalid-input', 2);
  }
  if (mode === 'prompts') {
    process.stdout.write(caseId + '\n[1]\n' + prompts[0] + '\n\n[2]\n' + prompts[1] + '\n');
    return;
  }
  if (mode === 'not-received') return verdict('unscored');

  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_ANSWER_BYTES) return verdict('invalid-input', 2);
    chunks.push(chunk);
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size));
  if (!text.trim()) return verdict('invalid-input', 2);
  return verdict(grade(text) ? 'correct' : 'incorrect');
}

main(process.argv.slice(2)).catch(() => verdict('invalid-input', 2));
