'use strict';

// Static, opt-in previews. The source is parsed in a detached inert template. Only
// display elements are copied into a sandboxed document with no origin, scripts,
// forms, navigable links, external assets or connection to the desktop bridge.
module.exports = function visuals({ el, tx }) {
  const title = tx('Static preview', 'Statický náhled');
  const limits = tx('Scripts and network disabled', 'Bez skriptů a sítě');
  const tags = new Set(('article main header footer section nav aside div span p br hr strong em b i s sup sub small pre code h1 h2 h3 h4 h5 h6 ' +
    'table thead tbody tfoot tr td th caption colgroup col ul ol li dl dt dd mark time figure figcaption blockquote details summary style img ' +
    'svg g rect circle ellipse line polyline polygon path text tspan defs clippath lineargradient radialgradient stop').split(' '));
  const attrs = new Set(('class id title lang dir style alt width height colspan rowspan open role aria-label viewbox preserveaspectratio d x y r rx ry ' +
    'cx cy x1 x2 y1 y2 points transform fill stroke opacity color font-family font-weight font-size text-anchor dominant-baseline offset ' +
    'clip-path gradientunits gradienttransform spreadmethod stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset fill-rule fill-opacity stroke-opacity stop-color stop-opacity').split(' '));
  const unsafeStyle = /@import|url\s*\((?!\s*["']?#[\w-]+["']?\s*\))|image-set\s*\(|expression\s*\(|-webkit-user-modify|behavior\s*:/i;
  const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  function page(source) {
    if (typeof source !== 'string' || source.length > 300000) throw new Error('large');
    const template = document.createElement('template');
    template.innerHTML = source;
    let left = 4500;
    function write(node, depth) {
      if (--left < 0 || depth > 64) throw new Error('large');
      if (node.nodeType === 3) return escape(node.data);
      if (node.nodeType !== 1) return '';
      const name = node.localName, tag = name.toLowerCase();
      const children = () => Array.from(node.childNodes, child => write(child, depth + 1)).join('');
      if (['a', 'body', 'html', 'head', 'button', 'label', 'picture'].includes(tag)) return children();
      if (!tags.has(tag)) return '';
      if (tag === 'style') {
        const css = node.textContent;
        return unsafeStyle.test(css) ? '' : '<style>' + css.replaceAll('<', '\\3c ') + '</style>';
      }
      let out = '<' + name;
      for (const attr of node.attributes) {
        const key = attr.name.toLowerCase(), value = attr.value;
        if (!attrs.has(key) && !(tag === 'img' && key === 'src' && /^data:image\/(?:jpeg|png|webp|gif);base64,[a-z0-9+/=]+$/i.test(value))) continue;
        if (unsafeStyle.test(value)) continue;
        out += ' ' + attr.name + '="' + escape(value) + '"';
      }
      return out + '>' + (['br', 'hr', 'img', 'col'].includes(tag) ? '' : children() + '</' + name + '>');
    }
    const content = [...template.content.childNodes].map(n => write(n, 0)).join('');
    const scheme = document.documentElement.getAttribute('data-color-scheme') === 'light' ? 'light' : 'dark';
    return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; ' +
      'script-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'">' +
      '<meta name="referrer" content="no-referrer"><style>:root{color-scheme:' + scheme + '}body{margin:14px;font:14px/1.5 system-ui;overflow-wrap:anywhere}' +
      'img,svg{max-width:100%}table{border-collapse:collapse}td,th{padding:4px 8px}pre{overflow:auto}</style><body>' + content;
  }
  function preview(source) {
    const box = el('div', { 'data-wb-visual': '' });
    let text;
    try { text = page(source); }
    catch {
      box.append(el('span', {}, tx('Preview too large. Open a shorter document.', 'Náhled je příliš velký. Otevři kratší dokument.')));
      return box;
    }
    const frame = el('iframe', { title, sandbox: '', referrerpolicy: 'no-referrer', tabindex: '0' });
    frame.srcdoc = text;
    box.append(frame, el('small', {}, limits));
    return box;
  }
  function control(source) {
    const box = el('details', { 'data-wb-render': '' }, el('summary', {}, title));
    box.ontoggle = () => {
      box.querySelector('[data-wb-visual]')?.remove();
      if (box.open) box.append(preview(source()));
    };
    return box;
  }
  const enabled = (code, lang = '') => /^(?:html?|svg)$/i.test(lang) ||
    /^\s*(?:<!doctype\s+html\b|<(?:html|svg|style|section|article|main|div|table)\b)/i.test(code);
  let checked = 0;
  function sync() {
    if (document.hidden || performance.now() - checked < 1000) return;
    checked = performance.now();
    const blocks = document.querySelectorAll('[data-component="markdown"] pre');
    for (let i = Math.max(0, blocks.length - 60); i < blocks.length; i++) {
      const pre = blocks[i];
      if (pre.nextElementSibling?.hasAttribute('data-wb-render')) continue;
      const code = pre.querySelector('code') || pre;
      const lang = pre.dataset.language || pre.dataset.lang || code.className?.match?.(/\blanguage-(html?|svg)\b/i)?.[1];
      if (enabled(code.textContent.slice(0, 100), lang)) pre.after(control(() => (pre.querySelector('code') || pre).textContent));
    }
  }
  return { preview, control, enabled, title, sync };
};
