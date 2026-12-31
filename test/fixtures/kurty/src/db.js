'use strict';
const fs = require('node:fs');
const path = require('node:path');

function otevri(soubor) {
  let data = { rezervace: [] };
  if (fs.existsSync(soubor)) data = JSON.parse(fs.readFileSync(soubor, 'utf8'));
  return {
    data,
    uloz() {
      fs.mkdirSync(path.dirname(soubor), { recursive: true });
      fs.writeFileSync(soubor + '.tmp', JSON.stringify(data, null, 2));
      fs.renameSync(soubor + '.tmp', soubor);
    },
  };
}

module.exports = { otevri };
