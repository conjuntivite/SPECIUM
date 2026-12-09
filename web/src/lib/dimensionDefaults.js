// Medidas padrão (mm) por tipo de equipamento, usadas quando o produto não tem ficha de dimensões.
// Todos os valores são PROVISÓRIOS: o usuário vai analisar os equipamentos reais e definir depois.
// Cada regra: casa o título normalizado (minúsculo, sem acento); a primeira que casar vence.

export const normalize = (text) => String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const number = (t, re) => Number(t.match(re)?.[1] || 0)
const ports = (t) => number(t, /(\d+)\s*p(?:ortas?)?\b/)
const channels = (t) => number(t, /(\d+)\s*(?:canais|canal|ch)\b/)

const RULES = [
  [/\bregua\b/, () => ({ width: 482, height: 44, depth: 60, mount: 'rail19', units: 1 })], // provisório
  [/\borganizador\b/, () => ({ width: 482, height: 44, depth: 60, mount: 'rail19', units: 1 })], // provisório
  [/\bpatch\s*panel\b/, () => ({ width: 482, height: 44, depth: 90, mount: 'rail19', units: 1 })], // provisório
  [/\bswitch\b/, (t) => (ports(t) >= 16
    ? { width: 440, height: 44, depth: 200, mount: 'rail19', units: 1 } // provisório
    : ports(t) > 5
      ? { width: 158, height: 27, depth: 100, mount: 'shelf' } // provisório
      : { width: 100, height: 25, depth: 70, mount: 'shelf' })], // provisório
  [/\b(dvr|nvr|gravador)\b/, (t) => (channels(t) >= 32
    ? { width: 380, height: 55, depth: 300, mount: 'shelf' } // provisório
    : channels(t) >= 16
      ? { width: 360, height: 55, depth: 260, mount: 'shelf' } // provisório
      : { width: 260, height: 45, depth: 230, mount: 'shelf' })], // provisório
  [/\bnobreak\b/, () => ({ width: 100, height: 150, depth: 290, mount: 'shelf' })], // provisório
  [/\bbateria\b/, (t) => (number(t, /(\d+)\s*ah\b/) >= 18
    ? { width: 181, height: 167, depth: 77, mount: 'floor' } // provisório
    : { width: 151, height: 94, depth: 65, mount: 'floor' })], // provisório
  [/\bplaca\b.*\bfonte\b/, () => ({ width: 120, height: 110, depth: 40, mount: 'plate' })], // provisório
  [/\bcolmeia\b/, () => ({ width: 160, height: 100, depth: 40, mount: 'plate' })], // provisório
  [/\bfonte\b/, () => ({ width: 100, height: 60, depth: 40, mount: 'plate' })], // provisório
  [/\bcontroladora\b/, () => ({ width: 150, height: 100, depth: 60, mount: 'plate' })], // provisório
  [/\b(rele|modulo)\b/, () => ({ width: 20, height: 80, depth: 70, mount: 'plate' })], // provisório
]

export function defaultDimensionsFor(title) {
  const t = normalize(title)
  const rule = RULES.find(([re]) => re.test(t))
  return rule ? rule[1](t) : null
}
