// Rekurzivní mazání domovské nebo systémové složky, disku a složky nad projektem (src/guard/widedelete.mjs): co neprovést a co ano.
import assert from 'node:assert/strict';
import { wideDelete, wideDeleteNote } from '../src/guard/widedelete.mjs';
const env = { USERPROFILE: 'C:\\Users\\Jana Nová', TEMP: 'C:\\Users\\Jana Nová\\AppData\\Local\\Temp', SystemRoot: 'C:\\Windows', SystemDrive: 'C:', ProgramFiles: 'C:\\Program Files' };
const o = { dir: 'C:\\Users\\Jana Nová\\Documents\\skola\\web', home: 'C:\\Users\\Jana Nová', env, win: true };
const stop = ['rm -rf ~', 'rm -rf ~/', 'rm -rf ~/*', 'rm -fr "$HOME"', 'rm -r --force $HOME/*', 'rm -rf /', 'rm -rf /*', 'rm -rf /c', 'rm -rf /c/*', 'rm -rf "C:/"', 'rm -rf C:\\\\*', 'cd ~ && rm -rf *', 'cd ~; rm -rf ./*', 'cd / && rm -rf .',
  'cd "C:/Users/Jana Nová" && rm -rf *', 'rm -rf "/c/Users/Jana Nová"', 'rm -rf "C:/Users/Jana Nová/Documents"', 'rm -rf ~/Desktop/*', 'rm -rf ../..', 'rm -rf ..', 'rm -rf ../', 'rm -rf "$BUILD_DIR"/*', 'rm -rf $NIC/', 'npm run build && rm -rf ~/AppData/Local',
  'rm -rf "/c/Program Files"', 'rm -rf C:/Windows/Temp', 'sudo rm -rf /', 'rm -rf node_modules ~', 'rimraf ~',
  'cmd //c "rmdir /s /q C:\\Users"', 'cmd /c "rd /s /q %USERPROFILE%"', 'cmd //c "del /s /q %USERPROFILE%\\*"', 'rmdir /s /q "C:\\Users\\Jana Nová\\Documents"',
  'powershell -NoProfile -Command "Remove-Item -Recurse -Force $env:USERPROFILE\\Documents"', "powershell -c 'Remove-Item C:\\ -Recurse -Force'", 'Remove-Item -Path "C:\\Users\\Jana Nová" -Recurse', 'powershell -Command "ri -r -fo ~"', 'Remove-Item -Recurse node_modules,C:\\Users',
  'find ~ -delete', 'find / -exec rm -rf {} +', 'cmd //c "format d: /q"', 'cmd //c rmdir /s /q C:\\Users', 'powershell -NoProfile -Command Remove-Item -Recurse -Force ~', 'bash -lc "rm -rf ~"', 'diskpart /s x.txt', 'node -e "require(\'fs\').rmSync(\'C:/Users/Jana Nová\',{recursive:true})"', "python -c \"import shutil; shutil.rmtree('C:/Users')\"",
  'rm -rf "C:/Users/Jana Nová/Documents/skola"', 'rm -rf "C:/Users/Jana Nová/Documents/skola/web"', 'rm -rf .', 'rm -rf ./*'];
for (const c of stop) assert.ok(wideDelete(c, o), 'má zastavit: ' + c);
const pass = ['rm -rf node_modules', 'rm -rf ./dist/*', 'rm -rf dist build .cache', 'cd dist && rm -rf *', 'rm -rf "$TEMP/moje"', 'rm -rf /tmp/opencode/x', 'rm -rf /tmp/*', 'rm -f ~/.bashrc.bak', 'rm soubor.txt', 'rm -rf ~/Documents/skola/web/dist',
  'rm -rf "C:/Users/Jana Nová/Documents/skola/web/dist"', 'rm -rf ~/AppData/Local/Temp/zkouska', 'D=$(mktemp -d); rm -rf "$D"', 'OUT=dist; rm -rf "$OUT"/*', 'for d in a b; do rm -rf "$d/dist"; done', 'cmd //c "rmdir /s /q dist"', 'cmd //c rmdir /s /q dist', 'cmd //c "rd /s /q node_modules && npm i"',
  'Remove-Item -Recurse -Force .\\dist', 'powershell -c "Remove-Item -Recurse -Force node_modules"', 'Remove-Item C:\\Users\\x.txt', 'find . -name "*.tmp" -delete', 'find ~ -name "*.log" -mtime +30 -delete', 'git rm -r --cached .', 'git commit -m "rm -rf ~"',
  'echo "rm -rf ~"', 'cat > a.sh <<X\nrm -rf ~\nX\nls', 'grep -rn "rm -rf /" src', 'npm run format', 'npx prettier --write . && npm run format', 'node -e "require(\'fs\').rmSync(\'dist\',{recursive:true})"', 'del /q *.tmp', 'docker run --rm -it node', 'cargo clean', 'ls ~ && rm -rf tmp'];
for (const c of pass) assert.equal(wideDelete(c, o), '', 'má projít: ' + c);
// smazat obsah vlastního projektu smí, když si o to uživatel řekl; domovskou složku nikdy
assert.equal(wideDelete('rm -rf ./*', { ...o, said: 'smaž všechno a začni znovu' }), ''); assert.ok(wideDelete('rm -rf ~', { ...o, said: 'smaž mi celou složku' }));
const L = { dir: '/home/jana/web', home: '/home/jana', env: { HOME: '/home/jana' }, win: false };
for (const c of ['rm -rf /', 'rm -rf ~', 'rm -rf /etc', 'rm -rf "$X"/*', 'cd .. && rm -rf *', 'dd if=/dev/zero of=/dev/sda']) assert.ok(wideDelete(c, L), 'Linux, má zastavit: ' + c);
for (const c of ['rm -rf node_modules', 'rm -rf /tmp/x', 'rm -rf ~/web/dist']) assert.equal(wideDelete(c, L), '', 'Linux, má projít: ' + c);
const t0 = performance.now(); wideDelete('rm -rf "a" '.repeat(1800), o); wideDelete('cd x && rm '.repeat(1700), o); assert.ok(performance.now() - t0 < 1500, 'dlouhý příkaz nezdrží');
assert.match(wideDeleteNote("the user's home folder"), /not run.*home folder.*inside the project/);
process.env.CZEK_WIDEDELETE = '0'; assert.equal(wideDelete('rm -rf ~', o), '');
console.log(`guard-widedelete OK (${stop.length} zastaveno, ${pass.length} projde)`);
