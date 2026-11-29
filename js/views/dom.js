// Mini-Helfer zum Erzeugen von DOM-Elementen:  h('div.klasse#id', { onclick }, 'Text', kind)
export function h(spec, attrs, ...children) {
  if (attrs == null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    if (attrs != null) children.unshift(attrs);
    attrs = {};
  }
  const [, tag = 'div', rest = ''] = /^([a-z0-9]*)(.*)$/i.exec(spec);
  const el = document.createElement(tag || 'div');
  for (const part of rest.match(/[.#][^.#]+/g) ?? []) {
    if (part[0] === '.') el.classList.add(part.slice(1));
    else el.id = part.slice(1);
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && k !== 'list' && k !== 'form') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const cls = (...names) => names.filter(Boolean).join('.');

/** Timer-Leiste, die automatisch herunterzählt (siehe tickTimers in app.js) */
export function timerBar(remainingMs, totalSec) {
  if (remainingMs == null) return null;
  const deadline = performance.now() + remainingMs;
  return h('div', h('div.timer', h('div', { dataset: { deadline, total: totalSec * 1000 } })), h('div.timer-text', { dataset: { deadline } }));
}

export function tickTimers() {
  const now = performance.now();
  for (const el of document.querySelectorAll('[data-deadline]')) {
    const left = Math.max(0, Number(el.dataset.deadline) - now);
    if (el.classList.contains('timer-text')) el.textContent = `${Math.ceil(left / 1000)} s`;
    else el.style.width = `${Math.min(100, (left / Number(el.dataset.total)) * 100)}%`;
  }
}
