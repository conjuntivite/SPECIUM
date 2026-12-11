import { normalizeSearch } from './utils.js'
// Trocar o produto de UMA unidade de um item do orçamento (o consultor troca o modelo da câmera no
// Ambiente 3D). Puro: devolve os itens novos e o id do item ao qual essa unidade passa a pertencer.
// - 1 unidade: o próprio item troca de título (preço/oferta eram do produto anterior: zera).
// - Várias: o item perde 1 e a unidade vai pra um item com esse produto no mesmo container, ou um novo (`newId`).
export function swapProduct(items, itemId, title, newId) {
  const item = items.find((it) => it.id === itemId)
  if (!item || item.title === title) return { items, targetId: itemId, created: null }
  if (item.quantity <= 1) {
    return {
      items: items.map((it) => (it.id === itemId ? { ...it, title, averagePrice: null, bestOffer: null } : it)),
      targetId: itemId,
      created: null,
    }
  }
  const decremented = items.map((it) => (it.id === itemId ? { ...it, quantity: it.quantity - 1 } : it))
  const existing = items.find((it) => it.id !== itemId && it.title === title && it.containerId === item.containerId)
  if (existing) {
    return {
      items: decremented.map((it) => (it.id === existing.id ? { ...it, quantity: it.quantity + 1 } : it)),
      targetId: existing.id,
      created: null,
    }
  }
  const created = { id: newId, title, quantity: 1, icon: item.icon, containerId: item.containerId, containerOpen: true, averagePrice: null, bestOffer: null }
  return { items: [...decremented, created], targetId: newId, created }
}

// Rack/quadro não vira "×2": cada caixa tem os próprios equipamentos dentro (e a própria montagem no
// mapa), então + cria outra caixa do mesmo produto, vazia, num card novo (`newId`).
export function addContainerCopy(items, itemId, newId) {
  const item = items.find((it) => it.id === itemId)
  if (!item) return { items, created: null }
  const created = { ...item, id: newId, quantity: 1, containerOpen: true }
  return { items: [...items, created], created }
}

// Categoria de um item: a que o servidor detectou (sugestões) vence; enquanto ela não chega (item recém
// criado, ex.: troca de câmera), o título — "categoria marca modelo" (BudgetCanvas) ou só a categoria.
// A mais longa ganha ("Câmera IP PoE" antes de "Câmera IP").
export function itemCategory(title, detected, categoryValues) {
  if (detected) return detected
  const matches = categoryValues.filter((value) => title === value || title.startsWith(`${value} `))
  return matches.sort((a, b) => b.length - a.length)[0] ?? null
}

// Depois de separar uma unidade (swapProduct), a vista que não estava aberta (mapa ou planta) pode ter
// mais marcadores do item antigo que a quantidade nova: o último passa pro item novo, sem a lente salva
// (resolução/ângulo/sensor eram do modelo antigo). Devolve o mesmo objeto quando não há o que mudar.
export function rebalanceLayout(layout, fromId, toId, fromQuantity) {
  const markers = layout?.markers || []
  const own = markers.filter((m) => m.itemId === fromId)
  if (own.length <= fromQuantity) return layout
  const moved = own.at(-1)
  // eslint-disable-next-line no-unused-vars
  const { resolution, angle, sensor, ...rest } = moved
  return { ...layout, markers: markers.map((m) => (m === moved ? { ...rest, itemId: toId } : m)) }
}

// Item removido do orçamento: tira os marcadores dele (e as linhas ligadas a eles) do mapa/planta.
// Sem isso, um item novo que reaproveite o id herda os marcadores e já nasce com a cota cheia.
export function dropItemFromLayout(layout, itemId) {
  const markers = layout?.markers || []
  const gone = new Set(markers.filter((m) => m.itemId === itemId).map((m) => m.id))
  if (!gone.size) return layout
  return {
    ...layout,
    markers: markers.filter((m) => !gone.has(m.id)),
    lines: (layout.lines || []).filter((l) => !gone.has(l.fromId) && !gone.has(l.toId)),
  }
}

// Título do item no orçamento a partir do produto cadastrado (o mesmo de BudgetCanvas).
export const productTitle = (product) => `${product.category} ${product.brand} ${product.model}`.trim()

// Busca dos menus "adicionar item" do canvas: texto que aparece no nome do grupo traz o grupo inteiro;
// senão, só as categorias com o texto no nome. Ignora acento e maiúscula; vazio = tudo.
export function searchCatalog(catalog, query) {
  const q = normalizeSearch(query).trim()
  if (!q) return catalog
  return catalog
    .map((g) => (normalizeSearch(g.group).includes(q) ? g : { ...g, items: g.items.filter((i) => normalizeSearch(i.label).includes(q)) }))
    .filter((g) => g.items.length)
}
