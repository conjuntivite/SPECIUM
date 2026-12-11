import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { autoLayout, checkLayout, panelMount } from '@/lib/enclosureFit'
import { EnclosureView3D } from './EnclosureView3D'
import { RackLayoutList } from './RackLayoutList'
import { PanelLayoutList } from './PanelLayoutList'

const LISTS = { rack: RackLayoutList, panel: PanelLayoutList }
const sizeOf = (e) => (e.kind === 'rack' ? e.units : e.width * e.height)

// Janela "Ver montagem 3D" de um Rack/Quadro no mapa: 3D à esquerda; à direita a caixa (trocar
// atualiza o orçamento), a lista editável e o veredito. Sem onChangeLayout = só leitura.
export function EnclosureDialog({ state, boxes, onChangeLayout, onSwapBox }) {
  const { kind, current, units, layout, verdict } = state
  const readOnly = !onChangeLayout
  const List = LISTS[kind]
  // Caixas do mesmo tipo, menores primeiro, marcando as que não comportam: com a arrumação do
  // consultor se ele editou, senão com a arrumação automática de cada caixa (é o que a troca aplica).
  const options = boxes.filter((b) => b.enclosure.kind === kind)
    .sort((a, b) => sizeOf(a.enclosure) - sizeOf(b.enclosure))
    .map((b) => ({ ...b, fits: checkLayout(kind, layout.edited ? layout : autoLayout(kind, units, b.enclosure), units, b.enclosure).fits }))
  const missing = units.filter((u) => !u.dims)
  const side = kind === 'panel' ? units.filter((u) => u.dims && panelMount(u) === 'side') : []
  const tone = !verdict.complete ? 'text-muted-foreground' : verdict.fits ? 'text-positive' : 'text-negative'

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="w-full">Ver montagem 3D</Button>
      </DialogTrigger>
      {/* Aberta de dentro do popup do Leaflet: panes/controles do mapa vão até z 1000 (barras do MapView em 1100). */}
      <DialogContent overlayClassName="z-[1200]" className="z-[1200] max-h-[94vh] overflow-y-auto sm:max-w-[min(1300px,96vw)]">
        <DialogHeader>
          <DialogTitle>Montagem do {kind === 'rack' ? 'rack' : 'quadro'}</DialogTitle>
          <DialogDescription>
            Equipamentos com as medidas da ficha do produto; sem ficha, a medida padrão estimada pelo nome (marcada como estimada).
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
          {/* Fica parado enquanto a lista da direita rola (a janela é quem rola). */}
          <div className="lg:sticky lg:top-0 lg:self-start">
            <EnclosureView3D kind={kind} enclosure={current.enclosure} layout={layout} units={units} onChangeLayout={onChangeLayout} />
          </div>
          <div className="flex min-w-0 flex-col gap-3 text-sm">
            <label className="flex flex-col gap-1.5">
              {kind === 'rack' ? 'Rack' : 'Quadro'}
              <Select value={current.title} onValueChange={onSwapBox} disabled={readOnly || !onSwapBox}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent className="z-[1300]">
                  {options.map((o) => <SelectItem key={o.title} value={o.title}>{o.fits ? o.title : `${o.title} — não cabe`}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
            <p className={`tabular-nums ${tone}`}>{verdict.summary}</p>
            <List layout={layout} units={units} enclosure={current.enclosure} readOnly={readOnly} onChange={onChangeLayout} />
            {side.length ? <p className="text-muted-foreground">Na parede lateral: {side.map((u) => u.title).join(', ')}</p> : null}
            {missing.length ? <p className="text-muted-foreground">Sem medida (fora da montagem): {[...new Set(missing.map((u) => u.title))].join(', ')}</p> : null}
            {readOnly ? null : (
              <Button type="button" variant="ghost" size="sm" onClick={() => onChangeLayout(autoLayout(kind, units, current.enclosure))}>
                Refazer arrumação automática
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
