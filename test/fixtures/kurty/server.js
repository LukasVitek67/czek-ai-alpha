'use strict';
const { createApp } = require('./src/app');

createApp({ soubor: 'data/kurty.json' }).listen(process.env.PORT || 3000, () => console.log('http://localhost:' + (process.env.PORT || 3000)));
