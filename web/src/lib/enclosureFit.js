// Regras de encaixe de equipamentos numa caixa: rack (por U) ou quadro de comando (por mm).
// Módulo puro (sem React/three) — testado em test/enclosureFit.test.js. Medidas em mm.
// Spec: docs/superpowers/specs/2026-12-09-encaixe-rack-quadro-3d-design.md
import { defaultDimensionsFor, normalize } from './dimensionDefaults.js'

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
export function syncLayout(layout, units, kind, enclosure) {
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
  const byKey = new Map(orientUnits(units, layout).map((x) => [x.key, x]))
  units.filter((u) => u.dims && panelMount(u) !== 'side' && !placed.has(u.key)).forEach((u) => {
    if (panelMount(u) === 'floor') return floor.push(u.key)
    const fits = (row) => rowWidth([...row.map((k) => byKey.get(k)).filter((x) => x?.dims), u]) <= panelRowLimit(enclosure, layout)
    const row = rows.find(fits)
    if (row) row.push(u.key)
    else rows.push([u.key])
  })
  return { ...layout, rows, floor }
}

// Onde a peça vai no quadro: piso, parede lateral ou chapa. A régua de 19" (1U no rack) vai na
// lateral do quadro, como nas montagens da empresa; o resto que não é piso/lateral vai na chapa.
export function panelMount(u) {
  const { mount } = u.dims
  if (mount === 'floor' || mount === 'side') return mount
  if (mount === 'rail19' && /\bregua\b/.test(normalize(u.title))) return 'side'
  return 'plate'
}

// U que uma peça ou bandeja ocupa no rack. Trilho 19" usa o próprio U; o resto vai em bandeja.
export function rackHeightU(slotUnits) {
  const dims = slotUnits.map((u) => u.dims).filter(Boolean)
  if (dims.length === 1 && dims[0].mount === 'rail19') return dims[0].units ?? Math.ceil(dims[0].height / U_MM)
  const tallest = Math.max(0, ...dims.map((d) => d.height))
  return Math.max(1, Math.ceil((tallest + TRAY_MM) / U_MM))
}

