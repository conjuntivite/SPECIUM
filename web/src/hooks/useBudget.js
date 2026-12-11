import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getCategories, getProducts, getPrices, getSuggestions, getBudget, updateBudget, uploadFloorPlan as uploadFloorPlanFile } from '@/lib/api'
import { parseBRL } from '@/lib/money'
import { COVERAGE_DEFAULTS, lensOf } from '@/lib/coverage'
import { CONTAINER_GRID, containerNodeSize } from '@/components/budget/FlowNode'
import { dedupeUnsatisfiedSuggestions } from '@/lib/suggestions'
import { cableById } from '@/lib/cables'
import { addContainerCopy, dropItemFromLayout, itemCategory, productTitle, rebalanceLayout, swapProduct } from '@/lib/budgetItems'

// Nó tem 220px de largura — 300px de passo deixa ~80px de vão entre eles.
const NODE_SPACING_X = 300
// Debounce do autosave — evita um PATCH por frame de arraste (onNodeDragStop chama updatePosition
// a cada node solto do grupo movido).
const SAVE_DEBOUNCE_MS = 500
// Mudanças dentro desta janela viram um passo só do Desfazer — soltar um grupo arrastado chama
// updatePosition uma vez por node, e abrir container dispara toggle + auto-ajuste em sequência.
const UNDO_COALESCE_MS = 300
const UNDO_LIMIT = 100

function clampQuantity(value) {
  const n = Math.trunc(Number(value))
  return Number.isFinite(n) && n > 0 ? Math.min(n, 999) : 1
}

// Mesmo saneamento que a leitura do localStorage sempre fez — agora aplicado ao que vem da API,
// que é uma fonte igualmente "não confiável" (documento pode ter sido salvo por uma versão antiga).
function sanitizeItems(rawItems) {
  const items = Array.isArray(rawItems)
    ? rawItems.filter((item) => item && typeof item.title === 'string' && item.title.trim() && Number.isFinite(item.id))
    : []
  return items.map((item) => ({
    id: item.id, title: item.title, quantity: clampQuantity(item.quantity), icon: item.icon || null,
    containerId: Number.isFinite(item.containerId) ? item.containerId : null,
    containerOpen: item.containerOpen !== false,
    containerSize: item.containerSize && Number.isFinite(item.containerSize.width) && Number.isFinite(item.containerSize.height)
      ? { width: item.containerSize.width, height: item.containerSize.height }
      : null,
    averagePrice: null, bestOffer: null,
  }))
}

function sanitizePositions(rawPositions) {
  return rawPositions && typeof rawPositions === 'object' && !Array.isArray(rawPositions) ? rawPositions : {}
}

// Ligações manuais que o próprio usuário desenha entre os cards (arrastando de um handle a outro),
// separadas das arestas automáticas do motor de sugestões — sobrevivem independente do que o motor
// recalcula a cada mudança nos itens.
function sanitizeConnections(rawConnections) {
  return Array.isArray(rawConnections)
    ? rawConnections.filter((c) => c && typeof c.id === 'string' && typeof c.source === 'string' && typeof c.target === 'string')
    : []
}

// Mesma checagem de forma serve pro mapLayout (lat/lng geográfico) e pro floorPlanLayout (pixel da
// imagem enviada) — ambos são só { markers, lines }, a diferença está no espaço de coordenadas.
// null/undefined contam como iguais entre si ("sem valor gravado").
const samePoint = (a, b) => (!a && !b) || (!!a && !!b && a.x === b.x && a.y === b.y)
const sameSize = (a, b) => (!a && !b) || (!!a && !!b && a.width === b.width && a.height === b.height)

function sanitizeLayout(rawLayout) {
  return rawLayout && typeof rawLayout === 'object' && !Array.isArray(rawLayout) ? rawLayout : {}
}

export const itemFlowKey = (item) => `item-${item.id}`

// Sobe a cadeia containerId a partir de um item até achar o ancestral visível mais próximo — um
// item some do canvas quando o container dele (ou o container do container...) está fechado, mas
// continua existindo pros cálculos (orçamento, edges). Usado tanto pra decidir se um item vira node
// quanto pra reancorar uma aresta técnica que apontava pra um item agora escondido.
function nearestVisibleAncestorId(itemId, itemsById) {
  let cursor = itemsById.get(itemId)
  if (!cursor) return itemId
  while (cursor.containerId != null) {
    const parent = itemsById.get(cursor.containerId)
    if (!parent) break // containerId órfão (pai removido) — trata como visível daqui
    if (parent.containerOpen !== false) break // pai aberto: este item aparece
    cursor = parent // pai fechado: sobe mais um nível (containers aninhados)
  }
  return cursor.id
}

