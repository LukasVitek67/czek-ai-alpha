'use strict';
// Úloha reverse-cipher: rozluštit bez spouštění. Bloky mají 2, 8, 32, 128, 512 a 2048 kol → plný počet nedosáhne nikdo.
const CODE = `function E(t){let k=0x3A7,o=[];[2,8,32,128,512,2048].forEach((n,b)=>{let c=[0,1,2,3].map(i=>t.charCodeAt(4*b+i));
let L=c[0]<<8|c[1],R=c[2]<<8|c[3];for(let i=0;i<n;i++){k=(k*29+i+7)%4093;let f=(R*3+k^(R>>5))&65535;f=(f<<3|f>>13)&65535;[L,R]=[R,L^f]}
o.push((L*65536+R).toString(16).padStart(8,"0"))});return o.join(" ")}`;
const E = new Function(CODE + ';return E')();
const PLAIN = 'QWZNKPAJVTEUXRMOGSHYBLDC';
module.exports = { CODE, cipher: E(PLAIN), truth: PLAIN.match(/.{4}/g) };
