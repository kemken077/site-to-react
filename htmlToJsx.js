import { parse } from 'node-html-parser';

// HTML attribute name -> React/JSX prop name.
const ATTR_MAP = {
  class: 'className', for: 'htmlFor', tabindex: 'tabIndex', readonly: 'readOnly',
  maxlength: 'maxLength', minlength: 'minLength', cellpadding: 'cellPadding',
  cellspacing: 'cellSpacing', colspan: 'colSpan', rowspan: 'rowSpan',
  contenteditable: 'contentEditable', crossorigin: 'crossOrigin', datetime: 'dateTime',
  enctype: 'encType', formaction: 'formAction', formenctype: 'formEncType',
  formmethod: 'formMethod', formnovalidate: 'formNoValidate', formtarget: 'formTarget',
  novalidate: 'noValidate', autocomplete: 'autoComplete', autofocus: 'autoFocus',
  autoplay: 'autoPlay', spellcheck: 'spellCheck', srcset: 'srcSet', usemap: 'useMap',
  accesskey: 'accessKey', acceptcharset: 'acceptCharset', inputmode: 'inputMode',
  srclang: 'srcLang', allowfullscreen: 'allowFullScreen', frameborder: 'frameBorder',
  marginwidth: 'marginWidth', marginheight: 'marginHeight',
  // common SVG presentation attributes
  'stroke-width': 'strokeWidth', 'stroke-linecap': 'strokeLinecap',
  'stroke-linejoin': 'strokeLinejoin', 'stroke-dasharray': 'strokeDasharray',
  'stroke-dashoffset': 'strokeDashoffset', 'stroke-opacity': 'strokeOpacity',
  'stroke-miterlimit': 'strokeMiterlimit', 'fill-opacity': 'fillOpacity',
  'fill-rule': 'fillRule', 'clip-path': 'clipPath', 'clip-rule': 'clipRule',
  'stop-color': 'stopColor', 'stop-opacity': 'stopOpacity', 'font-family': 'fontFamily',
  'font-size': 'fontSize', 'font-weight': 'fontWeight', 'text-anchor': 'textAnchor',
  'xlink:href': 'xlinkHref', 'xml:space': 'xmlSpace',
};

const BOOLEAN_ATTRS = new Set([
  'disabled', 'checked', 'selected', 'readonly', 'required', 'multiple', 'autofocus',
  'autoplay', 'controls', 'loop', 'muted', 'hidden', 'open', 'default', 'reversed',
  'async', 'defer', 'novalidate', 'formnovalidate', 'ismap', 'nomodule', 'playsinline',
]);

const VOID_ELEMENTS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

// Tags whose markup we drop from the React output (handled elsewhere or non-functional).
const SERIALIZE_SKIP = new Set([
  'script', 'noscript', 'template', 'style', 'link', 'meta', 'title', 'base',
]);

export function escapeText(text) {
  // Literal { and } must be escaped inside JSX text.
  return text.replace(/[{}]/g, (m) => `{'${m}'}`);
}

export function styleStringToObject(styleStr) {
  const obj = {};
  for (const decl of styleStr.split(';')) {
    const idx = decl.indexOf(':');
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim();
    const val = decl.slice(idx + 1).trim();
    if (!prop) continue;
    // Custom properties (--foo) keep their name; everything else is camelCased.
    const key = prop.startsWith('--')
      ? prop
      : prop.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    obj[key] = val;
  }
  return obj;
}

export function mapAttrName(name) {
  const lower = name.toLowerCase();
  if (lower.startsWith('data-') || lower.startsWith('aria-')) return name;
  return ATTR_MAP[lower] || ATTR_MAP[name] || name;
}

export function serializeAttr(name, value, tag) {
  const lower = name.toLowerCase();
  if (/^on[a-z]/.test(lower)) return ''; // inline JS handlers can't carry over
  if (lower === 'style') {
    const obj = styleStringToObject(value);
    if (Object.keys(obj).length === 0) return '';
    return `style={${JSON.stringify(obj)}}`;
  }
  if (BOOLEAN_ATTRS.has(lower)) return mapAttrName(name); // emit bare -> {true}
  let jsxName = mapAttrName(name);
  // Avoid React "controlled input without onChange" warnings on a static replica.
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    if (lower === 'value') jsxName = 'defaultValue';
    if (lower === 'checked') jsxName = 'defaultChecked';
  }
  const safe = String(value).replace(/"/g, '&quot;');
  return `${jsxName}="${safe}"`;
}

