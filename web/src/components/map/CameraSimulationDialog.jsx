import { useState } from 'react'
import { getCategories, getProducts } from '@/lib/api'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CameraView3D } from '@/components/map/CameraView3D'
import { PixelPreview } from '@/components/map/PixelPreview'
import {
  DEFAULT_SENSOR, FOCAL_LIMITS, RESOLUTIONS, SENSORS, SIM_LIMITS, focalForAngle, lensAngle, lensFromTitle, simulate, simulationOf,
} from '@/lib/coverage'

const sensorWidth = (sensor) => Object.fromEntries(SENSORS)[sensor]
const resolutionLabel = (resolution) => RESOLUTIONS.find(([width]) => width === resolution)?.[1] ?? `${resolution}px`
const clamp = (value, [min, max]) => Math.min(max, Math.max(min, value))
const fmt = (value, digits = 1) => value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })

// Campo numérico não controlado (dá pra digitar sem o valor pular pro limite no meio do número); grava no blur/Enter.
function NumberInput({ id, value, limits, step, onCommit }) {
  return (
    <Input
      id={id}
      key={value}
      type="number"
      step={step}
      defaultValue={value}
      onBlur={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v)) onCommit(clamp(v, limits)) }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur() }}
      className="w-24 text-right tabular-nums"
    />
  )
}

function Field({ id, label, unit, children }) {
  return (
    <label htmlFor={id} className="flex items-center justify-between gap-2">
      <span>{label}</span>
      <span className="flex items-center gap-1">{children}<span className="text-muted-foreground">{unit}</span></span>
    </label>
  )
}

function ShotRow({ kind, title, shot }) {
  return (
    <div className="flex items-center gap-3">
      <PixelPreview kind={kind} px={shot.px} label={`${title} visto pela câmera: ${shot.px} px de largura`} />
      <div className="flex flex-col">
        <span className="font-medium">{title}</span>
        <span className="tabular-nums">{shot.px} px · {Math.round(shot.ppm)} px/m</span>
        <span className="text-muted-foreground">{shot.band.label}</span>
      </div>
    </div>
  )
}

// Uma coluna da comparação: a lente (resolução, focal; sensor fica fora da tela) no cenário comum (altura e distância).
function SimColumn({ title, lens, scenario, children }) {
  const angle = lensAngle(lens.focal, sensorWidth(lens.sensor))
  const result = simulate({ resolution: lens.resolution, angle, ...scenario })
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-4">
      <h3 className="font-medium">{title}</h3>
      <p className="text-muted-foreground tabular-nums">
        {resolutionLabel(lens.resolution)} · {fmt(lens.focal)} mm · {fmt(angle, 0)}°
      </p>
      <CameraView3D angle={angle} {...scenario} />
      <ShotRow kind="face" title="Rosto" shot={result.face} />
      <ShotRow kind="plate" title="Placa" shot={result.plate} />
      {children}
    </section>
  )
}

// Botão "Simular visão" + janela: câmera do cliente × alternativa, no mesmo cenário.
// Altura e distância gravam na câmera; a alternativa só grava no "Usar esta na câmera".
// Mesmo título que o item ganha no orçamento (BudgetCanvas.composeProductTitle) — é dele que sai a lente.
const productTitle = (product) => `${product.category} ${product.brand} ${product.model}`.trim()

// Câmeras cadastradas = produtos das categorias com cobertura "camera" (aba Categorias).
async function loadCameras() {
  const [{ categories = [] }, { products = [] }] = await Promise.all([getCategories(), getProducts()])
  const cameraCategories = new Set(categories.filter((c) => c.coverage === 'camera').map((c) => c.value))
  return products.filter((p) => cameraCategories.has(p.category))
}

