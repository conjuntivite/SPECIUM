import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowDown, faArrowUp, faUpRightFromSquare } from '@fortawesome/free-solid-svg-icons'
import { Button } from '@/components/ui/button'
import { firstFreeU, joinRackSlot, moveRackUnit, rackHeightU, shiftRackSlot } from '@/lib/enclosureFit'

const DRAG_TYPE = 'text/x-enclosure-unit'
const isTray = (parts) => !(parts.length === 1 && parts[0].dims.mount === 'rail19')

function Chip({ unit, readOnly, onSplit }) {
  return (
    <span
      draggable={!readOnly}
      onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, unit.key)}
      className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-xs"
      style={readOnly ? undefined : { cursor: 'grab' }}
    >
      {unit.title}
      {unit.estimated ? <span className="text-[var(--warning)]">· estimada</span> : null}
      {onSplit && !readOnly ? (
        <button type="button" onClick={onSplit} aria-label={`Tirar ${unit.title} da bandeja`} className="text-muted-foreground hover:text-foreground">
          <FontAwesomeIcon icon={faUpRightFromSquare} className="size-3" />
        </button>
      ) : null}
    </span>
  )
}

// Lista U a U (U1 = topo). Arrastar uma peça para um U livre cria um slot ali; soltar numa bandeja
// coloca lado a lado. Setas sobem/descem o slot inteiro. Toda mudança marca a arrumação como editada.
export function RackLayoutList({ layout, units, enclosure, readOnly, onChange }) {
  const byKey = new Map(units.map((u) => [u.key, u]))
  const slots = layout.slots
    .map((slot, index) => ({ slot, index, parts: slot.keys.map((k) => byKey.get(k)).filter((u) => u?.dims) }))
    .filter((s) => s.parts.length)
    .map((s) => ({ ...s, height: rackHeightU(s.parts) }))
  const covered = new Set(slots.flatMap(({ slot, height }) => Array.from({ length: height }, (_, i) => slot.unit + i)))
  const total = Math.max(enclosure.units, ...covered)
  const dropKey = (e) => e.dataTransfer.getData(DRAG_TYPE)
  const allowDrop = readOnly ? undefined : (e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault() }

  const rows = []
  for (let u = 1; u <= total; u++) {
    const outside = (end) => (end > enclosure.units ? 'border-[var(--negative)]' : 'border-border')
    const starting = slots.filter((s) => s.slot.unit === u)
    starting.forEach(({ slot, index, parts, height }) => {
      const tray = isTray(parts)
      rows.push(
        <li
          key={`s${slot.unit}-${slot.keys[0]}`}
          onDragOver={tray && !readOnly ? allowDrop : undefined}
          onDrop={tray && !readOnly ? (e) => {
            const key = dropKey(e)
            if (key && byKey.get(key)?.dims?.mount !== 'rail19') onChange(joinRackSlot(layout, key, index))
          } : undefined}
          className={`flex items-center gap-2 rounded-md border ${outside(u + height - 1)} bg-muted/40 p-1.5`}
        >
          <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">U{u}{height > 1 ? `–${u + height - 1}` : ''}</span>
          <span className="flex min-w-0 flex-1 flex-wrap gap-1">
            {parts.map((p) => (
              <Chip
                key={p.key}
                unit={p}
                readOnly={readOnly}
                onSplit={tray && parts.length > 1 ? () => onChange(moveRackUnit(layout, p.key, firstFreeU(layout.slots.map((s) => (s === slot ? { ...s, keys: s.keys.filter((k) => k !== p.key) } : s)), units, rackHeightU([p])))) : null}
              />
            ))}
            {tray ? <span className="text-xs text-muted-foreground">bandeja</span> : null}
          </span>
          {readOnly ? null : (
            <span className="flex shrink-0 gap-0.5">
              <Button type="button" size="icon-xs" variant="ghost" aria-label="Subir" disabled={slot.unit <= 1} onClick={() => onChange(shiftRackSlot(layout, index, -1))}>
                <FontAwesomeIcon icon={faArrowUp} />
              </Button>
              <Button type="button" size="icon-xs" variant="ghost" aria-label="Descer" onClick={() => onChange(shiftRackSlot(layout, index, 1))}>
                <FontAwesomeIcon icon={faArrowDown} />
              </Button>
            </span>
          )}
        </li>,
      )
    })
    if (!starting.length && !covered.has(u)) {
      rows.push(
        <li
          key={`free${u}`}
          onDragOver={allowDrop}
          onDrop={readOnly ? undefined : (e) => { const key = dropKey(e); if (key) onChange(moveRackUnit(layout, key, u)) }}
          className={`flex items-center gap-2 rounded-md border border-dashed ${outside(u)} p-1.5`}
        >
          <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">U{u}</span>
          <span className="text-xs text-muted-foreground">livre{readOnly ? '' : ' — solte um equipamento aqui'}</span>
        </li>,
      )
    }
  }
  return <ol className="flex flex-col gap-1">{rows}</ol>
}
