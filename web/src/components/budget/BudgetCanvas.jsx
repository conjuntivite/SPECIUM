import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { ReactFlow, Background, Panel, BackgroundVariant, applyNodeChanges, applyEdgeChanges, useReactFlow, useNodesInitialized } from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome'
import { faSackDollar, faExpand, faPlus, faTrashCan, faMagnifyingGlassPlus, faMagnifyingGlassMinus } from '@fortawesome/free-solid-svg-icons'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuLabel,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { useCategories } from '@/hooks/useCategories'
import { displayTitle } from '@/lib/itemTitle'
import { CABLES } from '@/lib/cables'
import { FlowNode, CONTAINER_GRID, CONTAINER_FOOTER_HEIGHT } from './FlowNode'
import { ProductPickerDialog } from './ProductPickerDialog'
import { CatalogSearch } from './CatalogSearch'
import { searchCatalog } from '@/lib/budgetItems'

const nodeTypes = { confirmed: FlowNode }

// Categoria (a do produto escolhido, não a do prompt — um prompt de sugestão genérica como "NVR"
// cobre várias categorias) + marca + modelo -> título do item no orçamento. A categoria fica no
// início pra manter as mesmas palavras-chave que o motor de sugestões (server.js) já reconhece por
// regex (ex.: "DVR", "16 Canais") — cadastrar o produto não muda a detecção de categoria.
function composeProductTitle(product) {
  return `${product.category} ${product.brand} ${product.model}`.trim()
}

const noop = () => {}

// Quantos níveis de parentId até a raiz — usado pra desempatar containers aninhados que se
// sobrepõem (um Rack com um DVR container dentro): o mais profundo (mais interno) é sempre o alvo
// certo quando o ponto/node também está dentro do(s) mais externo(s).
function nodeDepth(nodeId, nodesById) {
  let depth = 0
  let current = nodesById.get(nodeId)
  while (current?.parentId) {
    depth++
    current = nodesById.get(current.parentId)
  }
  return depth
}

// Entre candidatos que se sobrepõem, pega o mais aninhado — sem isso, pegar o primeiro da lista
// sempre resolve pro container mais externo (ele entra primeiro no array de nodes: pai antes do
// filho), mesmo quando o clique/solto foi visualmente dentro do mais específico.
function deepestContainer(candidates, nodesById) {
  if (!candidates.length) return null
  return candidates.reduce((deepest, cand) => (nodeDepth(cand.id, nodesById) > nodeDepth(deepest.id, nodesById) ? cand : deepest))
}

// Espaço mínimo entre dois cards que ficaram um embaixo do outro depois do ajuste.
const SIBLING_GAP = 24

