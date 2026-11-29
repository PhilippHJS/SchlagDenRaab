// Zahlen- und Wertformatierung (Server + Browser)

const nf = (decimals) =>
  new Intl.NumberFormat('de-DE', { maximumFractionDigits: decimals, minimumFractionDigits: 0 });

export function formatNumber(value, decimals = 0) {
  if (value == null || Number.isNaN(value)) return '–';
  return nf(decimals).format(value);
}

export function formatYear(y) {
  if (y == null) return '–';
  return y < 0 ? `${-y} v. Chr.` : String(y);
}

/** Formatiert einen Wert inkl. Einheit, z. B. „4.806 m“, „1990“, „83.200.000 Einwohner“ */
export function formatValue(value, { unit = '', kind = 'number', decimals = 0 } = {}) {
  if (kind === 'year') return formatYear(value);
  const n = formatNumber(value, decimals);
  return unit ? `${n} ${unit}` : n;
}

/** Liest eine deutsch eingegebene Zahl: „1.234,5“ → 1234.5, „-300“ → -300 */
export function parseGermanNumber(text) {
  let s = String(text ?? '').trim().replace(/\s+/g, '').replace(/[’'`]/g, '');
  if (!s) return null;
  let neg = false;
  if (/^[-−–]/.test(s)) {
    neg = true;
    s = s.slice(1);
  }
  if (/v\.?chr\.?$/i.test(s)) {
    neg = true;
    s = s.replace(/v\.?chr\.?$/i, '');
  }
  // Tausenderpunkte entfernen, Komma als Dezimaltrenner
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : null;
}