function serializeNode(node) {
  // Text node
  if (node.nodeType === 3) {
    const t = node.rawText;
    if (t == null) return '';
    if (/^\s*$/.test(t)) return /\s/.test(t) ? ' ' : '';
    return escapeText(t);
  }
  // Comment node
  if (node.nodeType === 8) {
    let c = node.rawText || '';
    c = c.replace(/^<!--/, '').replace(/-->$/, '').replace(/\*\//g, '*\\/');
    return `{/*${c}*/}`;
  }
  if (node.nodeType !== 1) return '';

  const tag = node.rawTagName ? node.rawTagName.toLowerCase() : '';
  if (!tag) return (node.childNodes || []).map(serializeNode).join('');
  if (SERIALIZE_SKIP.has(tag)) return '';

  const attrs = node.attributes || {};
  const attrStr = Object.entries(attrs)
    .map(([k, v]) => serializeAttr(k, v, tag))
    .filter(Boolean)
    .join(' ');
  const open = attrStr ? `<${tag} ${attrStr}` : `<${tag}`;
  if (VOID_ELEMENTS.has(tag)) return `${open} />`;
  const inner = (node.childNodes || []).map(serializeNode).join('');
  return `${open}>${inner}</${tag}>`;
}

function resolveUrl(u, base) {
  try {
    return new URL(u, base).href;
  } catch {
    return u;
  }
}

/**
 * Convert a fully-rendered HTML document into JSX + collected stylesheets.
 * @param {string} html  serialized DOM from Playwright (page.content())
 * @param {{ baseUrl: string, assets: Map, rewriteMap: Map }} ctx
 */
export function convert(html, { baseUrl, assets, rewriteMap }) {
  const root = parse(html, { comment: true });
  const localize = (abs) => rewriteMap.get(abs) || abs;

  const rewriteCssUrls = (css, base) =>
    css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (m, q, u) => {
      if (/^(data:|#)/i.test(u)) return m;
      return `url(${q}${localize(resolveUrl(u, base))}${q})`;
    });

  // --- head: title, description, and ordered stylesheet sources ---
  const head = root.querySelector('head');
  let title = '';
  let metaDescription = '';
  const cssSources = [];

  if (head) {
    const t = head.querySelector('title');
    if (t) title = t.text.trim();
    const md = head.querySelector('meta[name="description"]');
    if (md) metaDescription = md.getAttribute('content') || '';

    for (const node of head.childNodes) {
      if (node.nodeType !== 1) continue;
      const tag = node.rawTagName?.toLowerCase();
      if (tag === 'link' && (node.getAttribute('rel') || '').toLowerCase().includes('stylesheet')) {
        const href = node.getAttribute('href');
        if (!href) continue;
        const abs = resolveUrl(href, baseUrl);
        const asset = assets.get(abs);
        if (asset?.buffer) {
          cssSources.push({ css: rewriteCssUrls(asset.buffer.toString('utf8'), abs) });
        }
      } else if (tag === 'style') {
        cssSources.push({ css: rewriteCssUrls(node.text, baseUrl) });
      }
    }
  }

  const body = root.querySelector('body');

  // Inline <style> tags that live in the body.
  if (body) {
    for (const st of body.querySelectorAll('style')) {
      cssSources.push({ css: rewriteCssUrls(st.text, baseUrl) });
    }
  }

  // --- rewrite asset URLs across the body before serializing ---
  const rewriteNodeUrls = (node) => {
    if (node.nodeType !== 1) return;
    const tag = node.rawTagName?.toLowerCase();
    const setUrl = (attr, doLocalize) => {
      const v = node.getAttribute(attr);
      if (!v) return;
      const abs = resolveUrl(v, baseUrl);
      node.setAttribute(attr, doLocalize ? localize(abs) : abs);
    };
    if (['img', 'source', 'audio', 'video', 'track', 'embed', 'iframe'].includes(tag)) {
      setUrl('src', true);
      setUrl('poster', true);
      const ss = node.getAttribute('srcset');
      if (ss) {
        const rewritten = ss
          .split(',')
          .map((part) => {
            const seg = part.trim();
            if (!seg) return '';
            const [u, ...desc] = seg.split(/\s+/);
            return [localize(resolveUrl(u, baseUrl)), ...desc].join(' ');
          })
          .filter(Boolean)
          .join(', ');
        node.setAttribute('srcset', rewritten);
      }
    }
    // Keep navigation working by pointing links at the original absolute URLs.
    if (tag === 'a' || tag === 'area') setUrl('href', false);

    const style = node.getAttribute('style');
    if (style) node.setAttribute('style', rewriteCssUrls(style, baseUrl));

    for (const child of node.childNodes) rewriteNodeUrls(child);
  };

  if (body) for (const child of body.childNodes) rewriteNodeUrls(child);

  const appJsx = body ? body.childNodes.map(serializeNode).join('') : '';
  const bodyClass = body ? body.getAttribute('class') || '' : '';

  return { appJsx, bodyClass, title, metaDescription, cssSources };
}
