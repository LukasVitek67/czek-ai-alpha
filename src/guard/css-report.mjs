// A lexical map of authored CSS. The browser remains the authority for the computed cascade.
export function cssReport(css) {
  const rows = ['CSS-MAP 1', 'SOURCE LINE numbers refer to the original CSS file. DECL gives the declaration; RULE and AT-BEGIN give its enclosing scope.'];
  let depth = 0;
  let line = 1;
  let start = 1;
  let token = '';
  let quote = '';
  const groups = [];
  const add = (kind, value) => rows.push(`SOURCE LINE ${start} ${'  '.repeat(depth)}${kind} ${JSON.stringify(value)}`);
  const flush = () => {
    const value = token.trim();
    if (value) add(value.startsWith('@') ? 'AT' : depth ? 'DECL' : 'TEXT', value);
    token = '';
  };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '\n') line++;
    if (!token && /\s/.test(c)) continue;
    if (!token) start = line;
    if (c === '\\') {
      token += c + (css[++i] || '');
      if (css[i] === '\n') line++;
      continue;
    }
    if (quote) {
      token += c;
      if (c === quote) quote = '';
      continue;
    }
    if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      if (end < 0) throw new Error(`Unclosed comment at line ${line}`);
      line += css.slice(i, end).split('\n').length - 1;
      if (token.trim()) token += '/**/';
      i = end + 1;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') groups.push(c === '(' ? ')' : ']');
    else if (c === '{' && (groups.length || (depth && /^\s*--[\w-]+\s*:/.test(token)))) groups.push('}');
    else if (c === groups.at(-1)) groups.pop();
    else if (!groups.length && c === '{') {
      add(token.trimStart().startsWith('@') ? 'AT-BEGIN' : 'RULE', token.trim());
      if (++depth > 100) throw new Error('CSS nesting exceeds 100 blocks');
      token = '';
      continue;
    } else if (!groups.length && c === '}') {
      flush();
      if (--depth < 0) throw new Error(`Unexpected } at line ${line}`);
      start = line;
      add('END', '}');
      continue;
    } else if (!groups.length && c === ';') {
      flush();
      continue;
    }
    token += c;
  }
  if (depth || groups.length || quote) throw new Error('Unclosed CSS block, group, or string');
  flush();
  return rows.join('\n') + '\n';
}
