import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faArrowDown, faArrowUp, faRotate, faTrashCan } from '@fortawesome/free-solid-svg-icons'
import { Button } from '@/components/ui/button'
import { GAP_MM, ductSlots, movePanelUnit, orientUnits, panelRowLimit, removePanelRow, toggleDucts, toggleLying } from '@/lib/enclosureFit'

const DRAG_TYPE = 'text/x-enclosure-unit'
const rowWidth = (parts) => parts.reduce((sum, u) => sum + u.dims.width, 0) + GAP_MM * Math.max(0, parts.length - 1)

// Faixas da chapa (de cima para baixo) e o piso. Arrastar leva a peça para outra faixa, para o piso
// ou para "nova faixa"; as setas da peça a levam para a faixa de cima/de baixo (teclado).
export function PanelLayoutList({ layout, units, enclosure, readOnly, onChange }) {
  const byKey = new Map(orientUnits(units, layout).map((u) => [u.key, u]))
  const pick = (keys) => keys.map((k) => byKey.get(k)).filter((u) => u?.dims)
  const limit = panelRowLimit(enclosure, layout)
  const drop = (target) => (readOnly ? {} : {
    onDragOver: (e) => { if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault() },
    onDrop: (e) => { const key = e.dataTransfer.getData(DRAG_TYPE); if (key) onChange(movePanelUnit(layout, key, target)) },
  })

  const chip = (u, rowIndex) => (
    <span
      key={u.key}
      draggable={!readOnly}
      onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, u.key)}
      className="inline-flex items-center gap-1 rounded-full border border-border bg-card px-2 py-0.5 text-xs"
      style={readOnly ? undefined : { cursor: 'grab' }}
    >
      {u.title}
      {u.estimated ? <span className="text-[var(--warning)]">· estimada</span> : null}
      {u.lyingDown ? <span className="text-muted-foreground">· deitado</span> : null}
      {readOnly ? null : (
        <button type="button" aria-label={u.lyingDown ? `Pôr ${u.title} em pé` : `Deitar ${u.title} na chapa`} aria-pressed={!!u.lyingDown} title={u.lyingDown ? 'Pôr em pé' : 'Deitar na chapa'} onClick={() => onChange(toggleLying(layout, u.key))} className="text-muted-foreground hover:text-foreground">
          <FontAwesomeIcon icon={faRotate} className="size-3" />
        </button>
      )}
      {readOnly || rowIndex == null ? null : (
        <>
          <button type="button" aria-label={`Levar ${u.title} para a faixa de cima`} disabled={rowIndex === 0} onClick={() => onChange(movePanelUnit(layout, u.key, { row: rowIndex - 1 }))} className="text-muted-foreground hover:text-foreground disabled:opacity-40">
            <FontAwesomeIcon icon={faArrowUp} className="size-3" />
          </button>
          <button type="button" aria-label={`Levar ${u.title} para a faixa de baixo`} onClick={() => onChange(movePanelUnit(layout, u.key, rowIndex === layout.rows.length - 1 ? { newRow: true } : { row: rowIndex + 1 }))} className="text-muted-foreground hover:text-foreground">
            <FontAwesomeIcon icon={faArrowDown} className="size-3" />
          </button>
        </>
      )}
    </span>
  )

  return (
    <>
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" checked={ductSlots(layout).size > 0} disabled={readOnly} onChange={() => onChange(toggleDucts(layout))} className="size-4 accent-[var(--fg-primary)]" />
      Eletrocalhas de 50 mm em todas as posições
    </label>
    {readOnly ? null : <p className="text-xs text-muted-foreground">Clique numa eletrocalha no 3D para tirá-la, ou na marca translúcida para pôr uma ali.</p>}
    <ol className="flex flex-col gap-1">
      {layout.rows.map((keys, i) => {
        const parts = pick(keys)
        const width = rowWidth(parts)
        return (
          <li key={i} {...drop({ row: i })} className={`flex items-center gap-2 rounded-md border ${width > limit ? 'border-[var(--negative)]' : 'border-border'} bg-muted/40 p-1.5`}>
            <span className="w-20 shrink-0 text-xs tabular-nums text-muted-foreground">Faixa {i + 1}<br />{width} / {limit} mm</span>
            <span className="flex min-w-0 flex-1 flex-wrap gap-1">
              {parts.length ? parts.map((u) => chip(u, i)) : <span className="text-xs text-muted-foreground">vazia</span>}
            </span>
            {!readOnly && !parts.length ? (
              <Button type="button" size="icon-xs" variant="ghost" aria-label={`Remover faixa ${i + 1}`} onClick={() => onChange(removePanelRow(layout, i))}>
                <FontAwesomeIcon icon={faTrashCan} />
              </Button>
            ) : null}
          </li>
        )
      })}
      {readOnly ? null : (
        <li {...drop({ newRow: true })} className="rounded-md border border-dashed border-border p-1.5 text-xs text-muted-foreground">
          Nova faixa — solte um equipamento aqui
        </li>
      )}
      <li {...drop({ floor: true })} className="flex items-center gap-2 rounded-md border border-border bg-muted/40 p-1.5">
        <span className="w-20 shrink-0 text-xs text-muted-foreground">Piso</span>
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {layout.floor.length ? pick(layout.floor).map((u) => chip(u, null)) : <span className="text-xs text-muted-foreground">vazio</span>}
        </span>
      </li>
    </ol>
    </>
  )
}