// Botão "Simular visão" + janela: câmera do cliente × uma câmera cadastrada, no mesmo cenário.
// Altura e distância gravam na câmera. A alternativa só existe na janela: resolução e lente vêm do nome
// do produto; o que o nome não traz o consultor informa ali.
export function CameraSimulationDialog({ marker, defaultResolution, onChange }) {
  const sim = simulationOf(marker, defaultResolution)
  const client = { resolution: sim.resolution, sensor: sim.sensor, focal: focalForAngle(sim.angle, sensorWidth(sim.sensor)) }
  const scenario = { height: sim.height, targetDistance: sim.targetDistance }
  const [cameras, setCameras] = useState(null) // null = carregando
  const [loadError, setLoadError] = useState('')
  const [alternative, setAlternative] = useState(null) // { id, resolution, focal, sensor, missing }
  const setAlt = (patch) => setAlternative((current) => ({ ...current, ...patch }))

  const open = () => {
    setAlternative(null)
    setLoadError('')
    loadCameras().then(setCameras).catch((err) => { setCameras([]); setLoadError(err.message || 'Erro ao buscar as câmeras cadastradas.') })
  }
  const pick = (id) => {
    const product = cameras.find((p) => p.id === id)
    const lens = lensFromTitle(productTitle(product))
    setAlternative({
      id,
      sensor: DEFAULT_SENSOR,
      resolution: lens.resolution ?? client.resolution,
      focal: lens.angle == null ? client.focal : focalForAngle(lens.angle, sensorWidth(DEFAULT_SENSOR)),
      missing: { resolution: lens.resolution == null, focal: lens.angle == null },
    })
  }

  return (
    <Dialog onOpenChange={(isOpen) => { if (isOpen) open() }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="w-full">Simular visão</Button>
      </DialogTrigger>
      {/* Aberta de dentro do popup do Leaflet: panes/controles do mapa vão até z 1000 (barras do MapView em 1100). */}
      <DialogContent overlayClassName="z-[1200]" className="z-[1200] max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Simular visão da câmera</DialogTitle>
          <DialogDescription>
            Rosto e placa como a câmera os amostra no ponto crítico. Considera só a densidade de pixels (IEC 62676-4:2025): não simula compressão, foco, movimento ou iluminação.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap gap-x-6 gap-y-2">
          <Field id="sim-height" label="Altura da câmera" unit="m">
            <NumberInput id="sim-height" value={sim.height} step={0.1} limits={SIM_LIMITS.height} onCommit={(height) => onChange({ height })} />
          </Field>
          <Field id="sim-distance" label="Distância até o ponto crítico" unit="m">
            <NumberInput id="sim-distance" value={sim.targetDistance} step={0.5} limits={SIM_LIMITS.targetDistance} onCommit={(targetDistance) => onChange({ targetDistance })} />
          </Field>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <SimColumn title="Câmera do cliente" lens={client} scenario={scenario} />
          <section className="flex min-w-0 flex-col gap-3 rounded-lg border border-border p-4">
            <Select value={alternative?.id ?? ''} onValueChange={pick} disabled={!cameras?.length}>
              <SelectTrigger className="w-full" aria-label="Câmera para comparar">
                <SelectValue placeholder={cameras === null ? 'Carregando câmeras...' : cameras.length ? 'Escolha uma câmera cadastrada' : 'Nenhuma câmera cadastrada'} />
              </SelectTrigger>
              <SelectContent className="z-[1300]">
                {(cameras || []).map((p) => <SelectItem key={p.id} value={p.id}>{p.brand} {p.model}</SelectItem>)}
              </SelectContent>
            </Select>
            {loadError ? <p className="text-destructive">{loadError}</p> : null}
            {alternative ? (
              <SimColumn title="Alternativa" lens={alternative} scenario={scenario}>
                {alternative.missing.resolution || alternative.missing.focal ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-muted-foreground">O nome da câmera não traz {alternative.missing.resolution && alternative.missing.focal ? 'a resolução nem a lente' : alternative.missing.resolution ? 'a resolução' : 'a lente'}: informe abaixo.</p>
                    {alternative.missing.resolution ? (
                      <Select value={String(alternative.resolution)} onValueChange={(v) => setAlt({ resolution: Number(v) })}>
                        <SelectTrigger size="sm" className="w-full" aria-label="Resolução da alternativa"><SelectValue /></SelectTrigger>
                        <SelectContent className="z-[1300]">
                          {RESOLUTIONS.some(([width]) => width === alternative.resolution) ? null : (
                            <SelectItem value={String(alternative.resolution)}>{resolutionLabel(alternative.resolution)}</SelectItem>
                          )}
                          {RESOLUTIONS.map(([width, text]) => <SelectItem key={width} value={String(width)}>{text}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    ) : null}
                    {alternative.missing.focal ? (
                      <Field id="sim-alt-focal" label="Distância focal" unit="mm">
                        <NumberInput id="sim-alt-focal" value={Number(alternative.focal.toFixed(1))} step={0.1} limits={FOCAL_LIMITS} onCommit={(focal) => setAlt({ focal })} />
                      </Field>
                    ) : null}
                  </div>
                ) : null}
              </SimColumn>
            ) : null}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