// Chamado (via rAF, depois que o DOM já pintou no tamanho novo) logo depois de abrir um container —
// o card dele cresce e pode cobrir quem está embaixo, no mesmo nível (mesmo pai, ou solto no
// canvas). Lê o tamanho JÁ RENDERIZADO de cada node (`measured`, o React Flow mede via
// ResizeObserver) e calcula em memória: 1) empurra pra baixo quem ficou coberto (mesma faixa
// horizontal), 2) cresce cada container ancestral até caber a extensão real dos filhos — processando
// do nível mais aninhado pro mais raso, porque o tamanho certo do pai só dá pra saber depois que os
// filhos dele já assentaram (empurrados ou não). Um pai aberto tem o tamanho igual ao `containerSize`
// do estado (é isso que o style inline força), então usar `measured` uniformemente pra todo tipo de
// node também funciona pra eles, sem precisar de um caminho especial.
function resolveContainerOverlaps(allNodes) {
  const nodesById = new Map(allNodes.map((n) => [n.id, n]))
  const groups = new Map() // parentId (ou null pro nível solto) -> nodes desse nível
  allNodes.forEach((n) => {
    const key = n.parentId || null
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(n)
  })

  const positionUpdates = {} // flowKey -> {x, y}
  const sizeUpdates = {} // item.id (numérico) -> {width, height}
  const effectiveSize = (n) => sizeUpdates[n.data.item.id] || { width: n.measured?.width || 0, height: n.measured?.height || 0 }
  const effectiveY = (n) => (positionUpdates[n.id] ? positionUpdates[n.id].y : n.position.y)
  const effectiveX = (n) => (positionUpdates[n.id] ? positionUpdates[n.id].x : n.position.x)

  const levels = [...groups.entries()].sort((a, b) => {
    const depthA = a[0] ? nodeDepth(a[0], nodesById) : -1
    const depthB = b[0] ? nodeDepth(b[0], nodesById) : -1
    return depthB - depthA
  })

  levels.forEach(([parentId, siblings]) => {
    const sorted = [...siblings].sort((a, b) => effectiveY(a) - effectiveY(b))
    for (let i = 1; i < sorted.length; i++) {
      const node = sorted[i]
      for (let j = 0; j < i; j++) {
        const above = sorted[j]
        const ax = effectiveX(above)
        const { width: aw, height: ah } = effectiveSize(above)
        const nx = effectiveX(node)
        const { width: nw } = effectiveSize(node)
        const overlapsX = nx < ax + aw && ax < nx + nw
        const requiredY = effectiveY(above) + ah + SIBLING_GAP
        if (overlapsX && effectiveY(node) < requiredY) {
          positionUpdates[node.id] = { x: nx, y: requiredY }
        }
      }
    }

    if (parentId) {
      const parent = nodesById.get(parentId)
      if (!parent) return
      const maxRight = Math.max(...siblings.map((s) => effectiveX(s) + effectiveSize(s).width))
      const maxBottom = Math.max(...siblings.map((s) => effectiveY(s) + effectiveSize(s).height))
      const requiredWidth = maxRight + CONTAINER_GRID.originX
      const requiredHeight = maxBottom + CONTAINER_FOOTER_HEIGHT
      const current = effectiveSize(parent)
      if (requiredWidth > current.width || requiredHeight > current.height) {
        sizeUpdates[parent.data.item.id] = { width: Math.max(requiredWidth, current.width), height: Math.max(requiredHeight, current.height) }
      }
    }
  })

  return { positionUpdates, sizeUpdates }
}

