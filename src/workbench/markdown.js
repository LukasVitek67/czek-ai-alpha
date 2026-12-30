'use strict';

// Parse visible replies only, then send a bounded, data-only tree. In particular, raw
// HTML, image URLs and code never become DOM markup, scripts or automatic requests.
function parts(text) {
  if (typeof text !== 'string' || text.length > 20000 || !/[#_*\x60\n\[>~]/.test(text)) return null;
  let left = 1200;
  function parse(tokens, depth = 0) {
    if (!Array.isArray(tokens) || depth > 10) throw new Error('depth');
    const result = [];
    for (const token of tokens) {
      if (--left < 0) throw new Error('limit');
      const plain = () => String(token.text ?? token.raw ?? '');
      const nested = () => token.tokens ? parse(token.tokens, depth + 1) : [plain()];
      switch (token.type) {
        case 'space': break;
        case 'br': result.push('\n'); break;
        case 'text': result.push(...nested()); break;
        case 'heading': result.push({ type: 'heading', nodes: nested() }); break;
        case 'blockquote':
        case 'paragraph':
        case 'strong':
        case 'em':
        case 'del': result.push({ type: token.type, nodes: nested() }); break;
        case 'list':
          result.push({ type: token.ordered ? 'ol' : 'ul', nodes: token.items.map(item => ({
            type: 'li', nodes: [...(item.task ? [item.checked ? '[x] ' : '[ ] '] : []), ...parse(item.tokens, depth + 1)],
          })) });
          break;
        case 'codespan': result.push({ type: 'inline', text: plain() }); break;
        case 'code': result.push({ type: 'code', lang: String(token.lang || '').split(/\s/)[0].slice(0, 25), text: plain() }); break;
        case 'link': {
          let url = '';
          try {
            const link = new URL(token.href);
            if (link.protocol === 'https:' && !link.username && !link.password) url = link.href;
          } catch {}
          if (url) result.push({ type: 'link', url, nodes: nested() }); else result.push(String(token.raw || ''));
          break;
        }
        default: result.push(String(token.raw || token.text || ''));
      }
    }
    return result;
  }
  try { return parse(require('marked').marked.lexer(text)); } catch { return null; }
}
module.exports = { parts };