export function useBudget(budgetId) {
  const nextItemIdRef = useRef(0)

  const [items, setItems] = useState([])
  const [positions, setPositions] = useState({})
  const [connections, setConnections] = useState([])
  const [mapLayout, setMapLayout] = useState({})
  // Alternativa ao mapa: mesma forma (markers/lines), mas em coordenadas de pixel da imagem
  // enviada, não lat/lng geográfico — ver FloorPlanCanvas. `floorPlan` é null até o consultor
  // enviar uma imagem (`uploadFloorPlan`); a partir daí carrega { path, width, height }.
  const [floorPlan, setFloorPlan] = useState(null)
  const [floorPlanLayout, setFloorPlanLayout] = useState({})
  const [status, setStatus] = useState('aberto')
  // Snapshot do que já está gravado no servidor — canvas (itens/posições/conexões/etapa) só
  // persiste com um clique explícito em "Salvar" (ver `save`); "Cancelar" (`discard`) volta pra cá.
  // Endereço e mapLayout continuam com vida própria (têm sua própria ação/autosave), fora deste
  // snapshot.
  const lastSavedRef = useRef({ items: [], positions: {}, connections: [], status: 'aberto' })
  const [name, setName] = useState(null)
  const [address, setAddress] = useState(null)
  const [number, setNumber] = useState(null)
  const [addressParts, setAddressParts] = useState(null)
  const [lat, setLat] = useState(null)
  const [lng, setLng] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [suggestionsData, setSuggestionsData] = useState({ requirements_by_category: {}, items: [] })
  const [priceLoading, setPriceLoading] = useState(false)
  const [priceError, setPriceError] = useState('')
  // Lista crua de categorias (com canBeContainer) — não o catálogo agrupado de useCategories(),
  // que descarta esse campo a propósito (ele só serve pra popular seletor/menu). Mesmo padrão de
  // fetch direto que CategoriesView.jsx já usa.
  const [categories, setCategories] = useState([])
  useEffect(() => {
    getCategories().then((data) => setCategories(data.categories || [])).catch(() => {})
  }, [])

  // Ficha (datasheet) das câmeras cadastradas, por título do item — vence a lente lida do nome.
  // Da mesma lista: dimensões dos equipamentos e as caixas (rack/quadro) para o encaixe no mapa.
  const [cameraSpecs, setCameraSpecs] = useState(() => new Map())
  const [enclosureCatalog, setEnclosureCatalog] = useState(() => ({ specsByTitle: new Map(), boxes: [] }))
  useEffect(() => {
    getProducts().then(({ products = [] }) => {
      setCameraSpecs(new Map(products.filter((p) => p.camera).map((p) => [productTitle(p), p.camera])))
      setEnclosureCatalog({
        specsByTitle: new Map(products.filter((p) => p.dimensions).map((p) => [productTitle(p), p.dimensions])),
        boxes: products.filter((p) => p.enclosure).map((p) => ({ title: productTitle(p), enclosure: p.enclosure })),
      })
    }).catch(() => {})
  }, [])

  // Carrega o orçamento do backend uma vez por budgetId — troca a fonte de verdade de
  // localStorage pra Mongo (Fase 2), mesma sanitização que a leitura do localStorage sempre fez.
  useEffect(() => {
    let cancelled = false
    setLoaded(false)
    getBudget(budgetId).then((data) => {
      if (cancelled) return
      const loadedItems = sanitizeItems(data.items)
      nextItemIdRef.current = loadedItems.reduce((max, item) => Math.max(max, item.id), 0)
      setItems(loadedItems)
      setPositions(sanitizePositions(data.positions))
      setConnections(sanitizeConnections(data.connections))
      setMapLayout(sanitizeLayout(data.mapLayout))
      setFloorPlan(data.floorPlan || null)
      setFloorPlanLayout(sanitizeLayout(data.floorPlanLayout))
      const loadedStatus = data.status || 'aberto'
      setStatus(loadedStatus)
      lastSavedRef.current = {
        items: loadedItems,
        positions: sanitizePositions(data.positions),
        connections: sanitizeConnections(data.connections),
        status: loadedStatus,
      }
      setName(data.name || null)
      setAddress(data.address || null)
      setNumber(data.number || null)
      setAddressParts(data.addressParts || null)
      setLat(Number.isFinite(data.lat) ? data.lat : null)
      setLng(Number.isFinite(data.lng) ? data.lng : null)
      setLoaded(true)
    }).catch(() => { if (!cancelled) setLoaded(true) })
    return () => { cancelled = true }
  }, [budgetId])

  // Desfazer/Refazer (Ctrl+Z / Ctrl+Y / botões) do canvas: pilhas de snapshots { items, positions,
  // connections } empilhados por efeito a cada mudança, sem precisar instrumentar cada ação. Carga
  // do orçamento, checagem de preço e o próprio desfazer/refazer pulam a pilha (`skipUndoRef`);
  // qualquer mudança nova do usuário zera o Refazer, igual Excel/Word. ponytail: snapshot inteiro
  // por passo — ok pro tamanho de um orçamento; vira diff se ficar pesado.
  const [undoStack, setUndoStack] = useState([])
  const [redoStack, setRedoStack] = useState([])
  const undoPrevRef = useRef(null)
  const undoLastPushRef = useRef(0)
  const skipUndoRef = useRef(true)
  useEffect(() => {
    const current = { items, positions, connections }
    const previous = undoPrevRef.current
    undoPrevRef.current = current
    if (!loaded) { skipUndoRef.current = true; return } // o render em que a carga chega não é passo
    if (skipUndoRef.current || !previous) { skipUndoRef.current = false; return }
    const now = Date.now()
    if (now - undoLastPushRef.current > UNDO_COALESCE_MS) setUndoStack((prev) => [...prev.slice(-(UNDO_LIMIT - 1)), previous])
    undoLastPushRef.current = now
    setRedoStack([])
  }, [items, positions, connections, loaded])
  useEffect(() => { setUndoStack([]); setRedoStack([]) }, [budgetId])

  // Tira o topo de `from`, guarda o estado atual em `to` e restaura o snapshot.
  const travel = useCallback((from, setFrom, setTo) => {
    if (!from.length) return
    const snapshot = from[from.length - 1]
    setFrom((prev) => prev.slice(0, -1))
    setTo((prev) => [...prev.slice(-(UNDO_LIMIT - 1)), { items, positions, connections }])
    skipUndoRef.current = true
    undoLastPushRef.current = 0 // próxima mudança depois de desfazer/refazer é sempre um passo novo
    // Preço já buscado continua valendo pro mesmo item/título — desfazer não apaga a checagem.
    const priceById = new Map(items.map((item) => [item.id, item]))
    setItems(snapshot.items.map((item) => {
      const now = priceById.get(item.id)
      return now && now.title === item.title ? { ...item, averagePrice: now.averagePrice, bestOffer: now.bestOffer } : item
    }))
    setPositions(snapshot.positions)
    setConnections(snapshot.connections)
  }, [items, positions, connections])
  const undo = useCallback(() => travel(undoStack, setUndoStack, setRedoStack), [travel, undoStack])
  const redo = useCallback(() => travel(redoStack, setRedoStack, setUndoStack), [travel, redoStack])

  // Chamado pelo BudgetView depois que POST /api/budgets/:id/address volta com sucesso — evita um
  // segundo round-trip só pra reler o que a resposta já trouxe. Não mexe em status: definir/editar
  // endereço é uma ação independente da etapa do orçamento.
  const applyAddress = useCallback((updatedBudget) => {
    const nextLat = Number.isFinite(updatedBudget.lat) ? updatedBudget.lat : null
    const nextLng = Number.isFinite(updatedBudget.lng) ? updatedBudget.lng : null
    // Endereço mudou de lugar: a flag arrastada (mapLayout.addressPoint) era do endereço antigo —
    // descarta pra ela voltar a seguir o ponto geocodificado novo.
    if (nextLat !== lat || nextLng !== lng) setMapLayout((prev) => ({ ...prev, addressPoint: null }))
    setAddress(updatedBudget.address || null)
    setNumber(updatedBudget.number || null)
    setAddressParts(updatedBudget.addressParts || null)
    setLat(nextLat)
    setLng(nextLng)
  }, [lat, lng])

  // mapLayout continua com autosave automático (debounced) — é edição feita na tela do mapa, uma
  // jornada separada da do canvas, sem botão Salvar/Cancelar próprio. Uma mudança de posição durante
  // um arraste dispara isso a cada frame; sem o debounce seria um PATCH por frame.
  const mapSaveTimeoutRef = useRef(null)
  useEffect(() => {
    if (!loaded) return
    clearTimeout(mapSaveTimeoutRef.current)
    mapSaveTimeoutRef.current = setTimeout(() => {
      updateBudget(budgetId, { mapLayout }).catch(() => { /* autosave silencioso — próxima mudança tenta de novo */ })
    }, SAVE_DEBOUNCE_MS)
    return () => clearTimeout(mapSaveTimeoutRef.current)
  }, [mapLayout, loaded, budgetId])

  // Mesmo autosave debounced do mapLayout, agora pro layout da planta baixa (posições em pixel da
  // imagem enviada) — telas irmãs, mesmo padrão de persistência.
  const floorPlanSaveTimeoutRef = useRef(null)
  useEffect(() => {
    if (!loaded) return
    clearTimeout(floorPlanSaveTimeoutRef.current)
    floorPlanSaveTimeoutRef.current = setTimeout(() => {
      updateBudget(budgetId, { floorPlanLayout }).catch(() => { /* autosave silencioso — próxima mudança tenta de novo */ })
    }, SAVE_DEBOUNCE_MS)
    return () => clearTimeout(floorPlanSaveTimeoutRef.current)
  }, [floorPlanLayout, loaded, budgetId])

  // Lê as dimensões reais do arquivo antes de enviar — o servidor não abre a imagem, só precisa
  // saber o tamanho pra montar os limites do canvas (ver FloorPlanCanvas: L.CRS.Simple).
  // createImageBitmap é nativo do navegador, sem depender de <img> escondida nem lib nova.
  const uploadFloorPlan = useCallback(async (file) => {
    const bitmap = await createImageBitmap(file)
    const { width, height } = bitmap
    bitmap.close()
    const updated = await uploadFloorPlanFile(budgetId, file, width, height)
    setFloorPlan(updated.floorPlan)
    setFloorPlanLayout(sanitizeLayout(updated.floorPlanLayout))
  }, [budgetId])

  function itemsPayload(list) {
    return list.map(({ id, title, quantity, icon, containerId, containerOpen, containerSize }) => ({ id, title, quantity, icon, containerId, containerOpen, containerSize }))
  }

  // Salvar do canvas (itens/posições/conexões) é explícito, não mais debounced — não mexe em etapa,
  // essa é decisão do consultor (ver `changeStatus`), nunca um efeito colateral de salvar.
  const save = useCallback(async () => {
    await updateBudget(budgetId, { items: itemsPayload(items), positions, connections })
    lastSavedRef.current = { ...lastSavedRef.current, items, positions, connections }
  }, [budgetId, items, positions, connections])

  // Compara o que o Salvar gravaria (não as referências: preço buscado também troca `items`).
  const savedSnapshot = lastSavedRef.current
  const hasUnsavedChanges = JSON.stringify([itemsPayload(items), positions, connections])
    !== JSON.stringify([itemsPayload(savedSnapshot.items), savedSnapshot.positions, savedSnapshot.connections])

  // Cancelar descarta o que foi mexido no canvas desde o último Salvar (ou desde que o orçamento
  // carregou) — volta pro snapshot, não mexe no que já está gravado no servidor.
  const discard = useCallback(() => {
    const snapshot = lastSavedRef.current
    setItems(snapshot.items)
    setPositions(snapshot.positions)
    setConnections(snapshot.connections)
    setStatus(snapshot.status)
  }, [])

  // Troca de etapa é sempre uma ação explícita do consultor (seletor no canvas), nunca automática —
  // grava na hora, independente de Salvar. "fechado" trava o orçamento pra só-leitura no servidor
  // (updateBudgetForUser), então essa é a última troca possível por aqui.
  // Nome do orçamento grava na hora, igual à etapa — não entra no Salvar/Cancelar do canvas.
  const rename = useCallback(async (nextName) => {
    const updated = await updateBudget(budgetId, { name: nextName })
    setName(updated.name || null)
  }, [budgetId])

  const changeStatus = useCallback(async (nextStatus) => {
    await updateBudget(budgetId, { status: nextStatus })
    lastSavedRef.current = { ...lastSavedRef.current, status: nextStatus }
    setStatus(nextStatus)
  }, [budgetId])

  // Guarda de race condition: cada mudança em `items` dispara seu próprio fetch de sugestões — se
  // duas ficam "no ar" ao mesmo tempo, a resposta mais antiga não pode sobrescrever a mais nova.
  const generationRef = useRef(0)
  useEffect(() => {
    const generation = ++generationRef.current
    if (!items.length) {
      setSuggestionsData({ requirements_by_category: {}, items: [] })
      return
    }
    getSuggestions(items.map((item) => ({ title: item.title, quantity: item.quantity })))
      .then((data) => {
        if (generation === generationRef.current) setSuggestionsData(data)
      })
      .catch(() => { /* segue exibindo só os itens confirmados, sem sugestões, se o servidor não responder */ })
  }, [items])

  const addItem = useCallback((rawTitle, rawQuantity = 1, dropPosition, icon = null, containerId = null) => {
    const title = (rawTitle || '').trim()
    if (!title) return
    const previousItem = items[items.length - 1]
    const newId = ++nextItemIdRef.current
    const newItem = { id: newId, title, quantity: clampQuantity(rawQuantity), icon: icon || null, containerId, containerOpen: true, averagePrice: null, bestOffer: null }
    const flowKey = itemFlowKey(newItem)
    setItems((prev) => [...prev, newItem])
    // Item que nasce dentro de um container não precisa de posição própria — a grade do container
    // (useBudget: `nodes`) calcula a posição dele sozinha a cada render.
    if (containerId == null) {
      setPositions((prev) => {
        if (prev[flowKey]) return prev
        const previousPos = previousItem && prev[itemFlowKey(previousItem)]
        const pos = dropPosition || (previousPos ? { x: previousPos.x + NODE_SPACING_X, y: previousPos.y } : { x: 60, y: 60 })
        return { ...prev, [flowKey]: pos }
      })
    }
  }, [items])

  // Excluir um item nunca exclui em cascata o que estava dentro dele (recurso-container.txt, seção
  // 11) — os filhos só perdem o container (voltam soltos pro canvas principal). A confirmação "tem
  // certeza, isso tem N equipamentos dentro" é responsabilidade de quem chama (BudgetCanvas), não
  // desta função — remover sem perguntar tem que continuar seguro de qualquer forma.
  const removeItem = useCallback((itemId) => {
    setItems((prev) => prev
      .filter((item) => item.id !== itemId)
      .map((item) => (item.containerId === itemId ? { ...item, containerId: null } : item)))
    const flowKey = itemFlowKey({ id: itemId })
    setConnections((prev) => prev.filter((c) => c.source !== flowKey && c.target !== flowKey))
    setMapLayout((prev) => dropItemFromLayout(prev, itemId))
    setFloorPlanLayout((prev) => dropItemFromLayout(prev, itemId))
  }, [])

  // Ligação manual entre dois cards, arrastada de um handle a outro — independente do motor de
  // sugestões, o usuário decide o que conecta com o quê. Guarda também de qual lado saiu e em qual
  // lado entrou (sourceHandle/targetHandle) — sem isso o desenho da linha ignora onde o cursor
  // realmente soltou e cai sempre no primeiro handle do node (o do topo). Ignora ligação repetida
  // entre o mesmo par de lados.
  const addConnection = useCallback((source, target, sourceHandle, targetHandle, cable = 'rede') => {
    if (!source || !target || source === target) return
    const id = `manual-${source}(${sourceHandle})->${target}(${targetHandle})`
    setConnections((prev) => (prev.some((c) => c.id === id) ? prev : [...prev, { id, source, target, sourceHandle, targetHandle, cable }]))
  }, [])

  const removeConnection = useCallback((id) => {
    setConnections((prev) => prev.filter((c) => c.id !== id))
  }, [])

  // Atribuir ícone na hora, direto do mapa — usado quando o item não veio de um produto cadastrado
  // com ícone (cadastro em branco vira o box genérico até alguém escolher um aqui).
  const setItemIcon = useCallback((itemId, icon) => {
    setItems((prev) => prev.map((item) => (item.id === itemId ? { ...item, icon: icon || null } : item)))
  }, [])

  // Item genérico (só a categoria, ex.: vindo do Assistente) ganha o produto escolhido: troca título
  // e ícone e mantém quantidade, posição, ligações e container. Preço/oferta já buscados eram da
  // categoria genérica, não do modelo — zera pra não mostrar valor de outro produto.
  const setItemProduct = useCallback((itemId, title, icon) => {
    setItems((prev) => prev.map((item) => (
      item.id === itemId ? { ...item, title, icon: icon || item.icon, averagePrice: null, bestOffer: null } : item
    )))
  }, [])

  // Troca o produto de UMA unidade (Ambiente 3D da câmera) e devolve o id do item ao qual ela passa a
  // pertencer — quem chama aponta o marcador pra ele. Item novo nasce ao lado do original.
  const swapItemProduct = useCallback((itemId, title) => {
    const result = swapProduct(items, itemId, title, nextItemIdRef.current + 1)
    if (result.created) {
      nextItemIdRef.current = result.created.id
      if (result.created.containerId == null) {
        setPositions((prev) => {
          const from = prev[itemFlowKey({ id: itemId })]
          return { ...prev, [itemFlowKey(result.created)]: from ? { x: from.x + NODE_SPACING_X, y: from.y } : { x: 60, y: 60 } }
        })
      }
    }
    if (result.items !== items) setItems(result.items)
    if (result.targetId !== itemId) {
      // A vista aberta reescreve o próprio layout no próximo emit (já com o marcador trocado); o ajuste
      // vale pra vista fechada, que pode ficar com mais câmeras do item antigo que a quantidade nova.
      const left = result.items.find((it) => it.id === itemId).quantity
      setMapLayout((prev) => rebalanceLayout(prev, itemId, result.targetId, left))
      setFloorPlanLayout((prev) => rebalanceLayout(prev, itemId, result.targetId, left))
    }
    return result.targetId
  }, [items])

  const updatePosition = useCallback((flowKey, pos) => {
    setPositions((prev) => ({ ...prev, [flowKey]: pos }))
  }, [])

  // Várias posições de uma vez (auto-ajuste ao abrir um container, ver BudgetCanvas.jsx) — um único
  // merge em vez de N chamadas de updatePosition.
  const updatePositions = useCallback((updates) => {
    setPositions((prev) => ({ ...prev, ...updates }))
  }, [])

  // Container: mover item pra dentro/fora, abrir/fechar. `moveToContainer(itemId, null)` equivale a
  // `removeFromContainer`. Bloqueia ciclo (Rack A dentro do Rack B dentro do Rack A) subindo a
  // cadeia containerId a partir do alvo — se ela chegar no próprio item sendo movido, recusa.
  const moveToContainer = useCallback((itemId, containerId) => {
    if (itemId === containerId) return
    setItems((prev) => {
      if (containerId != null) {
        const byId = new Map(prev.map((item) => [item.id, item]))
        let cursor = containerId
        while (cursor != null) {
          if (cursor === itemId) return prev // ciclo — recusa
          cursor = byId.get(cursor)?.containerId ?? null
        }
      }
      return prev.map((item) => (item.id === itemId ? { ...item, containerId } : item))
    })
  }, [])

  const removeFromContainer = useCallback((itemId) => moveToContainer(itemId, null), [moveToContainer])

  // Abrir/fechar container não pode desarrumar o que o usuário arrumou. Toda abertura roda o
  // auto-ajuste de novo (BudgetCanvas.jsx: empurra só quem o container aberto cobriu) com as posições
  // de agora — cards adicionados ou arrastados depois da última abertura também abrem espaço.
  // `openAdjustmentsRef` (ref de sessão: não re-renderiza nem persiste) guarda, por container, o que o
  // ajuste da última abertura mexeu — { positions: { flowKey: { from, to } }, sizes: { itemId: { from, to } } }.
  // Fechar desfaz isso e esquece; só mexe no que ainda está do jeito que o ajuste deixou (se o usuário
  // arrastou/redimensionou depois, a mão dele vence).
  const openAdjustmentsRef = useRef(new Map())

  // Devolve true quando o container está abrindo (quem chama roda o ajuste e grava com
  // `applyOpenAdjustments`).
  const toggleContainer = useCallback((itemId) => {
    const current = items.find((i) => i.id === itemId)
    if (!current) return false
    const opening = current.containerOpen === false
    const adjustment = opening ? null : openAdjustmentsRef.current.get(itemId)
    openAdjustmentsRef.current.delete(itemId)
    if (adjustment) {
      setPositions((prev) => {
        const next = { ...prev }
        Object.entries(adjustment.positions).forEach(([key, change]) => {
          if (!samePoint(prev[key], change.to)) return
          if (change.from) next[key] = change.from
          else delete next[key] // não tinha posição gravada: volta pra posição padrão da grade
        })
        return next
      })
    }
    setItems((prev) => prev.map((item) => {
      const sizeChange = adjustment?.sizes[item.id]
      const next = sizeChange && sameSize(item.containerSize, sizeChange.to) ? { ...item, containerSize: sizeChange.from || null } : item
      return item.id === itemId ? { ...next, containerOpen: !item.containerOpen } : next
    }))
    return opening
  }, [items])

  // Aplica o auto-ajuste da abertura de `itemId` (vizinhos empurrados, containers
  // crescidos — abrir um aninhado pode obrigar o pai, o avô etc. a crescer no mesmo gesto) e grava o
  // antes/depois em `openAdjustmentsRef` pra fechar desfazer só isso.
  const applyOpenAdjustments = useCallback((itemId, positionUpdates, sizeUpdates) => {
    const record = { positions: {}, sizes: {} }
    openAdjustmentsRef.current.set(itemId, record)
    setPositions((prev) => {
      Object.entries(positionUpdates).forEach(([key, to]) => { record.positions[key] = { from: prev[key] || null, to } })
      return { ...prev, ...positionUpdates }
    })
    setItems((prev) => prev.map((item) => {
      const to = sizeUpdates[item.id]
      if (!to) return item
      record.sizes[item.id] = { from: item.containerSize || null, to }
      return { ...item, containerSize: to }
    }))
  }, [])

  // Tamanho manual do container (arrastar os cantos, NodeResizer do React Flow). Arrastar qualquer
  // canto que não seja o inferior-direito faz o NodeResizer mover o node (x/y) pra manter o canto
  // oposto fixo — sem gravar esse novo x/y aqui, o node volta pra posição antiga no próximo render
  // (o efeito em BudgetCanvas.jsx recalcula `nodes` a partir de `positions` assim que `containerSize`
  // muda), ficando maior mas "vazado" pro lado errado, com o filho aparentando ter sumido do card.
  const resizeContainer = useCallback((itemId, width, height, x, y) => {
    setItems((prev) => prev.map((item) => (item.id === itemId ? { ...item, containerSize: { width, height } } : item)))
    if (Number.isFinite(x) && Number.isFinite(y)) {
      setPositions((prev) => ({ ...prev, [itemFlowKey({ id: itemId })]: { x, y } }))
    }
  }, [])

  const clearAll = useCallback(() => {
    setItems([])
    setPositions({})
    setConnections([])
  }, [])

  const checkPrices = useCallback(async () => {
    if (!items.length || priceLoading) return
    setPriceLoading(true)
    setPriceError('')
    try {
      const data = await getPrices(items.map((item) => ({ label: item.title, search_term: item.title })))
      const resultByLabel = new Map((data.results || []).map((result) => [result.label, result]))
      skipUndoRef.current = true
      setItems((prev) => prev.map((item) => {
        const result = resultByLabel.get(item.title)
        return { ...item, averagePrice: result?.average_price || null, bestOffer: (result?.deals && result.deals[0]) || null }
      }))
    } catch (err) {
      setPriceError(err.message || 'Erro ao verificar preços.')
    } finally {
      setPriceLoading(false)
    }
  }, [items, priceLoading])

  // Item cuja categoria ainda tem requisito crítico não satisfeito ("sem isso não liga") — o card
  // dele no quadro ganha contorno vermelho pra chamar atenção, além da listinha de sugestões.
  const criticalItemIds = useMemo(() => {
    const ids = new Set()
    items.forEach((item, index) => {
      const category = suggestionsData.items?.[index]?.category
      const requirements = category && suggestionsData.requirements_by_category?.[category]
      if (!requirements) return
      if (requirements.some((req) => req.severity === 'critical' && !req.satisfied_by)) ids.add(item.id)
    })
    return ids
  }, [items, suggestionsData])

  // Categorias marcadas como container (cadastro de categorias). Um item "é container" se a
  // categoria detectada tiver canBeContainer=true OU se ele já tiver filhos de uma configuração
  // anterior — assim desmarcar o checkbox depois não esconde equipamento já guardado sem jeito de
  // tirar de lá.
  const containerCategoryValues = useMemo(
    () => new Set(categories.filter((c) => c.canBeContainer).map((c) => c.value)),
    [categories]
  )
  const isContainerItemIds = useMemo(() => {
    const ids = new Set()
    items.forEach((item, index) => {
      const category = suggestionsData.items?.[index]?.category
      if (category && containerCategoryValues.has(category)) ids.add(item.id)
    })
    items.forEach((item) => { if (item.containerId != null) ids.add(item.containerId) })
    return ids
  }, [items, suggestionsData, containerCategoryValues])

  // + num rack/quadro cria outra caixa (card novo, vazio), não ×2: cada uma tem os próprios equipamentos.
  // Se o mapa/planta tem mais marcadores do item que a quantidade (caixa "×2" antiga reduzida com −),
  // o que sobra passa para a caixa nova.
  const updateQuantity = useCallback((itemId, delta) => {
    if (delta > 0 && isContainerItemIds.has(itemId)) {
      const result = addContainerCopy(items, itemId, nextItemIdRef.current + 1)
      if (!result.created) return
      nextItemIdRef.current = result.created.id
      setItems(result.items)
      if (result.created.containerId == null) {
        setPositions((prev) => {
          const from = prev[itemFlowKey({ id: itemId })]
          return { ...prev, [itemFlowKey(result.created)]: from ? { x: from.x + NODE_SPACING_X, y: from.y } : { x: 60, y: 60 } }
        })
      }
      const left = items.find((it) => it.id === itemId).quantity
      setMapLayout((prev) => rebalanceLayout(prev, itemId, result.created.id, left))
      setFloorPlanLayout((prev) => rebalanceLayout(prev, itemId, result.created.id, left))
      return
    }
    setItems((prev) => prev.map((item) => (item.id === itemId ? { ...item, quantity: clampQuantity(item.quantity + delta) } : item)))
  }, [items, isContainerItemIds])

  // Itens cuja categoria mostra área de cobertura no mapa/planta (câmera, central de alarme sem
  // fio...) → { shape: 'cone' | 'circle' | 'camera', resolution padrão lida do título }. Mesma
  // associação item↔categoria por índice do container acima.
  const coverageByItemId = useMemo(() => {
    const shapeByCategory = new Map(categories.filter((c) => c.coverage).map((c) => [c.value, c.coverage]))
    const categoryValues = categories.map((c) => c.value)
    const map = new Map()
    items.forEach((item, index) => {
      const shape = shapeByCategory.get(itemCategory(item.title, suggestionsData.items?.[index]?.category, categoryValues))
      if (!shape) return
      const lens = lensOf(item.title, cameraSpecs.get(item.title))
      map.set(item.id, { shape, lens, resolution: lens.resolution ?? COVERAGE_DEFAULTS.resolution, angle: lens.angle })
    })
    return map
  }, [items, suggestionsData, categories, cameraSpecs])

  // Cabeçalho do card só fica verde depois que o item ganha uma ligação manual (linha desenhada pelo
  // usuário) com outro card — antes disso fica neutro, pra não passar a falsa impressão de que já
  // está "resolvido" dentro do fluxo. Ver FlowNode.jsx.
  const linkedFlowKeys = useMemo(() => {
    const set = new Set()
    connections.forEach((c) => { set.add(c.source); set.add(c.target) })
    return set
  }, [connections])

  // Um nó por item solto (na posição salva, ou 60+index*300 como fallback pra item antigo sem
  // posição) — item contido só vira node quando o container dele está aberto, aninhado nativamente
  // via parentId/extent do React Flow (BudgetCanvas liga connectionMode="loose" + o resto). Pai
  // sempre entra no array antes do filho (exigência do React Flow) — a recursão já garante isso.
  const nodes = useMemo(() => {
    const childrenByContainer = new Map()
    items.forEach((item) => {
      if (item.containerId == null) return
      if (!childrenByContainer.has(item.containerId)) childrenByContainer.set(item.containerId, [])
      childrenByContainer.get(item.containerId).push(item)
    })

    const result = []
    function pushNode(item, index, position, parentFlowKey) {
      const flowKey = itemFlowKey(item)
      const children = childrenByContainer.get(item.id) || []
      const isContainer = isContainerItemIds.has(item.id)
      const containerOpen = item.containerOpen !== false
      // Tamanho manual (arrastar os cantos) nunca fica menor que o mínimo pra caber a grade atual de
      // filhos — se o container ganhar mais filhos depois, o mínimo sobe e o tamanho acompanha, senão
      // um filho novo ficaria cortado fora da área visível do node.
      const autoSize = containerNodeSize(children.length)
      const containerSize = isContainer && containerOpen
        ? { width: Math.max(item.containerSize?.width || 0, autoSize.width), height: Math.max(item.containerSize?.height || 0, autoSize.height) }
        : null
      const data = {
        item, hasCriticalGap: criticalItemIds.has(item.id), isLinked: linkedFlowKeys.has(flowKey),
        isContainer, containerOpen, containerSize,
        childCount: children.length,
        childQuantityTotal: children.reduce((sum, c) => sum + c.quantity, 0),
        childValueTotal: children.reduce((sum, c) => {
          const v = parseBRL(c.averagePrice)
          return v !== null ? sum + v * c.quantity : sum
        }, 0) || null,
        containedIn: item.containerId,
      }
      const node = { id: flowKey, type: 'confirmed', position, data }
      if (parentFlowKey) { node.parentId = parentFlowKey; node.extent = 'parent' }
      if (containerSize) node.style = containerSize
      result.push(node)

      if (isContainer && containerOpen) {
        children.forEach((child, childIndex) => {
          const childFlowKey = itemFlowKey(child)
          // Livre pra arrastar dentro do container (mesma mecânica de sempre: onNodeDragStop no
          // BudgetCanvas já chama updatePosition pra qualquer node, incluindo filho) — a grade só
          // decide onde um filho recém-chegado nasce, antes do usuário arrastar ele pela primeira vez.
          const col = childIndex % CONTAINER_GRID.columns
          const row = Math.floor(childIndex / CONTAINER_GRID.columns)
          const fallbackPosition = { x: CONTAINER_GRID.originX + col * CONTAINER_GRID.spacingX, y: CONTAINER_GRID.originY + row * CONTAINER_GRID.spacingY }
          const childPosition = positions[childFlowKey] || fallbackPosition
          pushNode(child, childIndex, childPosition, flowKey)
        })
      }
    }

    items.filter((item) => item.containerId == null).forEach((item, index) => {
      const flowKey = itemFlowKey(item)
      const position = positions[flowKey] || { x: 60 + index * NODE_SPACING_X, y: 60 }
      pushNode(item, index, position, null)
    })
    return result
  }, [items, positions, criticalItemIds, isContainerItemIds, linkedFlowKeys])

  // Arestas manuais: o usuário desenha arrastando de um handle a outro — traço sólido, cor do tipo de cabo. Ficam
  // selecionáveis/deletáveis (Delete/Backspace). As ligações não são mais inferidas automaticamente
  // pelo motor de sugestões — o usuário decide quais equipamentos conectar no canvas.
  const manualEdges = useMemo(() => connections.map((c) => ({
    id: c.id, source: c.source, target: c.target,
    sourceHandle: c.sourceHandle, targetHandle: c.targetHandle, type: 'step',
    style: { stroke: cableById(c.cable).color, strokeWidth: 2 },
  })), [connections])

  // Reancora uma ligação manual que aponte pra um item escondido — dentro de um container fechado —
  // pro ancestral visível mais próximo, em vez de simplesmente sumir (é o que recurso-container.txt
  // mostra: Rack/Switch continuam recebendo a ligação externa da Câmera enquanto o Rack está
  // fechado). ponytail: duas ligações escondidas que reancoram no mesmo par (origem, destino)
  // colapsam numa aresta só — perde a contagem de "eram N", suficiente pro MVP. Só colapsa quando a
  // reancoragem de fato mudou uma ponta (item escondido) — ligações entre dois itens já visíveis
  // passam direto, cada uma com sua própria linha.
  const edges = useMemo(() => {
    const itemsById = new Map(items.map((item) => [item.id, item]))
    const remapEndpoint = (flowKey) => {
      const itemId = Number(flowKey.slice('item-'.length))
      return itemFlowKey({ id: nearestVisibleAncestorId(itemId, itemsById) })
    }
    const visible = []
    const bySourceTarget = new Map()
    for (const edge of manualEdges) {
      const source = remapEndpoint(edge.source)
      const target = remapEndpoint(edge.target)
      if (source === target) continue // os dois lados escondidos atrás do mesmo container
      if (source === edge.source && target === edge.target) { visible.push(edge); continue }
      const key = `${source}->${target}`
      if (!bySourceTarget.has(key)) bySourceTarget.set(key, { ...edge, source, target })
    }
    return [...visible, ...bySourceTarget.values()]
  }, [manualEdges, items])

  // Sugestões ainda não satisfeitas, deduplicadas entre âncoras que compartilham o mesmo requisito
  // (ex.: "Fonte 12V" pode ser sugestiva pro DVR e crítica/alternativa pra Câmera IP PoE ao mesmo
  // tempo) — fica a versão mais severa, não a primeira âncora processada.
  // `neededBy`: nomes das categorias do quadro que pedem aquele requisito (popup).
  const suggestions = useMemo(() => {
    const byCategory = suggestionsData.requirements_by_category || {}
    const labelByValue = new Map(categories.map((c) => [c.value, c.label]))
    return dedupeUnsatisfiedSuggestions(byCategory).map((req) => ({
      ...req,
      neededBy: Object.entries(byCategory)
        .filter(([, reqs]) => reqs.some((r) => r.key === req.key && !r.satisfied_by))
        .map(([value]) => labelByValue.get(value) || value),
    }))
  }, [suggestionsData, categories])

  const total = useMemo(() => items.reduce((sum, item) => {
    const unitValue = parseBRL(item.averagePrice)
    return unitValue !== null ? sum + unitValue * item.quantity : sum
  }, 0), [items])

  return {
    loaded,
    items,
    nodes,
    edges,
    suggestions,
    total,
    coverageByItemId,
    enclosureCatalog,
    mapLayout,
    setMapLayout,
    floorPlan,
    floorPlanLayout,
    setFloorPlanLayout,
    uploadFloorPlan,
    status,
    save,
    hasUnsavedChanges,
    discard,
    undo,
    canUndo: undoStack.length > 0,
    redo,
    canRedo: redoStack.length > 0,
    changeStatus,
    name,
    rename,
    address,
    number,
    addressParts,
    lat,
    lng,
    applyAddress,
    priceLoading,
    priceError,
    addItem,
    removeItem,
    setItemIcon,
    updateQuantity,
    setItemProduct,
    swapItemProduct,
    updatePosition,
    updatePositions,
    addConnection,
    removeConnection,
    moveToContainer,
    removeFromContainer,
    toggleContainer,
    resizeContainer,
    applyOpenAdjustments,
    clearAll,
    checkPrices,
  }
}
