/**
 * Editor de texto enriquecido mínimo (sin escribir HTML): negrita, cursiva, subtítulo,
 * listas, cita y enlaces. El resultado SIEMPRE se sanitiza en el servidor con lista blanca.
 */
import { h, nextId } from '../ui.js';

// Misma lista blanca que el sanitizador del servidor (html-sanitizer.service.ts).
const ALLOWED_TAGS = new Set(['P', 'BR', 'STRONG', 'B', 'EM', 'I', 'U', 'A', 'UL', 'OL', 'LI', 'H3', 'H4', 'BLOCKQUOTE']);
const DROP_WITH_CONTENT = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'NOSCRIPT', 'TEXTAREA', 'SELECT']);
const XHTML = 'http://www.w3.org/1999/xhtml';
const SAFE_HREF = /^(https?:\/\/|\/(?!\/)|mailto:|tel:|#)/i;

/**
 * Copia el HTML al editor sin pasar por innerHTML: se analiza en un documento inerte (DOMParser no
 * ejecuta scripts ni carga imágenes) y solo se trasladan las etiquetas y enlaces permitidos.
 * Es una segunda barrera: el servidor ya sanitiza al guardar y al mostrar, y la CSP bloquea scripts en línea.
 */
function fillSafely(target, html) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const copy = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.nodeValue);
    if (node.nodeType !== Node.ELEMENT_NODE || node.namespaceURI !== XHTML) return null; // SVG, MathML y otros: fuera con su contenido
    const tag = node.tagName.toUpperCase();
    if (DROP_WITH_CONTENT.has(tag)) return null;
    const children = [...node.childNodes].map(copy).filter(Boolean);
    if (!ALLOWED_TAGS.has(tag)) {
      const frag = document.createDocumentFragment();
      frag.append(...children); // etiqueta no permitida: se conserva solo su contenido
      return frag;
    }
    const el = document.createElement(tag.toLowerCase());
    const href = tag === 'A' ? (node.getAttribute('href') || '').trim() : '';
    if (href && SAFE_HREF.test(href)) el.setAttribute('href', href);
    el.append(...children);
    return el;
  };
  const nodes = [...doc.body.childNodes].map(copy).filter(Boolean);
  target.replaceChildren(...nodes);
  if (!target.textContent.trim() && !target.querySelector('br')) target.replaceChildren(h('p', {}, h('br')));
}

const TOOLS = [
  ['bold', 'N', 'Negrita'],
  ['italic', 'C', 'Cursiva'],
  ['h3', 'T', 'Subtítulo'],
  ['insertUnorderedList', '• Lista', 'Lista con viñetas'],
  ['insertOrderedList', '1. Lista', 'Lista numerada'],
  ['blockquote', '❝', 'Cita'],
  ['link', 'Enlace', 'Insertar enlace'],
  ['unlink', 'Quitar enlace', 'Quitar enlace'],
];

export function richText(label, html = '', { required = false, help = '' } = {}) {
  const id = nextId('editor');
  const area = h('div', { class: 'rte__area', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': `${id}-label`, id });
  fillSafely(area, html);
  const bar = h(
    'div',
    { class: 'rte__bar', role: 'toolbar', 'aria-label': `Formato de ${label}` },
    TOOLS.map(([cmd, text, title]) =>
      h('button', { type: 'button', title, 'aria-label': title, onmousedown: (e) => e.preventDefault(), onclick: () => exec(cmd) }, text),
    ),
  );
  function exec(cmd) {
    area.focus();
    if (cmd === 'h3' || cmd === 'blockquote') document.execCommand('formatBlock', false, cmd);
    else if (cmd === 'link') {
      const url = prompt('Dirección del enlace (https://…, /ruta interna, mailto: o tel:)');
      if (url && /^(https?:\/\/|\/(?!\/)|mailto:|tel:|#)/i.test(url.trim())) document.execCommand('createLink', false, url.trim());
    } else document.execCommand(cmd);
  }
  area.addEventListener('paste', (e) => {
    // pegar como texto plano evita estilos y HTML ajenos
    e.preventDefault();
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'));
  });
  const el = h(
    'div',
    { class: 'field rte' },
    h('span', { class: 'label', id: `${id}-label` }, label, required ? ' *' : ''),
    bar,
    area,
    help ? h('small', {}, help) : null,
  );
  return {
    el,
    get value() {
      return area.innerHTML;
    },
    focus: () => area.focus(),
  };
}
