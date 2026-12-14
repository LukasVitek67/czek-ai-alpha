import fs from 'node:fs/promises';
import { cssReport } from '../src/guard/css-report.mjs';

const [input, output] = process.argv.slice(2);
if (!input) {
  console.error('Usage: node tools/css-map.mjs input.css [output.txt]');
  process.exitCode = 1;
} else {
  const css = await fs.readFile(input, 'utf8');
  const report = cssReport(css.replace(/\r\n?/g, '\n'));
  if (output) await fs.writeFile(output, report, { flag: 'wx' });
  else process.stdout.write(report);
}
