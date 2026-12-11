// Destaque ao clicar num card do canvas: as linhas dele, os cards na outra ponta delas e, para não
// apagar o card junto, os containers que contêm qualquer um desses. null = sem destaque.
export function flowFocus(nodes, edges, focusId) {
  const byId = new Map(nodes.map((n) => [n.id, n]))
  if (!focusId || !byId.has(focusId)) return null
  const edgeIds = new Set()
  const nodeIds = new Set([focusId])
  edges.forEach((e) => {
    if (e.source !== focusId && e.target !== focusId) return
    edgeIds.add(e.id)
    nodeIds.add(e.source)
    nodeIds.add(e.target)
  })
  const keepIds = new Set(nodeIds)
  nodeIds.forEach((id) => {
    for (let p = byId.get(id)?.parentId; p; p = byId.get(p)?.parentId) keepIds.add(p)
  })
  return { edgeIds, nodeIds, keepIds }
}
