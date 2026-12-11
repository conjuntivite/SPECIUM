import { useEffect, useRef, useState } from 'react'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faBars, faBox, faEye, faFloppyDisk, faList, faMagnifyingGlass, faMapLocationDot, faRotateLeft, faRotateRight, faTag, faTriangleExclamation, faXmark } from '@fortawesome/free-solid-svg-icons'
import { ReactFlowProvider } from '@xyflow/react'
import { useBudget } from '@/hooks/useBudget'
import { formatBRL } from '@/lib/money'
import { FlowLegend } from './FlowLegend'
import { SuggestionsStrip } from './SuggestionsStrip'
import { BudgetCanvas } from './BudgetCanvas'
import { MapView } from '@/components/map/MapView'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const PILL = 'flex items-center gap-1.5 rounded-full border border-border bg-card/90 px-4 py-1.5 text-sm font-medium backdrop-blur transition-colors hover:bg-secondary'
const PILL_DISABLED = 'disabled:pointer-events-none disabled:opacity-50'

const STATUS_LABEL = { aberto: 'Aberto', negociacao: 'Em negociação', fechado: 'Fechado' }
const STATUS_OPTIONS = ['aberto', 'negociacao', 'fechado']

// Canvas ocupa a janela inteira — controles de adicionar item, zoom, verificar preços e limpar
// fluxo saíram da tela e viraram opções do menu de botão direito em cima do canvas (ver
// BudgetCanvas). O que continua visível fica flutuando por cima do canvas: legenda + total,
// listinha de sugestões e o botão pra voltar pra busca avançada.
//
// Jornada do orçamento (status): aberto / em negociação / fechado — o consultor escolhe a etapa
// no seletor da barra superior, o sistema nunca decide sozinho. "Salvar" só grava itens/posições/
// conexões (nada mais autosalva no canvas). "Cancelar" descarta o que foi mexido desde o último
// Salvar. "fechado" trava o orçamento pra só-leitura (ver `readOnly`), não dá pra reabrir por aqui.
export function BudgetView({ budgetId, initialStep, onBackToList, onSwitchToSearch, onGoToProducts, onGoToCategories }) {
  const budget = useBudget(budgetId)
  // SuggestionsStrip é irmã de BudgetCanvas aqui embaixo — o ref é o jeito de mandar o clique no
  // "+" passar pelo mesmo seletor de produto cadastrado que o menu de botão direito usa.
  const canvasRef = useRef(null)
  const [step, setStep] = useState(initialStep || 'canvas')
  const [saving, setSaving] = useState(false)
  const [navOpen, setNavOpen] = useState(false)

  // Fechado = só visualização (pedido explícito) — nada de mexer em endereço, itens, ligações ou
  // etapa a partir daqui; o servidor também recusa (updateBudgetForUser/setBudgetAddressForUser),
  // isto aqui só evita oferecer um botão que ia dar erro.
  const readOnly = budget.status === 'fechado'

  // Ctrl+Z desfaz, Ctrl+Y ou Ctrl+Shift+Z refaz (Cmd no Mac), igual Excel/Word — só no canvas e
  // fora de campo de texto, onde o navegador já desfaz a digitação sozinho.
  const { undo, redo } = budget
  useEffect(() => {
    if (step !== 'canvas' || readOnly) return
    function onKeyDown(event) {
      if (!(event.ctrlKey || event.metaKey)) return
      const key = event.key.toLowerCase()
      const action = key === 'y' || (key === 'z' && event.shiftKey) ? redo : key === 'z' ? undo : null
      const el = event.target
      if (!action || el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [step, readOnly, undo, redo])

  async function handleSave(then = onBackToList) {
    setSaving(true)
    try {
      await budget.save()
      then()
    } finally {
      setSaving(false)
    }
  }

  // Sair do canvas com mudança não salva pergunta antes (salvar, descartar ou ficar). Fechar/recarregar
  // a aba só tem o aviso padrão do navegador, que não deixa escolher salvar.
  const [pendingLeave, setPendingLeave] = useState(null)
  const dirty = !readOnly && budget.hasUnsavedChanges
  const leave = (action) => (dirty ? setPendingLeave(() => action) : action())
  useEffect(() => {
    if (!dirty) return
    const warn = (event) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function handleCancel() {
    budget.discard()
    onBackToList()
  }

  if (step === 'map') {
    return (
      <MapView
        budgetId={budgetId}
        lat={budget.lat}
        lng={budget.lng}
        items={budget.items}
        coverageByItemId={budget.coverageByItemId}
        enclosureCatalog={budget.enclosureCatalog}
        onSetItemIcon={budget.setItemIcon}
        onSwapItemProduct={readOnly ? null : budget.swapItemProduct}
        address={budget.address}
        number={budget.number}
        addressParts={budget.addressParts}
        onAddressSaved={budget.applyAddress}
        mapLayout={budget.mapLayout}
        onChangeMapLayout={budget.setMapLayout}
        floorPlan={budget.floorPlan}
        floorPlanLayout={budget.floorPlanLayout}
        onChangeFloorPlanLayout={budget.setFloorPlanLayout}
        onUploadFloorPlan={budget.uploadFloorPlan}
        readOnly={readOnly}
        onBackToCanvas={() => setStep('canvas')}
      />
    )
  }

  return (
    <div className="fixed inset-0 z-40">
      <ReactFlowProvider>
        <BudgetCanvas ref={canvasRef} budget={budget} onGoToProducts={onGoToProducts} readOnly={readOnly} />
        {/* pr-16 (bem além do p-4 padrão) — o botão de tema é fixed top-4 right-4 com z-50, por cima
            de tudo; sem essa folga extra à direita, o grupo de ações (Salvar por último) encosta e
            fica parcialmente escondido atrás dele. */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex flex-wrap items-center justify-between gap-3 p-4 pr-16">
          <div className="pointer-events-auto relative flex items-center gap-2">
            <button
              type="button"
              onClick={() => setNavOpen((o) => !o)}
              title={navOpen ? 'Fechar menu' : 'Abrir menu'}
              className={PILL}
            >
              <FontAwesomeIcon icon={navOpen ? faXmark : faBars} className="size-4" />
            </button>
            {/* Nome do orçamento: grava ao sair do campo (ou Enter), sem passar pelo Salvar do canvas.
                key = nome salvo, pra o campo recarregar quando o orçamento termina de carregar. */}
            {readOnly ? (
              budget.name ? <span className={`${PILL} max-w-[240px] truncate`}>{budget.name}</span> : null
            ) : (
              <input
                key={budget.name || ''}
                defaultValue={budget.name || ''}
                placeholder="Nome do orçamento"
                maxLength={150}
                title="Nome do orçamento"
                onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
                onBlur={(event) => {
                  const next = event.currentTarget.value.trim()
                  if (next !== (budget.name || '')) budget.rename(next).catch(() => { event.target.value = budget.name || '' })
                }}
                className={`${PILL} w-[240px] outline-none placeholder:text-muted-foreground focus:ring-2 focus:ring-ring`}
              />
            )}
            {/* Retrátil: abre de cima pra baixo por cima do resto da tela (position absolute, não
                participa do flex da barra) — max-height animado + overflow-hidden. Fora do fluxo de
                propósito: se entrasse no flex normal, abrir o menu empurraria o resto da barra. */}
            <div
              className={`absolute left-0 top-full z-20 mt-2 flex flex-col items-start gap-2 overflow-hidden transition-[max-height,opacity] duration-300 ${navOpen ? 'max-h-[320px] opacity-100' : 'max-h-0 opacity-0'}`}
            >
              <button type="button" onClick={() => leave(onBackToList)} className={`${PILL} whitespace-nowrap`}>
                <FontAwesomeIcon icon={faList} className="size-4" /> Meus orçamentos
              </button>
              <button type="button" onClick={() => leave(onSwitchToSearch)} className={`${PILL} whitespace-nowrap`}>
                <FontAwesomeIcon icon={faMagnifyingGlass} className="size-4" /> Busca avançada por item
              </button>
              <button type="button" onClick={() => leave(onGoToProducts)} className={`${PILL} whitespace-nowrap`}>
                <FontAwesomeIcon icon={faBox} className="size-4" /> Produtos
              </button>
              <button type="button" onClick={() => leave(onGoToCategories)} className={`${PILL} whitespace-nowrap`}>
                <FontAwesomeIcon icon={faTag} className="size-4" /> Categorias
              </button>
            </div>
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center gap-4 rounded-full border border-border bg-card/90 px-4 py-1.5 text-sm text-muted-foreground backdrop-blur">
            <FlowLegend compact />
            {budget.total > 0 ? (
              <span className="font-mono font-bold text-positive">{formatBRL(budget.total)}</span>
            ) : null}
          </div>

          <div className="pointer-events-auto flex flex-wrap items-center gap-2">
            {readOnly ? (
              <span className={PILL}>{STATUS_LABEL[budget.status] || budget.status}</span>
            ) : (
              <select
                value={budget.status}
                onChange={(event) => budget.changeStatus(event.target.value)}
                title="Etapa do orçamento"
                className={`${PILL} cursor-pointer`}
              >
                {STATUS_OPTIONS.map((value) => (
                  <option key={value} value={value}>{STATUS_LABEL[value]}</option>
                ))}
              </select>
            )}

            {/* Uma entrada só: Mapa / Satélite / Planta baixa e o endereço ficam dentro da tela (ver
                MapView). Sem endereço abre direto na planta, que não depende dele. */}
            <button type="button" onClick={() => setStep('map')} className={PILL}>
              <FontAwesomeIcon icon={faMapLocationDot} className="size-4" /> Mapa
            </button>

            {readOnly ? (
              <span className={PILL} title="Orçamento fechado — só visualização">
                <FontAwesomeIcon icon={faEye} className="size-4" /> Somente visualização
              </span>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!budget.canUndo}
                  onClick={budget.undo}
                  title="Desfazer (Ctrl+Z)"
                  className={`${PILL} ${PILL_DISABLED}`}
                >
                  <FontAwesomeIcon icon={faRotateLeft} className="size-4" /> Desfazer
                </button>

                <button
                  type="button"
                  disabled={!budget.canRedo}
                  onClick={budget.redo}
                  title="Refazer (Ctrl+Y)"
                  className={`${PILL} ${PILL_DISABLED}`}
                >
                  <FontAwesomeIcon icon={faRotateRight} className="size-4" /> Refazer
                </button>

                <button type="button" onClick={handleCancel} className={`${PILL} text-destructive`}>
                  <FontAwesomeIcon icon={faXmark} className="size-4" /> Cancelar
                </button>

                <button
                  type="button"
                  disabled={!budget.items.length || saving}
                  title={!budget.items.length ? 'Adicione ao menos um equipamento no fluxo antes' : undefined}
                  onClick={() => handleSave()}
                  className={`${PILL} ${PILL_DISABLED} text-positive`}
                >
                  <FontAwesomeIcon icon={faFloppyDisk} className="size-4" /> {saving ? 'Salvando...' : 'Salvar'}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Coluna direita, abaixo da barra superior — era faixa horizontal em cima do canvas antes.
            Some no modo só-visualização: são sugestões de equipamento pra ADICIONAR, sem sentido
            num orçamento fechado. */}
        {!readOnly ? (
          <div className="pointer-events-none absolute right-4 top-20 bottom-4 z-10">
            <div className="pointer-events-auto h-full">
              <SuggestionsStrip suggestions={budget.suggestions} onAdd={(req) => canvasRef.current?.addSuggestion(req)} />
            </div>
          </div>
        ) : null}

        {budget.loaded && !budget.items.length ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <p className="max-w-sm rounded-xl border border-border bg-card/90 p-4 text-center text-sm text-muted-foreground backdrop-blur">
              {readOnly
                ? 'Nenhum item neste orçamento.'
                : 'Nenhum item no fluxo ainda. Clique com o botão direito no canvas para adicionar o primeiro equipamento (ex: Câmera IP).'}
            </p>
          </div>
        ) : null}

        {budget.priceError ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center">
            <p className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-destructive/40 bg-card/90 px-4 py-1.5 text-sm text-destructive backdrop-blur">
              <FontAwesomeIcon icon={faTriangleExclamation} className="size-4" /> {budget.priceError}
            </p>
          </div>
        ) : null}

        <Dialog open={!!pendingLeave} onOpenChange={(open) => { if (!open) setPendingLeave(null) }}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Salvar as alterações?</DialogTitle>
              <DialogDescription>Você mexeu no fluxo e ainda não salvou. Sem salvar, as alterações se perdem.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setPendingLeave(null)}>Continuar editando</Button>
              <Button variant="destructive" onClick={() => { budget.discard(); pendingLeave(); setPendingLeave(null) }}>Sair sem salvar</Button>
              <Button disabled={saving} onClick={() => handleSave(() => { pendingLeave(); setPendingLeave(null) })}>{saving ? 'Salvando...' : 'Salvar e sair'}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {budget.priceLoading ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center">
            <p className="pointer-events-auto rounded-full border border-border bg-card/90 px-4 py-1.5 text-sm backdrop-blur">
              Buscando preço de cada item do orçamento...
            </p>
          </div>
        ) : null}
      </ReactFlowProvider>
    </div>
  )
}
