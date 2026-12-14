'use strict';
// node test/oc-blob-start.js — skutečná IndexedDB v izolovaném Chromium.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { patchBundle } = require('../src/ocPatch');
if (!process.versions.electron) {
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'czek-blob-'));
  const env = { ...process.env, ZDARMA_HIDDEN: '1', ZDARMA_USER_DATA: tmp };
  delete env.ELECTRON_RUN_AS_NODE;
  const result = require('child_process').spawnSync(require('electron'), [__filename], {
    env, stdio: 'inherit', timeout: 30000, windowsHide: true,
  });
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} else {
  const { app, BrowserWindow } = require('electron');
  app.setPath('userData', process.env.ZDARMA_USER_DATA);
  app.whenReady().then(async () => {
    const w = new BrowserWindow({ show: false });
    const page = path.join(app.getPath('userData'), 'test.html');
    fs.writeFileSync(page, '<!doctype html>');
    await w.loadFile(page);
    const script = `new Promise((resolve,reject)=>{
      const req=indexedDB.open('startup',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('blobs');
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        const db=req.result,a=db.transaction('blobs','readwrite'), store=a.objectStore('blobs');
        store.put('live','a');store.put('unused','b');
        const c=new Set(['a']),u=a.objectStore("blobs").openKeyCursor();
        u.onsuccess=()=>{try{const d=u.result;d&&(c.has(String(d.key))||d.delete(),d.continue())}catch(e){resolve(e.name)}};
        a.oncomplete=()=>{const keys=db.transaction('blobs').objectStore('blobs').getAllKeys();
          keys.onsuccess=()=>resolve(keys.result.join(','));db.close()};
      };
    })`;
    assert.equal(await w.webContents.executeJavaScript(script), 'InvalidStateError');
    assert.equal(await w.webContents.executeJavaScript(patchBundle(script).code), 'a');
    console.log('IDB OK: InvalidStateError -> only live blob retained');
    app.quit();
  }).catch((e) => { console.error(e); app.exit(1); });
}
