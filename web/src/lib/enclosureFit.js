// Regras de encaixe de equipamentos numa caixa: rack (por U) ou quadro de comando (por mm).
// Módulo puro (sem React/three) — testado em test/enclosureFit.test.js. Medidas em mm.
// Spec: docs/superpowers/specs/2026-12-09-encaixe-rack-quadro-3d-design.md
import { defaultDimensionsFor } from './dimensionDefaults.js'

export const U_MM = 44.45
export const TRAY_MM = 8 // espessura da bandeja
export const GAP_MM = 10 // folga entre itens lado a lado
export const DUCT_MM = 50 // eletrocalha do quadro (altura e largura)
export const DEFAULT_RACK_WIDTH = 430 // largura útil da bandeja quando o rack não tem a medida
export const RACK_SPARE_U = 1 // folga obrigatória no rack

// Unit = uma peça física: { key: '<itemId>:<n>', itemId, title, dims | null, estimated }.
// Ordem da medida: ficha do produto > padrão pelo título (estimada) > sem medida.
export function resolveUnits(children, specsByTitle) {
  return children.flatMap((item) => {
    const own = specsByTitle.get(item.title)
    const dims = own || defaultDimensionsFor(item.title)
    return Array.from({ length: Math.max(0, item.quantity || 0) }, (_, n) => ({
      key: `${item.id}:${n}`, itemId: item.id, title: item.title, dims: dims || null, estimated: !own && !!dims,
    }))
  })
}

// Mantém a arrumação salva em dia com o orçamento: tira peças que sumiram, põe as novas no
// primeiro espaço livre, sem reordenar o resto (a ordem pode ser do consultor).
export function syncLayout(layout, units, kind) {
  const live = new Set(units.map((u) => u.key))
  if (kind === 'rack') {
    const slots = layout.slots.map((s) => ({ ...s, keys: s.keys.filter((k) => live.has(k)) })).filter((s) => s.keys.length)
    const placed = new Set(slots.flatMap((s) => s.keys))
    units.filter((u) => u.dims && !placed.has(u.key)).forEach((u) => {
      slots.push({ unit: firstFreeU(slots, units, rackHeightU([u])), keys: [u.key] })
    })
    return { ...layout, slots }
  }
  const rows = layout.rows.map((r) => r.filter((k) => live.has(k))) // faixa vazia fica: só o consultor remove
  const floor = layout.floor.filter((k) => live.has(k))
  const placed = new Set([...rows.flat(), ...floor])
  units.filter((u) => u.dims && u.dims.mount !== 'side' && !placed.has(u.key)).forEach((u) => {
    if (u.dims.mount === 'floor') floor.push(u.key)
    else if (rows.length) rows[rows.length - 1].push(u.key)
    else rows.push([u.key])
  })
  return { ...layout, rows, floor }
}

// U que uma peça ou bandeja ocupa no rack. Trilho 19" usa o próprio U; o resto vai em bandeja.
export function rackHeightU(slotUnits) {
  const dims = slotUnits.map((u) => u.dims).filter(Boolean)
  if (dims.length === 1 && dims[0].mount === 'rail19') return dims[0].units ?? Math.ceil(dims[0].height / U_MM)
  const tallest = Math.max(0, ...dims.map((d) => d.height))
  return Math.max(1, Math.ceil((tallest + TRAY_MM) / U_MM))
}

function firstFreeU(slots, units, height) {
  const byKey = new Map(units.map((u) => [u.key, u]))
  const taken = new Set()
  slots.forEach((s) => {
    const h = rackHeightU(s.keys.map((k) => byKey.get(k)).filter(Boolean))
    for (let i = 0; i < h; i++) taken.add(s.unit + i)
  })
  for (let u = 1; ; u++) {
    if (Array.from({ length: height }, (_, i) => u + i).every((x) => !taken.has(x))) return u
  }
}
