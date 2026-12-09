import { Button } from '@/components/ui/button'

const LOOKS_LIKE_BOX = /\brack\b|quadro\s+de\s+comando/i

// Resumo do encaixe no balão de um Rack/Quadro no mapa: veredito com a caixa atual e, quando o
// sistema achou caixa melhor, botão pra usar. `children` = ação extra ("Ver montagem 3D").
export function EnclosureSummary({ state, itemTitle, onUseSuggestion, children }) {
  if (!state) {
    // Parece caixa mas o produto não tem ficha de caixa: avisa em vez de sumir calado.
    return LOOKS_LIKE_BOX.test(itemTitle) ? (
      <p className="mb-2 text-muted-foreground">Para ver a montagem, cadastre a ficha de caixa (rack ou quadro) deste produto.</p>
    ) : null
  }
  const kindLabel = state.kind === 'rack' ? 'rack' : 'quadro'
  const tone = !state.verdict?.complete ? 'text-muted-foreground' : state.verdict.fits ? 'text-positive' : 'text-negative'
  return (
    <div className="mb-2 flex flex-col gap-1.5">
      <p className="font-medium">Montagem do {kindLabel}</p>
      {state.units.length
        ? <p className={`tabular-nums ${tone}`}>{state.verdict.summary}</p>
        : <p className="text-muted-foreground">Vazio: coloque equipamentos dentro dele no orçamento.</p>}
      {state.suggested ? (
        <div className="flex items-center justify-between gap-2">
          <span>Sugerido: <strong>{state.suggested.title}</strong></span>
          {onUseSuggestion ? <Button size="sm" variant="outline" onClick={() => onUseSuggestion(state.suggested)}>Usar</Button> : null}
        </div>
      ) : null}
      {state.suggested && !state.suggested.verdict.fits ? <p className="tabular-nums text-negative">Nenhum cadastrado comporta. No maior: {state.suggested.verdict.summary}</p> : null}
      {children}
    </div>
  )
}
