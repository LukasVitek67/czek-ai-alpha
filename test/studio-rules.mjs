// Verify that the public distribution can teach without a private kit.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { CzekGuard } from '../src/guard/index.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'czek-teach-'));
try {
  const teacherFile = path.join(dir,'teacher.json');
  fs.writeFileSync(teacherFile,JSON.stringify({kitDir:'',sessions:{learn:true,regular:false}}));
  const guard = await CzekGuard({}, {teacherFile, search:false,look:false});
  for (const sessionID of ['regular','learn','regular']) {
    const output = {system:['Keep this project instruction.']};
    await guard['experimental.chat.system.transform']({sessionID,model:{}},output);
    assert.equal(output.system.some(s=>s.includes('# Czek AI teacher rules')),sessionID==='learn');
    assert.match(output.system.join(' '),/Keep this project instruction/);
  }
  console.log('PASS public teacher rules and session isolation');
  assert.equal((await import('../src/guard/teacher.mjs')).PENDING_MS, 15*60e3); // index.mjs bere mez odsud
} finally { fs.rmSync(dir,{recursive:true,force:true}); }
