import fs from 'node:fs/promises';
import path from 'node:path';
import { cssReport } from './css-report.mjs';

const LIMIT = 512 * 1024;
export async function inspectCss(root, file, page = 1, { property, conditions } = {}) {
  if (typeof file !== 'string' || path.extname(file).toLowerCase() !== '.css' || path.isAbsolute(file)) {
    throw new Error('Use a project-relative .css path');
  }
  if (!Number.isSafeInteger(page) || page < 1) throw new Error('page must be a positive integer');
  const directory = await fs.realpath(root);
  const source = await fs.realpath(path.resolve(directory, file));
  const relative = path.relative(directory, source);
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw new Error('CSS must be inside the project');
  if (!(await fs.stat(source)).isFile()) throw new Error('CSS source must be a file');
  const handle = await fs.open(source, 'r');
  let data;
  try {
    data = Buffer.alloc(LIMIT + 1);
    const { bytesRead } = await handle.read(data, { offset: 0, length: data.length });
    if (bytesRead > LIMIT) throw new Error('CSS file exceeds 512 KiB');
    data = data.subarray(0, bytesRead);
  } finally { await handle.close(); }
  let report = cssReport(data.toString('utf8').replace(/\r\n?/g, '\n'));
  if (property !== undefined) report = findDeclarations(report, property);
  if (conditions) report = listConditions(report);
  const pages = Math.ceil(report.length / 10000);
  if (page > pages) throw new Error(`Report has only ${pages} pages`);
  return `Authored CSS, not computed styles. Page ${page}/${pages}.\n` + report.slice((page - 1) * 10000, page * 10000);
}

export function listConditions(report) {
  const rows = report.split('\n').filter((line) => /^SOURCE LINE \d+\s+AT-BEGIN "@(?:media|container|supports)\b/i.test(line));
  return ['CSS-CONDITIONS 1', ...rows].join('\n') + '\n';
}

export function findDeclarations(report, property) {
  if (!/^(?:--|-)?[a-z][a-z0-9-]*$/i.test(property)) throw new Error('Provide an exact CSS property name');
  const normalize = property.startsWith('--') ? (x) => x : (x) => x.toLowerCase();
  const context = [];
  const matches = [];
  for (const line of report.split('\n')) {
    const row = /^SOURCE LINE \d+\s+(RULE|AT-BEGIN|END|DECL) (.*)$/.exec(line);
    if (!row) continue;
    if (row[1] === 'RULE' || row[1] === 'AT-BEGIN') context.push(line);
    else if (row[1] === 'END') context.pop();
    else {
      const name = JSON.parse(row[2]).split(':', 1)[0].trim();
      if (normalize(name) === normalize(property)) matches.push([...context, line].join('\n'));
    }
  }
  return ['CSS-DECLARATIONS 1', ...matches].join('\n\n') + '\n';
}

export function cssTool(plug, ctx) {
  return plug.tool({
    description: 'Read a local CSS file as a deterministic, source-ordered text map with line numbers, selectors, nested at-rules and declarations. Use page=1 first and read subsequent pages as needed.',
    args: { file: plug.tool.schema.string(), page: plug.tool.schema.number() },
    execute: ({ file, page }, context) => inspectCss(context.directory || ctx.directory, file, page),
  });
}

export function cssFindTool(plug, ctx) {
  return plug.tool({
    description: 'Find exact declarations of a CSS property in source order. Includes enclosing selectors, layers and conditions. Use page=1 first.',
    args: { file: plug.tool.schema.string(), property: plug.tool.schema.string(), page: plug.tool.schema.number() },
    execute: ({ file, property, page }, context) => inspectCss(context.directory || ctx.directory, file, page, { property }),
  });
}

export function cssConditionsTool(plug, ctx) {
  return plug.tool({
    description: 'List the source lines of media, container, and feature queries. Use it to choose CSS boundary cases before browser checks.',
    args: { file: plug.tool.schema.string(), page: plug.tool.schema.number() },
    execute: ({ file, page }, context) => inspectCss(context.directory || ctx.directory, file, page, { conditions: true }),
  });
}
