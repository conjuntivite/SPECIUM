// Auto-ajuste ao abrir um container no canvas do orçamento (chamado pelo BudgetCanvas via rAF,
// depois que o DOM já pintou no tamanho novo).

// Espaço mínimo entre dois cards que ficaram um embaixo do outro depois do ajuste.
const SIBLING_GAP = 24

// Quantos níveis de parentId até a raiz — usado pra desempatar containers aninhados que se
// sobrepõem (um Rack com um DVR container dentro): o mais profundo (mais interno) é sempre o alvo
// certo quando o ponto/node também está dentro do(s) mais externo(s).
export function nodeDepth(nodeId, nodesById) {
  let depth = 0
  let current = nodesById.get(nodeId)
  while (current?.parentId) {
    depth++
    current = nodesById.get(current.parentId)
  }
  return depth
}

// O container `openedId` acabou de abrir e pode cobrir quem está do lado ou embaixo, no mesmo nível
// (mesmo pai, ou solto no canvas). Lê o tamanho JÁ RENDERIZADO de cada node (`measured`) e calcula em
// memória: 1) empurra pra baixo quem ficou coberto, 2) cresce cada container ancestral até caber os
// filhos — do nível mais aninhado pro mais raso, porque o tamanho certo do pai só se sabe depois que
// os filhos assentaram. Só mexe no que o container aberto atinge (direto ou em cadeia, via vizinho
// empurrado ou pai que cresceu): cards encostados de propósito noutro canto ficam onde o usuário deixou.
export function resolveContainerOverlaps(allNodes, openedId, { originX, footerHeight }) {
  const nodesById = new Map(allNodes.map((n) => [n.id, n]))
  const groups = new Map() // parentId (ou null pro nível solto) -> nodes desse nível
  allNodes.forEach((n) => {
    const key = n.parentId || null
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(n)
  })

  const positionUpdates = {} // flowKey -> {x, y}
  const sizeUpdates = {} // item.id (numérico) -> {width, height}
  const movers = new Set([openedId]) // nodes que mudaram de tamanho/lugar neste ajuste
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
        if (!movers.has(above.id) && !movers.has(node.id)) continue
        const ax = effectiveX(above)
        const { width: aw, height: ah } = effectiveSize(above)
        const nx = effectiveX(node)
        const { width: nw } = effectiveSize(node)
        const overlapsX = nx < ax + aw && ax < nx + nw
        const requiredY = effectiveY(above) + ah + SIBLING_GAP
        if (overlapsX && effectiveY(node) < requiredY) {
          positionUpdates[node.id] = { x: nx, y: requiredY }
          movers.add(node.id)
        }
      }
    }

    if (parentId) {
      const parent = nodesById.get(parentId)
      if (!parent) return
      const maxRight = Math.max(...siblings.map((s) => effectiveX(s) + effectiveSize(s).width))
      const maxBottom = Math.max(...siblings.map((s) => effectiveY(s) + effectiveSize(s).height))
      const requiredWidth = maxRight + originX
      const requiredHeight = maxBottom + footerHeight
      const current = effectiveSize(parent)
      if (requiredWidth > current.width || requiredHeight > current.height) {
        sizeUpdates[parent.data.item.id] = { width: Math.max(requiredWidth, current.width), height: Math.max(requiredHeight, current.height) }
        movers.add(parent.id)
      }
    }
  })

  return { positionUpdates, sizeUpdates }
}
