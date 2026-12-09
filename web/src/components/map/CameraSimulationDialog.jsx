import { useState } from 'react'
import { getCategories, getProducts } from '@/lib/api'
import { productTitle } from '@/lib/budgetItems'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { CameraView3D } from '@/components/map/CameraView3D'
import { PixelPreview } from '@/components/map/PixelPreview'
import {
  RESOLUTIONS, SENSORS, SIM_LIMITS, TILT_LIMITS, autoTilt, coverageOf, focalForAngle, simulate, simulationOf, verticalAngle, zoomOf,
} from '@/lib/coverage'

const resolutionLabel = (resolution) => RESOLUTIONS.find(([width]) => width === resolution)?.[1] ?? `${resolution} px`
const fmt = (value, digits = 1) => value.toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })

// Mesmo título que o item ganha no orçamento (BudgetCanvas.composeProductTitle) — é dele que sai a lente.

// Câmeras cadastradas = produtos das categorias com cobertura "camera" (aba Categorias).
async function loadCameras() {
  const [{ categories = [] }, { products = [] }] = await Promise.all([getCategories(), getProducts()])
  const cameraCategories = new Set(categories.filter((c) => c.coverage === 'camera').map((c) => c.value))
  return products.filter((p) => cameraCategories.has(p.category))
}

// Valores da instalação gravados na câmera; tilt sem valor salvo = automático (mira o rosto).
function installationOf(marker, defaultResolution) {
  const { height, targetDistance } = simulationOf(marker, defaultResolution)
  return {
    height,
    targetDistance,
    heading: coverageOf(marker, defaultResolution).heading,
    tilt: Number.isFinite(marker.tilt) ? Math.min(TILT_LIMITS[1], Math.max(TILT_LIMITS[0], marker.tilt)) : null,
  }
}

// Controle deslizante: mexe no rascunho enquanto arrasta (o 3D acompanha) e grava na câmera ao soltar.
function Slider({ id, label, value, display, limits, step, onInput, onCommit, disabled, children }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id}>{label}</label>
        <span className="flex items-center gap-2 font-medium tabular-nums">{children}{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={limits[0]}
        max={limits[1]}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onInput(Number(e.target.value))}
        onPointerUp={(e) => onCommit(Number(e.target.value))}
        onKeyUp={(e) => onCommit(Number(e.target.value))}
        className="w-full accent-[var(--fg-primary)] disabled:opacity-50"
      />
    </div>
  )
}

function Spec({ label, value }) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-border py-2 last:border-b-0">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  )
}

function ShotCard({ kind, title, shot }) {
  return (
    <section className="flex items-center gap-4 rounded-lg border border-border p-4">
      <PixelPreview kind={kind} px={shot.px} label={`${title} visto pela câmera: ${shot.px} px de largura`} />
      <div className="flex flex-col gap-1">
        <span className="font-medium">{title}</span>
        <span className="tabular-nums">{shot.px} px · {Math.round(shot.ppm)} px/m</span>
        <span className="text-muted-foreground">{shot.band.label}</span>
      </div>
    </section>
  )
}