export function firstFreeU(slots, units, height) {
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

// ---------- Rack ----------

const RAIL_ORDER = [/\bregua\b/, /\b(switch|patch\s*panel)\b/, /\borganizador\b/]
const railRank = (u) => { const i = RAIL_ORDER.findIndex((re) => re.test(normalize(u.title))); return i < 0 ? RAIL_ORDER.length : i }
const isNobreak = (u) => /\bnobreak\b/.test(normalize(u.title))
const rackWidth = (enclosure) => enclosure.width ?? DEFAULT_RACK_WIDTH
const rowWidth = (list) => list.reduce((sum, u) => sum + u.dims.width, 0) + GAP_MM * Math.max(0, list.length - 1)

// Agrupa peças lado a lado em linhas de largura `limit` (first-fit decreasing, mais altas primeiro).
// Peça mais larga que o limite ganha linha própria — o veredito acusa, a arrumação não trava.
function packRows(list, limit) {
  const rows = []
  ;[...list].sort((a, b) => b.dims.height - a.dims.height).forEach((u) => {
    const row = rows.find((r) => rowWidth([...r, u]) <= limit)
    if (row) row.push(u)
    else rows.push([u])
  })
  return rows
}

// Arrumação automática: trilho 19" em cima (régua, switch/patch panel, organizador), depois as
// bandejas; a bandeja com nobreak (mais pesado) vai por último, embaixo.
export function autoRackLayout(units, enclosure) {
  const measured = units.filter((u) => u.dims)
  const rails = measured.filter((u) => u.dims.mount === 'rail19').sort((a, b) => railRank(a) - railRank(b))
  const trays = packRows(measured.filter((u) => u.dims.mount !== 'rail19'), rackWidth(enclosure))
    .sort((a, b) => a.some(isNobreak) - b.some(isNobreak))
  let next = 1
  const slots = [...rails.map((u) => [u]), ...trays].map((group) => {
    const slot = { unit: next, keys: group.map((u) => u.key) }
    next += rackHeightU(group)
    return slot
  })
  return { slots, edited: false }
}

const slotUnits = (slot, byKey) => slot.keys.map((k) => byKey.get(k)).filter((u) => u?.dims)

export function rackUsedU(layout, units) {
  const byKey = new Map(units.map((u) => [u.key, u]))
  return layout.slots.reduce((sum, s) => sum + rackHeightU(slotUnits(s, byKey)), 0)
}

// Pontos comuns aos dois vereditos: peças sem medida, estimadas e a mais funda.
function baseVerdict(units, enclosure) {
  const missing = [...new Set(units.filter((u) => !u.dims).map((u) => u.title))]
  const measured = units.filter((u) => u.dims)
  const deepestUnit = measured.reduce((max, u) => (!max || u.dims.depth > max.dims.depth ? u : max), null)
  const problems = measured.filter((u) => u.dims.depth > enclosure.depth)
    .map((u) => `${u.title} com ${u.dims.depth} mm > ${enclosure.depth} mm de profundidade`)
  return {
    complete: missing.length === 0, missing, problems,
    estimatedCount: measured.filter((u) => u.estimated).length,
    deepest: deepestUnit ? { title: deepestUnit.title, depth: deepestUnit.dims.depth } : null,
  }
}

function finishVerdict(base, okText, enclosure) {
  const fits = base.complete && base.problems.length === 0
  const estimated = base.estimatedCount ? ` (medidas estimadas em ${base.estimatedCount} itens)` : ''
  const deep = base.deepest ? ` · mais fundo ${base.deepest.depth} mm ≤ ${enclosure.depth} mm` : ''
  const summary = !base.complete ? `Incompleto — cadastre as medidas de: ${base.missing.join(', ')}`
    : fits ? `${okText}${deep} ✓ cabe${estimated}`
      : `✗ não cabe: ${base.problems.join(' · ')}${estimated}`
  return { ...base, fits, summary }
}

export function checkRack(layout, units, enclosure) {
  const byKey = new Map(units.map((u) => [u.key, u]))
  const base = baseVerdict(units, enclosure)
  const width = rackWidth(enclosure)
  const taken = new Map()
  let maxEnd = 0
  layout.slots.forEach((slot) => {
    const group = slotUnits(slot, byKey)
    if (!group.length) return
    const h = rackHeightU(group)
    if (group.length > 1 || group[0].dims.mount !== 'rail19') {
      const w = rowWidth(group)
      if (w > width) base.problems.push(`bandeja com ${group.map((u) => u.title).join(' + ')} tem ${w} mm > ${width} mm de largura`)
    }
    for (let i = 0; i < h; i++) {
      const u = slot.unit + i
      if (taken.has(u)) base.problems.push(`${group[0].title} sobrepõe ${taken.get(u)} no U${u}`)
      else taken.set(u, group[0].title)
    }
    maxEnd = Math.max(maxEnd, slot.unit + h - 1)
  })
  const used = rackUsedU(layout, units)
  const lacking = Math.max(used + RACK_SPARE_U - enclosure.units, maxEnd - enclosure.units)
  if (lacking > 0) base.problems.unshift(`faltam ${lacking}U`)
  return finishVerdict(base, `${used} de ${enclosure.units}U (${RACK_SPARE_U}U de folga)`, enclosure)
}

// Menor rack (U, depois profundidade) que comporta; nenhum → o maior, com o motivo; sem racks → null.
export function chooseRack(units, candidates) {
  const racks = candidates.filter((c) => c.enclosure?.kind === 'rack')
    .sort((a, b) => a.enclosure.units - b.enclosure.units || a.enclosure.depth - b.enclosure.depth)
  if (!racks.length) return null
  const tried = racks.map((box) => {
    const layout = autoRackLayout(units, box.enclosure)
    return { title: box.title, enclosure: box.enclosure, layout, verdict: checkRack(layout, units, box.enclosure) }
  })
  return tried.find((t) => t.verdict.fits) || tried.at(-1)
}

// ---------- Quadro de comando ----------
// Chapa no fundo; eletrocalhas de DUCT_MM nas laterais e entre as faixas (uma em cima, uma abaixo de
// cada faixa). Itens de chapa lado a lado nas faixas; baterias no piso; régua (`side`) na parede lateral.

// Eletrocalhas em posições fixas que o consultor liga/desliga no 3D: 'h<i>' acima da faixa i ('h<n>'
// abaixo da última), 'left' e 'right'. Quadro novo começa sem nenhuma; arrumação editada antes das
// posições (layout.ducts, todas ou nenhuma) é lida como estava.
// shortcut: 'h<i>' segue o índice da faixa; remover faixa do meio desloca as calhas de baixo, rever se incomodar.
const allDucts = (layout) => [...layout.rows.map((_, i) => `h${i}`), `h${layout.rows.length}`, 'left', 'right']
export const ductSlots = (layout) => new Set(layout?.ductSlots ?? (layout?.edited && layout.ducts !== false ? allDucts(layout) : []))
export const panelRowLimit = (enclosure, layout) => {
  const d = ductSlots(layout)
  return enclosure.width - DUCT_MM * (d.has('left') + d.has('right'))
}
export const toggleDuct = (layout, slot) => {
  const d = ductSlots(layout)
  if (!d.delete(slot)) d.add(slot)
  return { ...layout, ductSlots: [...d], edited: true }
}
// Checkbox da lista: liga todas se não há nenhuma, senão tira todas.
export const toggleDucts = (layout) => ({ ...layout, ductSlots: ductSlots(layout).size ? [] : allDucts(layout), edited: true })

// Peça deitada na chapa (ex.: DVR com o fundo encostado na chapa): altura e profundidade trocam.
export const toggleLying = (layout, key) => {
  const lying = layout.lying ?? []
  return { ...layout, lying: lying.includes(key) ? lying.filter((k) => k !== key) : [...lying, key], edited: true }
}
export const orientUnits = (units, layout) => (layout?.lying?.length
  ? units.map((u) => (u.dims && layout.lying.includes(u.key) ? { ...u, lyingDown: true, dims: { ...u.dims, height: u.dims.depth, depth: u.dims.height } } : u))
  : units)
const tallest = (list) => Math.max(0, ...list.map((u) => u.dims.height))

export function autoPanelLayout(units, enclosure) {
  const measured = units.filter((u) => u.dims && panelMount(u) !== 'side')
  const rows = packRows(measured.filter((u) => panelMount(u) === 'plate'), panelRowLimit(enclosure))
  return { rows: rows.map((r) => r.map((u) => u.key)), floor: measured.filter((u) => panelMount(u) === 'floor').map((u) => u.key), edited: false }
}

export function checkPanel(layout, rawUnits, enclosure) {
  const units = orientUnits(rawUnits, layout)
  const byKey = new Map(units.map((u) => [u.key, u]))
  const pick = (keys) => keys.map((k) => byKey.get(k)).filter((u) => u?.dims)
  const base = baseVerdict(units, enclosure)
  const limit = panelRowLimit(enclosure, layout)
  const rows = layout.rows.map(pick)
  const floor = pick(layout.floor)
  const ducts = ductSlots(layout)
  const hDucts = layout.rows.filter((_, i) => ducts.has(`h${i}`)).length + ducts.has(`h${layout.rows.length}`)
  const height = hDucts * DUCT_MM + rows.reduce((sum, r) => sum + tallest(r), 0) + tallest(floor)
  const widths = rows.map((r) => (r.length ? rowWidth(r) : 0))
  widths.forEach((w, i) => { if (w > limit) base.problems.push(`faixa ${i + 1} com ${w} mm > ${limit} mm de largura`) })
  const floorWidth = floor.length ? rowWidth(floor) : 0
  if (floorWidth > enclosure.width) base.problems.push(`piso com ${floorWidth} mm > ${enclosure.width} mm de largura`)
  if (height > enclosure.height) base.problems.unshift(`altura ${height} mm > ${enclosure.height} mm`)
  const fullest = Math.max(0, ...widths)
  const okText = `Altura ${height} de ${enclosure.height} mm${rows.length ? ` · faixa mais cheia ${fullest} de ${limit} mm` : ''}`
  return finishVerdict(base, okText, enclosure)
}

// Menor quadro (área da chapa, depois profundidade) que comporta; nenhum → o maior; sem quadros → null.
export function choosePanel(units, candidates) {
  const area = (e) => e.width * e.height
  const panels = candidates.filter((c) => c.enclosure?.kind === 'panel')
    .sort((a, b) => area(a.enclosure) - area(b.enclosure) || a.enclosure.depth - b.enclosure.depth)
  if (!panels.length) return null
  const tried = panels.map((box) => {
    const layout = autoPanelLayout(units, box.enclosure)
    return { title: box.title, enclosure: box.enclosure, layout, verdict: checkPanel(layout, units, box.enclosure) }
  })
  return tried.find((t) => t.verdict.fits) || tried.at(-1)
}

// ---------- Estado da caixa no mapa ----------
const RULES_BY_KIND = {
  rack: { auto: autoRackLayout, check: checkRack, choose: chooseRack },
  panel: { auto: autoPanelLayout, check: checkPanel, choose: choosePanel },
}

// Tudo o que o balão/janela do mapa precisa sobre um item container que é caixa (rack/quadro):
// peças dentro dele, arrumação (a salva no marcador, mantida em dia, ou a automática), veredito com
// a caixa atual e, sem arrumação salva, a menor caixa cadastrada que comporta (`suggested`).
// catalog = { specsByTitle: Map<título, dimensions>, boxes: [{ title, enclosure }] }. Não é caixa → null.
export function enclosureState(item, children, marker, catalog) {
  const current = catalog.boxes.find((b) => b.title === item.title)
  if (!current) return null
  const kind = current.enclosure.kind
  const rules = RULES_BY_KIND[kind]
  const units = resolveUnits(children, catalog.specsByTitle)
  if (!units.length) return { kind, current, units, layout: null, verdict: null, suggested: null }
  // Só a arrumação que o consultor editou é mantida; a automática é refeita para a caixa atual.
  const saved = marker.enclosureLayout?.edited ? marker.enclosureLayout : null
  const layout = saved ? syncLayout(saved, units, kind, current.enclosure) : rules.auto(units, current.enclosure)
  const verdict = rules.check(layout, units, current.enclosure)
  const best = saved ? null : rules.choose(units, catalog.boxes)
  const suggested = best && best.title !== current.title ? { title: best.title, verdict: best.verdict, layout: best.layout } : null
  return { kind, current, units, layout, verdict, suggested }
}

// Arrumação automática para a caixa dada (botão "Refazer arrumação automática").
export const autoLayout = (kind, units, enclosure) => RULES_BY_KIND[kind].auto(units, enclosure)
export const checkLayout = (kind, layout, units, enclosure) => RULES_BY_KIND[kind].check(layout, units, enclosure)

// ---------- Edição da arrumação do rack (lista ao lado do 3D) ----------
const withoutKey = (slots, key) => slots.map((s) => ({ ...s, keys: s.keys.filter((k) => k !== key) })).filter((s) => s.keys.length)

// Peça vai sozinha para um slot novo começando no U escolhido (sobreposição o veredito acusa).
export const moveRackUnit = (layout, key, unit) => ({ ...layout, slots: [...withoutKey(layout.slots, key), { unit, keys: [key] }], edited: true })

// Slots são identificados pelo índice: dois podem começar no mesmo U (o veredito acusa a sobreposição).
// Peça entra lado a lado na bandeja de índice `index`.
export function joinRackSlot(layout, key, index) {
  const target = layout.slots[index]
  if (!target || target.keys.includes(key)) return layout
  const slots = layout.slots
    .map((s) => (s === target ? { ...s, keys: [...s.keys, key] } : { ...s, keys: s.keys.filter((k) => k !== key) }))
    .filter((s) => s.keys.length)
  return { ...layout, slots, edited: true }
}

export const shiftRackSlot = (layout, index, delta) => ({
  ...layout, edited: true,
  slots: layout.slots.map((s, i) => (i === index ? { ...s, unit: Math.max(1, s.unit + delta) } : s)),
})

// ---------- Edição da arrumação do quadro ----------
// Destino: { row: i, index? } | { floor: true } | { newRow: true }. Sem index, vai para o fim da faixa.
// Faixa que esvazia fica (o consultor remove).
export function movePanelUnit(layout, key, target) {
  const rows = layout.rows.map((r) => r.filter((k) => k !== key))
  const floor = layout.floor.filter((k) => k !== key)
  if (target.floor) floor.push(key)
  else if (target.newRow) rows.push([key])
  else rows[target.row].splice(target.index ?? rows[target.row].length, 0, key)
  return { ...layout, rows, floor, edited: true }
}

export const removePanelRow = (layout, index) => (layout.rows[index]?.length ? layout
  : { ...layout, rows: layout.rows.filter((_, i) => i !== index), edited: true })
