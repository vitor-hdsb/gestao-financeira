/**
 * NEXUS FINANCE | UTILITÁRIOS COMPARTILHADOS (utils.js)
 * Datas no fuso LOCAL (nunca UTC) e escape de HTML.
 */

const pad2 = (n) => String(n).padStart(2, '0');

/** Data local no formato YYYY-MM-DD (não usa toISOString, que é UTC). */
export function localISODate(date = new Date()) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Mês local no formato YYYY-MM. */
export function localMonth(date = new Date()) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

/** Soma `offset` meses a um mês 'YYYY-MM' sem depender de fuso horário. */
export function offsetMonth(baseMonthStr, offset) {
    const [y, m] = baseMonthStr.split('-').map(Number);
    const total = y * 12 + (m - 1) + offset;
    const ny = Math.floor(total / 12);
    const nm = (total % 12 + 12) % 12 + 1;
    return `${ny}-${pad2(nm)}`;
}

/** Desloca uma data 'YYYY-MM-DD' em N meses (mantendo o dia, limitado ao fim do mês destino). */
export function shiftDateMonths(dateStr, offset) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const target = offsetMonth(`${y}-${pad2(m)}`, offset);
    const [ty, tm] = target.split('-').map(Number);
    const lastDay = new Date(ty, tm, 0).getDate();
    return `${target}-${pad2(Math.min(d, lastDay))}`;
}

/** Escapa texto para uso seguro em innerHTML / atributos HTML. */
export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/** Converte para número finito, ou devolve `fallback` (permite 0 como valor válido). */
export function toNumber(value, fallback) {
    const n = parseFloat(value);
    return Number.isFinite(n) ? n : fallback;
}

/** Remove valores `undefined` (o Firestore rejeita `undefined`). */
export function stripUndefined(obj) {
    return JSON.parse(JSON.stringify(obj));
}