// Botão "Simular visão" + Ambiente 3D da câmera: palco 3D com o quadro do que a câmera grava, rosto e
// placa amostrados e o painel com o modelo (troca o produto no orçamento) e a instalação.
// Sem onSwapProduct (orçamento fechado) o modelo e a instalação ficam só leitura.
export function CameraSimulationDialog({ marker, defaultResolution, lens = {}, itemTitle, onChange, onSwapProduct }) {
  const readOnly = !onSwapProduct
  const sim = simulationOf(marker, defaultResolution)
  const saved = installationOf(marker, defaultResolution)
  const [draft, setDraft] = useState(saved) // o que os controles mostram enquanto arrastam
  const [targetBearing, setTargetBearing] = useState(saved.heading) // bonecos ficam onde a câmera mirava ao abrir
  const [cameras, setCameras] = useState(null) // null = carregando
  const [loadError, setLoadError] = useState('')

  // Varifocal/PTZ: o zoom (focal) é escolhido aqui dentro da faixa da ficha e muda o ângulo.
  const zoom = zoomOf(lens)
  const zoomFocal = zoom ? draft.focal ?? zoom.focalAt(sim.angle) : null
  const angle = zoom ? zoom.angleAt(zoomFocal) : sim.angle
  const tilt = draft.tilt ?? autoTilt(draft.height, draft.targetDistance)
  const result = simulate({ resolution: sim.resolution, angle, height: draft.height, targetDistance: draft.targetDistance })
  const focal = zoomFocal ?? lens.focal ?? focalForAngle(sim.angle, Object.fromEntries(SENSORS)[sim.sensor])
  const current = cameras?.find((p) => productTitle(p) === itemTitle)

  const open = () => {
    setDraft({ ...saved, focal: null })
    setTargetBearing(saved.heading)
    setLoadError('')
    loadCameras().then(setCameras).catch((err) => { setCameras([]); setLoadError(err.message || 'Erro ao buscar as câmeras cadastradas.') })
  }
  const input = (key) => (value) => setDraft((d) => ({ ...d, [key]: value }))
  const commit = (key) => (value) => onChange({ [key]: value })

  return (
    <Dialog onOpenChange={(isOpen) => { if (isOpen) open() }}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline" className="w-full">Simular visão</Button>
      </DialogTrigger>
      {/* Aberta de dentro do popup do Leaflet: panes/controles do mapa vão até z 1000 (barras do MapView em 1100). */}
      <DialogContent overlayClassName="z-[1200]" className="z-[1200] max-h-[94vh] overflow-y-auto sm:max-w-[min(1400px,96vw)]">
        <DialogHeader>
          <DialogTitle>Ambiente 3D</DialogTitle>
          <DialogDescription>
            Teste o posicionamento da câmera com a pessoa e o carro no ponto crítico. Rosto e placa saem da densidade de
            pixels (IEC 62676-4:2025): não simula compressão, foco, movimento ou iluminação.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="flex min-w-0 flex-col gap-4">
            {lens.approximate ? (
              <p role="note" className="rounded-lg border border-border bg-muted p-3">
                Simulação aproximada: câmera olho de peixe, panorâmica ou multilente não segue a conta de lente comum. Confira
                rosto e placa no datasheet antes de usar como prova.
              </p>
            ) : null}
            <CameraView3D
              resolution={sim.resolution}
              angle={angle}
              height={draft.height}
              targetDistance={draft.targetDistance}
              tilt={tilt}
              heading={draft.heading}
              targetBearing={targetBearing}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <ShotCard kind="face" title="Rosto" shot={result.face} />
              <ShotCard kind="plate" title="Placa" shot={result.plate} />
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <section className="flex flex-col gap-3 rounded-xl border border-border p-4">
              <h3 className="font-medium">Câmera e imagem</h3>
              <Select value={current?.id ?? ''} onValueChange={(id) => onSwapProduct(productTitle(cameras.find((p) => p.id === id)))} disabled={readOnly || !cameras?.length}>
                <SelectTrigger className="w-full" aria-label="Modelo da câmera">
                  <SelectValue placeholder={cameras === null ? 'Carregando câmeras...' : itemTitle} />
                </SelectTrigger>
                <SelectContent className="z-[1300]">
                  {(cameras || []).map((p) => <SelectItem key={p.id} value={p.id}>{p.brand} {p.model}</SelectItem>)}
                </SelectContent>
              </Select>
              {loadError ? <p className="text-destructive">{loadError}</p> : null}
              {!readOnly ? <p className="text-muted-foreground">Trocar o modelo troca esta câmera no orçamento.</p> : null}
              <div className="flex flex-col">
                <Spec label="Resolução" value={`${resolutionLabel(sim.resolution)}${lens.resolution == null ? ' (padrão)' : ''}`} />
                <Spec label="Lente" value={zoom ? `${fmt(focal)} mm (${zoom.focal.map((f) => fmt(f)).join('–')})` : `${fmt(focal)} mm${lens.angle == null ? ' (padrão)' : ''}`} />
                <Spec label="HFOV / VFOV" value={`${fmt(angle)}° / ${fmt(verticalAngle(angle))}°`} />
                <Spec label="Pessoa (rosto)" value={`${Math.round(result.face.ppm)} px/m`} />
                <Spec label="Veículo (placa)" value={`${Math.round(result.plate.ppm)} px/m`} />
              </div>
              {lens.resolution == null || lens.angle == null ? (
                <p className="text-muted-foreground">(padrão) = nem a ficha nem o nome da câmera trazem o valor; ajuste no popup da câmera.</p>
              ) : null}
            </section>

            <section className="flex flex-col gap-4 rounded-xl border border-border p-4">
              <h3 className="font-medium">Instalação</h3>
              {zoom ? (
                <Slider id="sim-zoom" label="Zoom (distância focal)" value={zoomFocal} display={`${fmt(zoomFocal)} mm`} limits={zoom.focal} step={0.1} onInput={input('focal')} onCommit={(v) => onChange({ angle: zoom.angleAt(v) })} disabled={readOnly} />
              ) : null}
              <Slider id="sim-height" label="Altura" value={draft.height} display={`${fmt(draft.height)} m`} limits={SIM_LIMITS.height} step={0.1} onInput={input('height')} onCommit={commit('height')} disabled={readOnly} />
              <Slider id="sim-distance" label="Distância até o ponto crítico" value={draft.targetDistance} display={`${fmt(draft.targetDistance)} m`} limits={[SIM_LIMITS.targetDistance[0], 60]} step={0.5} onInput={input('targetDistance')} onCommit={commit('targetDistance')} disabled={readOnly} />
              <Slider id="sim-tilt" label="Tilt (inclinação)" value={tilt} display={`${fmt(tilt, 0)}°${draft.tilt == null ? ' auto' : ''}`} limits={TILT_LIMITS} step={1} onInput={input('tilt')} onCommit={commit('tilt')} disabled={readOnly}>
                {draft.tilt != null && !readOnly ? (
                  <Button size="xs" variant="ghost" onClick={() => { setDraft((d) => ({ ...d, tilt: null })); onChange({ tilt: undefined }) }}>Automático</Button>
                ) : null}
              </Slider>
              <Slider id="sim-heading" label="Direção (a mesma do mapa)" value={draft.heading} display={`${fmt(draft.heading, 0)}°`} limits={[0, 359]} step={1} onInput={input('heading')} onCommit={commit('heading')} disabled={readOnly} />
            </section>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