export const BudgetCanvas = forwardRef(function BudgetCanvas({ budget, onGoToProducts, readOnly }, ref) {
  const catalog = useCategories()
  // Uma sugestão de capacidade (ex.: "Conectividade Gigabit") pode ter mais de uma categoria
  // candidata — o rótulo do requisito não é um value de categoria real, então "Adicionar sem
  // produto cadastrado" precisa do rótulo da categoria (a primeira candidata), não do requisito.
  const categoryLabelByValue = useMemo(
    () => Object.fromEntries(catalog.flatMap((group) => group.items.map((item) => [item.value, item.label]))),
    [catalog]
  )
  // Ícone vem da categoria, não do produto escolhido (dois produtos da mesma categoria — ex.: marcas
  // diferentes de Switch Giga — sempre mostram o mesmo ícone).
  const categoryIconByValue = useMemo(
    () => Object.fromEntries(catalog.flatMap((group) => group.items.map((item) => [item.value, item.icon]))),
    [catalog]
  )
  const categoryValues = useMemo(() => catalog.flatMap((group) => group.items.map((item) => item.value)), [catalog])
  // Busca do "Adicionar item" do botão direito; limpa ao fechar o menu.
  const [addQuery, setAddQuery] = useState('')
  const addResults = useMemo(() => searchCatalog(catalog, addQuery), [catalog, addQuery])
  const { screenToFlowPosition, zoomIn, zoomOut, fitView, getIntersectingNodes, getNodes } = useReactFlow()
  // Posição do último clique com botão direito — usada como ponto de spawn ao adicionar item
  // pelo menu (equivalente ao ponto de solto do drag-and-drop da suggestions strip).
  const lastContextPosRef = useRef({ x: 0, y: 0 })

  // Estado local espelhando budget.nodes: sem isso, arrastar só atualiza a posição no fim do
  // gesto (onNodeDragStop), e o card fica parado embaixo do cursor até soltar — "teleportando"
  // pro lugar certo só depois. Com onNodesChange+applyNodeChanges, cada evento de movimento do
  // drag (a cada frame) já entra nesse estado local, então o card acompanha o mouse em tempo
  // real; só ao soltar (onNodeDragStop) a posição final é persistida em budget.positions.
  const [nodes, setNodes] = useState([])
  const nodesById = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes])

  const looseItems = useMemo(() => budget.items.filter((item) => item.containerId == null), [budget.items])

  // Toda entrada no orçamento — item de categoria do menu, sugestão arrastada ou clicada na
  // listinha lateral, ou "+ Novo equipamento" dentro de um container aberto — para aqui antes de
  // virar nó: { label, categories, fallbackTitle, position, containerId? }. `position` já vem em
  // coordenadas do flow (indefinida = useBudget decide um layout automático); `containerId` marca
  // que o item nasce dentro de um container em vez de solto no canvas.
  const [productPrompt, setProductPrompt] = useState(null)

  // Card genérico (só a categoria, ex.: importado do Assistente) -> escolher o produto cadastrado.
  // `replaceItemId` faz o picker atualizar esse item em vez de criar um novo.
  const handleItemPickProduct = useCallback((itemId) => {
    const item = budget.items.find((it) => it.id === itemId)
    if (!item) return
    setProductPrompt({ label: categoryLabelByValue[item.title] || item.title, categories: [item.title], replaceItemId: itemId, skipLabel: 'Manter genérico' })
  }, [budget.items, categoryLabelByValue])

  // "+ Novo equipamento" dentro de um container aberto (ContainerAddPanel, via FlowNode).
  const handleAddCategoryToContainer = useCallback((containerId, item) => {
    setProductPrompt({ label: item.label, categories: [item.value], fallbackTitle: item.value, position: undefined, containerId })
  }, [])

  // Excluir um item que é container com filhos dentro merece confirmação — os filhos não são
  // excluídos junto (useBudget.removeItem já garante isso), mas o usuário precisa saber que eles
  // voltam soltos pro canvas antes de clicar (recurso-container.txt, seção 11).
  const handleNodeRemove = useCallback((itemId, childCount) => {
    if (childCount > 0) {
      const ok = window.confirm(
        `Este item contém ${childCount} equipamento${childCount === 1 ? '' : 's'} interno${childCount === 1 ? '' : 's'}. ` +
        'Removê-lo NÃO exclui os equipamentos internos — eles voltam soltos pro canvas principal.\n\nContinuar?'
      )
      if (!ok) return
    }
    budget.removeItem(itemId)
  }, [budget])

  // Abrir um container pode fazer o card dele crescer em cima de quem está do lado — dois rAF
  // (o primeiro só garante que o commit do React já rodou, o segundo que o ResizeObserver do React
  // Flow já mediu o DOM no tamanho novo) antes de ler `measured` e resolver a sobreposição. Desfazer
  // (ao fechar) e refazer (ao reabrir) esse ajuste é com budget.toggleContainer (ver useBudget.js).
  const handleToggleContainer = useCallback((itemId) => {
    // Só a primeira abertura na sessão precisa do auto-ajuste; fechar e reabrir volta ao layout de
    // antes sozinho (ver toggleContainer em useBudget.js).
    if (!budget.toggleContainer(itemId)) return
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const { positionUpdates, sizeUpdates } = resolveContainerOverlaps(getNodes())
        budget.applyOpenAdjustments(itemId, positionUpdates, sizeUpdates)
      })
    })
  }, [budget, getNodes])

  useEffect(() => {
    setNodes(budget.nodes.map((node) => ({
      ...node,
      data: {
        ...node.data,
        shownTitle: displayTitle(node.data.item.title, categoryValues),
        // Título igual à própria categoria = item genérico, ainda sem marca/modelo (ver composeProductTitle).
        needsProduct: categoryValues.includes(node.data.item.title),
        onPickProduct: handleItemPickProduct,
        onRemove: () => handleNodeRemove(node.data.item.id, node.data.childCount),
        onQtyChange: budget.updateQuantity,
        onToggleContainer: handleToggleContainer,
        onRemoveFromContainer: budget.removeFromContainer,
        onMoveToContainer: budget.moveToContainer,
        onResizeContainer: budget.resizeContainer,
        onAddCategoryToContainer: handleAddCategoryToContainer,
        catalog,
        // Item solto não pode "mover pra dentro de si mesmo" — filtra o próprio container da lista
        // que o ContainerAddPanel dele mostra (só importa pra node que é container, mas filtrar
        // sempre é mais simples do que decidir condicionalmente aqui).
        looseItems: looseItems.filter((loose) => loose.id !== node.data.item.id),
        // Orçamento fechado: FlowNode esconde os controles que mudam composição (qtd, remover,
        // redimensionar, mover pra dentro/fora de container) — abrir/fechar container continua
        // liberado (não persiste sem Salvar, é só conveniência de visualização).
        readOnly,
      },
    })))
  }, [budget.nodes, handleNodeRemove, budget.updateQuantity, handleToggleContainer, budget.removeFromContainer, budget.moveToContainer, budget.resizeContainer, handleAddCategoryToContainer, handleItemPickProduct, looseItems, readOnly, categoryValues, catalog])

  // Ao abrir o canvas, centraliza no primeiro item adicionado (menor id entre os soltos) — uma vez
  // só, depois que o React Flow mediu os cards (sem medida, fitView não sabe o tamanho do node).
  const nodesInitialized = useNodesInitialized()
  const centeredRef = useRef(false)
  useEffect(() => {
    if (centeredRef.current || !nodesInitialized || nodes.length === 0) return
    const first = nodes.filter((n) => !n.parentId).reduce((a, b) => (b.data.item.id < a.data.item.id ? b : a))
    fitView({ nodes: [{ id: first.id }], maxZoom: 1 })
    centeredRef.current = true
  }, [nodesInitialized, nodes, fitView])

  const onNodesChange = useCallback((changes) => {
    setNodes((nds) => applyNodeChanges(changes, nds))
  }, [])

  // Mesmo motivo do espelho de nodes acima: como `edges` é controlado (vem pronto de budget.edges),
  // sem esse estado local + onEdgesChange o clique numa aresta pra selecioná-la (e depois apagar com
  // Delete) não "gruda" — o React Flow não tem onde guardar o `selected: true` antes do próximo render.
  const [edges, setEdges] = useState([])

  useEffect(() => {
    setEdges(budget.edges)
  }, [budget.edges])

  const onEdgesChange = useCallback((changes) => {
    setEdges((eds) => applyEdgeChanges(changes, eds))
  }, [])

  // Aresta manual já nasce com `style.stroke` próprio (cyan, pra se diferenciar da automática
  // tracejada) — esse inline style tem mais especificidade que o `.selected` do CSS padrão do React
  // Flow, então sem isso aqui o clique seleciona (funciona, dá pra apagar) mas não SE VÊ selecionado.
  const displayEdges = useMemo(() => edges.map((edge) => (
    edge.selected && edge.style
      ? { ...edge, style: { ...edge.style, stroke: 'var(--primary)', strokeWidth: (edge.style.strokeWidth ?? 2) + 1.5 } }
      : edge
  )), [edges])

  // `nodes` (3º argumento) é todo o grupo selecionado que moveu junto, não só o card que o usuário
  // pegou pelo cursor — sem persistir a posição de cada um, os outros card do grupo "voltam" pro
  // lugar antigo no próximo render (só o clicado gravava antes de existir seleção múltipla aqui).
  const handleNodeDragStop = useCallback((_event, node, nodes) => {
    const moved = nodes?.length ? nodes : [node]
    moved.forEach((n) => budget.updatePosition(n.id, n.position))

    // Largou (o grupo inteiro, ou um item só) em cima de um container aberto? Cada item solto que
    // aterrissou lá dentro vira filho dele — item já filho de outro container fica de fora (extent
    // "parent" do node já trava ele lá dentro, não tem como soltar fora) e o próprio container
    // também fica de fora (aninhar container dentro de container por arraste é além do pedido).
    moved.forEach((n) => {
      if (n.parentId || n.data?.isContainer) return
      const candidates = getIntersectingNodes(n).filter((cand) => cand.id !== n.id && cand.data?.isContainer && cand.data?.containerOpen)
      const target = deepestContainer(candidates, nodesById)
      if (target) budget.moveToContainer(n.data.item.id, target.data.item.id)
    })
  }, [budget, getIntersectingNodes, nodesById])

  const handleNodesDelete = useCallback((deleted) => {
    deleted.forEach((node) => {
      if (node.data?.item) handleNodeRemove(node.data.item.id, node.data.childCount)
    })
  }, [handleNodeRemove])

  // Ligação manual: o usuário arrasta de um handle a outro pra conectar dois cards — sem isso, só as
  // arestas automáticas do motor de sugestões apareciam no quadro.
  const [cable, setCable] = useState(CABLES[0].id)
  const handleConnect = useCallback((connection) => {
    budget.addConnection(connection.source, connection.target, connection.sourceHandle, connection.targetHandle, cable)
  }, [budget, cable])

  const handleEdgesDelete = useCallback((deleted) => {
    deleted.forEach((edge) => budget.removeConnection(edge.id))
  }, [budget])

  const handleDragOver = useCallback((e) => {
    if (readOnly) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
  }, [readOnly])

  // Drag-and-drop nativo (HTML5 DnD) da suggestions strip pro canvas — independente do drag interno
  // do React Flow usado pra mover nós já existentes.
  const handleDrop = useCallback((e) => {
    if (readOnly) return
    e.preventDefault()
    const payload = e.dataTransfer.getData('application/json')
    if (!payload) return
    const { key, label, categories } = JSON.parse(payload)
    const resolvedCategories = categories?.length ? categories : [key]
    const position = screenToFlowPosition({ x: e.clientX, y: e.clientY })
    setProductPrompt({ label, categories: resolvedCategories, fallbackTitle: categoryLabelByValue[resolvedCategories[0]] || label, position })
  }, [readOnly, screenToFlowPosition, categoryLabelByValue])

  // Botão direito com o cursor em cima de um container aberto -> "Adicionar item" do menu deve
  // nascer lá dentro, não solto no canvas atrás dele (mesmo teste de sobreposição do drag-and-drop
  // pra dentro de container, só que num ponto em vez de um node inteiro).
  function containerAtPosition(position) {
    const candidates = getIntersectingNodes({ x: position.x, y: position.y, width: 1, height: 1 })
      .filter((n) => n.data?.isContainer && n.data?.containerOpen)
    const hit = deepestContainer(candidates, nodesById)
    return hit ? hit.data.item.id : null
  }

  function handleCatalogItemSelect(_group, item) {
    const position = screenToFlowPosition(lastContextPosRef.current)
    setProductPrompt({ label: item.label, categories: [item.value], fallbackTitle: item.value, position, containerId: containerAtPosition(position) })
  }

  function handleProductPick(product) {
    if (productPrompt?.replaceItemId != null) budget.setItemProduct(productPrompt.replaceItemId, composeProductTitle(product), categoryIconByValue[product.category])
    else if (productPrompt) budget.addItem(composeProductTitle(product), 1, productPrompt.position, categoryIconByValue[product.category], productPrompt.containerId ?? null)
    setProductPrompt(null)
  }

  function handleProductSkip() {
    if (productPrompt && productPrompt.replaceItemId == null) budget.addItem(productPrompt.fallbackTitle, 1, productPrompt.position, categoryIconByValue[productPrompt.categories[0]], productPrompt.containerId ?? null)
    setProductPrompt(null)
  }

  // Exposto pro clique no "+" da listinha lateral (SuggestionsStrip é irmã deste componente em
  // BudgetView, não filha — só um ref alcança o estado do prompt daqui). Sem ponto de solto, então
  // position fica indefinida e useBudget decide o layout automático, igual ao clique de antes.
  useImperativeHandle(ref, () => ({
    addSuggestion(req) {
      const resolvedCategories = req.categories?.length ? req.categories : [req.key]
      setProductPrompt({ label: req.label, categories: resolvedCategories, fallbackTitle: categoryLabelByValue[resolvedCategories[0]] || req.label, position: undefined })
    },
  }))

  return (
    <>
      <ContextMenu onOpenChange={(open) => { if (!open) setAddQuery('') }}>
        <ContextMenuTrigger asChild>
        <div
          onContextMenu={(e) => { lastContextPosRef.current = { x: e.clientX, y: e.clientY } }}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
          className="size-full bg-flow-canvas"
        >
          <ReactFlow
            nodes={nodes}
            edges={displayEdges}
            nodeTypes={nodeTypes}
            onNodesChange={onNodesChange}
            onNodeDragStop={handleNodeDragStop}
            onNodesDelete={handleNodesDelete}
            onEdgesChange={onEdgesChange}
            onConnect={handleConnect}
            onEdgesDelete={handleEdgesDelete}
            connectionMode="loose"
            connectionRadius={45}
            deleteKeyCode={readOnly ? [] : ['Delete', 'Backspace']}
            nodesDraggable={!readOnly}
            nodesConnectable={!readOnly}
            elementsSelectable={!readOnly}
            // Sem arrastar nem selecionar (orçamento fechado), o React Flow põe pointer-events:none
            // no node inteiro e mata os botões de dentro ("Abrir/Fechar Container"). Um onNodeClick,
            // mesmo vazio, é o que ele usa pra manter o node clicável.
            onNodeClick={noop}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={2} color="var(--color-flow-grid)" />
            <Panel position="bottom-left" className="flex flex-col gap-1 rounded-lg border border-border bg-card/90 p-2 text-xs">
              <span className="font-medium text-muted-foreground">{readOnly ? 'Cabos' : 'Cabo da próxima ligação'}</span>
              {CABLES.map((c) => (
                <button
                  key={c.id} type="button" disabled={readOnly} onClick={() => setCable(c.id)} aria-pressed={cable === c.id}
                  className={`flex items-center gap-2 rounded px-1.5 py-0.5 text-left ${cable === c.id && !readOnly ? 'bg-accent' : ''}`}
                >
                  <span className="h-0.5 w-5 rounded" style={{ background: c.color }} />{c.label}
                </button>
              ))}
            </Panel>
          </ReactFlow>
        </div>
      </ContextMenuTrigger>

      <ContextMenuContent className="w-64">
        {!readOnly ? (
          <>
            <ContextMenuSub>
              <ContextMenuSubTrigger><FontAwesomeIcon icon={faPlus} className="size-4" /> Adicionar item</ContextMenuSubTrigger>
              <ContextMenuSubContent className="max-h-[70vh] w-64 overflow-y-auto">
                <CatalogSearch value={addQuery} onChange={setAddQuery} />
                {!addResults.length ? <p className="px-2 py-1.5 text-sm text-muted-foreground">Nada encontrado.</p> : null}
                {/* Sem busca: grupos em submenus, como antes. Com busca: resultado aberto, grupo como título. */}
                {addQuery.trim() ? addResults.map((group) => (
                  <ContextMenuGroup key={group.group}>
                    <ContextMenuLabel className="text-xs text-muted-foreground">{group.group}</ContextMenuLabel>
                    {group.items.map((item) => (
                      <ContextMenuItem key={item.value} onSelect={() => handleCatalogItemSelect(group.group, item)}>
                        {item.label}
                      </ContextMenuItem>
                    ))}
                  </ContextMenuGroup>
                )) : addResults.map((group) => (
                  <ContextMenuSub key={group.group}>
                    <ContextMenuSubTrigger>{group.group}</ContextMenuSubTrigger>
                    <ContextMenuSubContent className="max-h-[70vh] overflow-y-auto">
                      {group.items.map((item) => (
                        <ContextMenuItem key={item.value} onSelect={() => handleCatalogItemSelect(group.group, item)}>
                          {item.label}
                        </ContextMenuItem>
                      ))}
                    </ContextMenuSubContent>
                  </ContextMenuSub>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
            <ContextMenuSeparator />
          </>
        ) : null}

        <ContextMenuItem onSelect={() => zoomIn()}><FontAwesomeIcon icon={faMagnifyingGlassPlus} className="size-4" /> Aumentar zoom</ContextMenuItem>
        <ContextMenuItem onSelect={() => zoomOut()}><FontAwesomeIcon icon={faMagnifyingGlassMinus} className="size-4" /> Diminuir zoom</ContextMenuItem>
        <ContextMenuItem onSelect={() => fitView()}><FontAwesomeIcon icon={faExpand} className="size-4" /> Centralizar</ContextMenuItem>

        {!readOnly ? (
          <>
            <ContextMenuSeparator />
            <ContextMenuItem
              disabled={!budget.items.length || budget.priceLoading}
              onSelect={() => budget.checkPrices()}
            >
              <FontAwesomeIcon icon={faSackDollar} className="size-4" /> Verificar preços
            </ContextMenuItem>
            <ContextMenuItem
              variant="destructive"
              disabled={!budget.items.length}
              onSelect={() => budget.clearAll()}
            >
              <FontAwesomeIcon icon={faTrashCan} className="size-4" /> Limpar fluxo
            </ContextMenuItem>
          </>
        ) : null}
      </ContextMenuContent>
    </ContextMenu>

    <ProductPickerDialog
      prompt={productPrompt}
      onPick={handleProductPick}
      onSkip={handleProductSkip}
      onOpenChange={(open) => { if (!open) setProductPrompt(null) }}
      onGoToProducts={() => { setProductPrompt(null); onGoToProducts?.() }}
    />
    </>
  )
})
