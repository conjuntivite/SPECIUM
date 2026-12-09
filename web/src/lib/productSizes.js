export const MOUNT_LABELS = { rail19: 'Trilho 19"', shelf: 'Bandeja (rack)', plate: 'Chapa (quadro)', floor: 'Piso', side: 'Lateral' }

const toText = (v) => (v == null ? '' : String(v))
const emptyDims = { width: '', height: '', depth: '', mount: '', units: '' }
const emptyBox = { kind: 'none', units: '', depth: '', width: '', height: '' }

export const dimsForm = (d) => (d ? { width: toText(d.width), height: toText(d.height), depth: toText(d.depth), mount: d.mount, units: toText(d.units) } : emptyDims)
export const boxForm = (b) => (b ? { kind: b.kind, units: toText(b.units), depth: toText(b.depth), width: toText(b.width), height: toText(b.height) } : emptyBox)

// Tudo vazio = null (apaga a ficha gravada); validação fina é do servidor.
export function dimsPayload(d) {
  if (!d.width && !d.height && !d.depth && !d.mount) return null
  return { width: d.width, height: d.height, depth: d.depth, mount: d.mount, ...(d.mount === 'rail19' && d.units ? { units: d.units } : {}) }
}
export function boxPayload(b) {
  if (b.kind === 'rack') return { kind: 'rack', units: b.units, depth: b.depth, ...(b.width ? { width: b.width } : {}) }
  if (b.kind === 'panel') return { kind: 'panel', width: b.width, height: b.height, depth: b.depth }
  return null
}

// Resumo pra lista de produtos: "158×27×100 mm · Bandeja (rack)" / "Rack 8U · 450 mm".
export function sizeSummary(product) {
  const d = product.dimensions
  const b = product.enclosure
  if (b?.kind === 'rack') return `Rack ${b.units}U · ${b.depth} mm`
  if (b?.kind === 'panel') return `Quadro ${b.width}×${b.height}×${b.depth} mm`
  if (d) return `${d.width}×${d.height}×${d.depth} mm · ${MOUNT_LABELS[d.mount]}${d.units ? ` ${d.units}U` : ''}`
  return ''
}
