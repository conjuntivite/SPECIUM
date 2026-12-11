import { useEffect, useRef, useState } from 'react'
import { DUCT_MM, GAP_MM, U_MM, ductSlots, moveRackUnit, toggleDuct, movePanelUnit, orientUnits, panelMount, rackHeightU } from '@/lib/enclosureFit'

const DRAG_TYPE = 'text/x-enclosure-unit' // o mesmo das listas ao lado

// three + OrbitControls carregados uma vez, só ao abrir a janela (sem os .glb do simulador de câmera).
let three
const loadThree = () =>
  (three ??= Promise.all([import('three'), import('three/addons/controls/OrbitControls.js')])
    .then(([THREE, { OrbitControls }]) => ({ THREE, OrbitControls })))

const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()
const m = (mm) => mm / 1000

// Cores do tema ativo (Trade UI). Caixa e chapa usam primitivas: são a cor real do objeto
// (rack preto, chapa laranja), não um estado da interface.
const palette = () => ({
  page: token('--bg-page'), box: token('--ink-900'), panelBox: token('--gray-200'), rail: token('--gray-600'), tray: token('--gray-500'),
  item: token('--gray-200'), rail19: token('--info-fill'), text: token('--ink-900'), textOnRail: token('--white'),
  edge: token('--border-strong'), plate: token('--red-500'), duct: token('--gray-200'), floor: token('--gray-600'), estimated: token('--warning-fill'),
})

// Etiqueta com o nome na face da frente do equipamento.
function labelTexture(THREE, text, bg, fg, aspect) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = Math.max(32, Math.round(512 / Math.max(aspect, 0.5)))
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = fg
  ctx.font = `600 ${Math.min(56, canvas.height * 0.45)}px sans-serif`
  ctx.textBaseline = 'middle'
  ctx.fillText(text.length > 28 ? `${text.slice(0, 27)}…` : text, 16, canvas.height / 2, canvas.width - 32)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

// Caixa do equipamento com o nome na frente (+z). Estimado = borda âmbar, pra lembrar que a medida não é da ficha.
function equipment(THREE, unit, colors, { color, textColor }) {
  const { width, height, depth } = unit.dims
  const side = new THREE.MeshLambertMaterial({ color: new THREE.Color(color) })
  const front = new THREE.MeshBasicMaterial({ map: labelTexture(THREE, unit.title, color, textColor, width / height) })
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(m(width), m(height), m(depth)), [side, side, side, side, front, side])
  mesh.userData.key = unit.key // para arrastar a peça dentro do 3D
  if (unit.estimated) {
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: new THREE.Color(colors.estimated) })))
  }
  return mesh
}

function slab(THREE, w, h, d, color, edge) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: new THREE.Color(color) }))
  // Contorno: no tema escuro a caixa preta some contra o fundo sem ele.
  if (edge) mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry), new THREE.LineBasicMaterial({ color: new THREE.Color(edge) })))
  return mesh
}

// Rack: frente em z = 0, fundo em z = −profundidade; U1 em cima. Porta aberta para a esquerda.
function buildRack(THREE, enclosure, layout, units, colors) {
  const group = new THREE.Group()
  const byKey = new Map(units.map((u) => [u.key, u]))
  const IW = m(enclosure.width ?? 450) // vão entre os trilhos
  const EW = IW + 0.1
  const H = m(enclosure.units * U_MM)
  const D = m(enclosure.depth)
  const T = 0.01 // chapa da caixa
  const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); group.add(mesh); return mesh }
  add(slab(THREE, EW, H + 0.06, T, colors.box, colors.edge), 0, H / 2, -D) // fundo
  add(slab(THREE, T, H + 0.06, D, colors.box, colors.edge), -EW / 2, H / 2, -D / 2)
  add(slab(THREE, T, H + 0.06, D, colors.box, colors.edge), EW / 2, H / 2, -D / 2)
  add(slab(THREE, EW, T, D, colors.box, colors.edge), 0, H + 0.03, -D / 2)
  add(slab(THREE, EW, T, D, colors.box, colors.edge), 0, -0.03, -D / 2)
  const door = add(slab(THREE, EW, H + 0.06, T, colors.box), 0, H / 2, 0)
  door.material.transparent = true
  door.material.opacity = 0.25
  door.geometry.translate(EW / 2, 0, 0)
  door.position.x = -EW / 2
  door.rotation.y = -Math.PI * 0.6
  for (const x of [-IW / 2 - 0.008, IW / 2 + 0.008]) add(slab(THREE, 0.016, H, 0.016, colors.rail), x, H / 2, -0.02)

  // U de cima para baixo: o slot começa em `unit` e ocupa rackHeightU das suas peças.
  layout.slots.forEach((slot) => {
    const parts = slot.keys.map((k) => byKey.get(k)).filter((u) => u?.dims)
    if (!parts.length) return
    const top = H - m((slot.unit - 1) * U_MM)
    if (parts.length === 1 && parts[0].dims.mount === 'rail19') {
      const u = { ...parts[0], dims: { ...parts[0].dims, width: Math.min(parts[0].dims.width, enclosure.width ?? 450) } } // orelhas de 19" ficam nos trilhos
      add(equipment(THREE, u, colors, { color: colors.rail19, textColor: colors.textOnRail }), 0, top - m(u.dims.height) / 2, -0.02 - m(u.dims.depth) / 2)
      return
    }
    const bottom = top - m(rackHeightU(parts) * U_MM)
    add(slab(THREE, IW, 0.008, D - 0.04, colors.tray), 0, bottom + 0.004, -0.02 - (D - 0.04) / 2)
    let x = -IW / 2 + 0.01
    parts.forEach((u) => {
      add(equipment(THREE, u, colors, { color: colors.item, textColor: colors.text }), x + m(u.dims.width) / 2, bottom + 0.008 + m(u.dims.height) / 2, -0.03 - m(u.dims.depth) / 2)
      x += m(u.dims.width) + 0.01
    })
  })
  // Soltar uma peça da lista no 3D: a altura do ponto vira o U onde ela começa.
  const place = (key, p) => {
    if (p.y < 0 || p.y > H || Math.abs(p.x) > EW / 2) return null
    return moveRackUnit(layout, key, Math.min(enclosure.units, Math.floor((H - p.y) / m(U_MM)) + 1))
  }
  return { group, center: new THREE.Vector3(0, H / 2, -D / 2), size: Math.max(EW, H, D), dropZ: -D / 2, place }
}

// Quadro: chapa no fundo (z = −profundidade), frente em z = 0, piso em y = 0. Eletrocalhas de 50 mm
// nas posições que o consultor ligou (laterais, acima/abaixo das faixas); baterias no piso; réguas
// nas paredes laterais. Editável: posição sem calha vira um fantasma fino que se clica para pôr.
function buildPanel(THREE, enclosure, layout, rawUnits, colors, editable) {
  const group = new THREE.Group()
  const units = orientUnits(rawUnits, layout) // peças deitadas: altura ⇄ profundidade
  const byKey = new Map(units.map((u) => [u.key, u]))
  const pick = (keys) => keys.map((k) => byKey.get(k)).filter((u) => u?.dims)
  const W = m(enclosure.width)
  const H = m(enclosure.height)
  const D = m(enclosure.depth)
  const T = 0.01
  const duct = m(DUCT_MM)
  const ducts = ductSlots(layout)
  const left = ducts.has('left') ? duct : 0
  const right = ducts.has('right') ? duct : 0
  const back = -D + 0.004 // frente da chapa
  const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); group.add(mesh); return mesh }
  add(slab(THREE, W + 2 * T, H + 2 * T, T, colors.panelBox, colors.edge), 0, H / 2, -D - T / 2)
  add(slab(THREE, T, H + 2 * T, D, colors.panelBox, colors.edge), -W / 2 - T / 2, H / 2, -D / 2)
  add(slab(THREE, T, H + 2 * T, D, colors.panelBox, colors.edge), W / 2 + T / 2, H / 2, -D / 2)
  add(slab(THREE, W, T, D, colors.panelBox, colors.edge), 0, H + T / 2, -D / 2)
  add(slab(THREE, W, T, D, colors.panelBox, colors.edge), 0, -T / 2, -D / 2)
  add(slab(THREE, W, H, 0.004, colors.plate), 0, H / 2, -D + 0.002)

  // Eletrocalha ligada (ocupa espaço) ou fantasma clicável; userData.duct = a posição.
  const GHOST = 0.016
  const ductAt = (slot, w, h, x, yc) => {
    const on = ducts.has(slot)
    if (!on && !editable) return
    const mesh = add(on ? slab(THREE, w, h, duct, colors.duct, colors.edge) : slab(THREE, w, h, duct, colors.duct), x, yc, back + duct / 2)
    if (!on) Object.assign(mesh.material, { transparent: true, opacity: 0.35 })
    mesh.userData.duct = slot
  }
  // Faixas de cima para baixo; calha 'h<i>' acima da faixa i. `zones` guarda a faixa de altura
  // de cada uma (com a calha de baixo) e o centro de cada peça, para soltar peças no 3D.
  let y = H
  const zones = []
  const hDuct = (i) => {
    const on = ducts.has(`h${i}`)
    ductAt(`h${i}`, W - left - right, on ? duct : GHOST, (left - right) / 2, on ? y - duct / 2 : y - GHOST / 2)
    if (on) y -= duct
  }
  hDuct(0)
  layout.rows.forEach((keys, row) => {
    const top = zones.length ? y : H
    const parts = pick(keys)
    const rowH = m(Math.max(0, ...parts.map((u) => u.dims.height)))
    const centers = []
    let x = -W / 2 + left
    parts.forEach((u) => {
      add(equipment(THREE, u, colors, { color: colors.item, textColor: colors.text }), x + m(u.dims.width) / 2, y - m(u.dims.height) / 2, back + m(u.dims.depth) / 2)
      centers.push({ key: u.key, x: x + m(u.dims.width) / 2 })
      x += m(u.dims.width + GAP_MM)
    })
    y -= rowH
    hDuct(row + 1)
    zones.push({ top, bottom: y, row, centers })
  })
  const sideH = Math.max(H - y, 0.1) // sem faixas, o fantasma lateral ainda aparece
  ductAt('left', left || GHOST, sideH, -W / 2 + (left || GHOST) / 2, H - sideH / 2)
  ductAt('right', right || GHOST, sideH, W / 2 - (right || GHOST) / 2, H - sideH / 2)

  let fx = -W / 2
  pick(layout.floor).forEach((u) => {
    add(equipment(THREE, u, colors, { color: colors.floor, textColor: colors.textOnRail }), fx + m(u.dims.width) / 2, m(u.dims.height) / 2, back + m(u.dims.depth) / 2)
    fx += m(u.dims.width + GAP_MM)
  })
  // Réguas: em pé, encostadas nas paredes laterais, alternando lados.
  units.filter((u) => u.dims && panelMount(u) === 'side').forEach((u, i) => {
    const standing = { ...u, dims: { ...u.dims, width: u.dims.height, height: Math.min(u.dims.width, enclosure.height * 0.8) } }
    add(equipment(THREE, standing, colors, { color: colors.item, textColor: colors.text }), (i % 2 ? 1 : -1) * (W / 2 - m(u.dims.height) / 2), H * 0.6, -D / 2)
      .userData.key = null // régua da lateral não entra nas faixas: não arrasta
  })
  // Soltar no 3D: sobre uma faixa entra nela, na posição pelo x; abaixo das faixas abre faixa nova;
  // na altura das peças do piso (ou nos 10 cm de baixo) vai para o piso.
  const floorTop = Math.max(0.1, ...pick(layout.floor).map((u) => m(u.dims.height)))
  const place = (key, p) => {
    if (p.y < 0 || p.y > H || Math.abs(p.x) > W / 2) return null
    const zone = zones.find((z) => p.y <= z.top && p.y > z.bottom)
    if (zone) return movePanelUnit(layout, key, { row: zone.row, index: zone.centers.filter((c) => c.key !== key && c.x < p.x).length })
    return movePanelUnit(layout, key, p.y <= floorTop ? { floor: true } : { newRow: true })
  }
  return { group, center: new THREE.Vector3(0, H / 2, -D / 2), size: Math.max(W, H, D), dropZ: back, place }
}

const BUILDERS = { rack: buildRack, panel: buildPanel }

// Montagem em 3D: arrastar gira, roda aproxima. Recria só o conteúdo quando a arrumação muda.
// Com onChangeLayout, aceita peças arrastadas da lista ao lado e as põe onde forem soltas.
export function EnclosureView3D({ kind, enclosure, layout, units, onChangeLayout }) {
  const ref = useRef(null)
  const stage = useRef(null)
  const latest = useRef({ kind, enclosure, layout, units, onChangeLayout })
  const [failed, setFailed] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const accepts = (e) => onChangeLayout && e.dataTransfer.types.includes(DRAG_TYPE)
  const dropProps = {
    onDragOver: (e) => { if (accepts(e)) { e.preventDefault(); setDragOver(true) } },
    onDragLeave: () => setDragOver(false),
    onDrop: (e) => {
      setDragOver(false)
      if (!accepts(e)) return
      e.preventDefault()
      const next = stage.current?.placeAt(e.dataTransfer.getData(DRAG_TYPE), e.clientX, e.clientY)
      if (next) onChangeLayout(next)
    },
  }

  useEffect(() => { latest.current = { kind, enclosure, layout, units, onChangeLayout } })

  useEffect(() => {
    let disposed = false
    let cleanup = () => {}
    loadThree().then(({ THREE, OrbitControls }) => {
      const canvas = ref.current
      if (disposed || !canvas) return
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
      renderer.setPixelRatio(window.devicePixelRatio)
      const scene = new THREE.Scene()
      scene.background = new THREE.Color(token('--bg-page'))
      scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.4))
      const sun = new THREE.DirectionalLight(0xffffff, 1.2)
      sun.position.set(1, 2, 2)
      scene.add(sun)
      const view = new THREE.PerspectiveCamera(40, 4 / 3, 0.01, 50)
      const controls = new OrbitControls(view, canvas)
      let content = null
      let framedFor = null
      let drop = null
      const rayAt = (clientX, clientY) => {
        const rect = canvas.getBoundingClientRect()
        const ray = new THREE.Raycaster()
        ray.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), view)
        return ray
      }
      // Ponto da tela → ponto no plano da chapa/rack (z = dropZ).
      const planeAt = (clientX, clientY) => rayAt(clientX, clientY).ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), -drop.dropZ), new THREE.Vector3())
      // → nova arrumação com a peça solta ali (ou null fora da caixa).
      const placeAt = (key, clientX, clientY) => {
        const p = planeAt(clientX, clientY)
        return p ? drop.place(key, p) : null
      }
      // Sob o cursor: { mesh } de um equipamento, { duct } de uma calha, { box: true } para a caixa, ou null (fundo).
      const hitAt = (clientX, clientY) => {
        if (!content) return null
        // Só malhas: o limiar padrão de linha (1 m) acertaria as bordas mesmo no fundo.
        const hit = rayAt(clientX, clientY).intersectObjects(content.children, true).find((h) => h.object.isMesh)
        if (!hit) return null
        if (hit.object.userData.duct) return { duct: hit.object.userData.duct }
        let o = hit.object
        while (o && o.userData.key === undefined) o = o.parent // a borda âmbar é filha do equipamento
        return o?.userData.key ? { mesh: o } : { box: true }
      }

      // Apertar no fundo gira (OrbitControls); na caixa não gira; num equipamento, arrasta ele.
      // Captura: roda antes do OrbitControls, que respeita `enabled` no pointerdown.
      let dragging = null
      const onPointerDown = (e) => {
        const hit = hitAt(e.clientX, e.clientY)
        controls.enabled = !hit
        const { layout: l, onChangeLayout: change } = latest.current
        if (!change || e.button !== 0) return
        if (hit?.duct) return change(toggleDuct(l, hit.duct)) // clique na calha tira; no fantasma, põe
        if (!hit?.mesh) return
        dragging = { mesh: hit.mesh, z: hit.mesh.position.z }
        canvas.setPointerCapture(e.pointerId)
      }
      const onPointerMove = (e) => {
        if (!dragging) {
          const hit = e.buttons ? null : hitAt(e.clientX, e.clientY)
          const editable = !!latest.current.onChangeLayout
          canvas.style.cursor = editable && hit?.mesh ? 'move' : editable && hit?.duct ? 'pointer' : hit ? 'default' : ''
          return
        }
        const p = planeAt(e.clientX, e.clientY)
        if (p) { dragging.mesh.position.set(p.x, p.y, dragging.z); render() }
      }
      const onPointerUp = (e) => {
        controls.enabled = true
        if (!dragging) return
        const { mesh } = dragging
        dragging = null
        const next = placeAt(mesh.userData.key, e.clientX, e.clientY)
        if (next) latest.current.onChangeLayout(next)
        else rebuild() // soltou fora da caixa: volta para onde estava
      }
      canvas.addEventListener('pointerdown', onPointerDown, { capture: true })
      canvas.addEventListener('pointermove', onPointerMove)
      canvas.addEventListener('pointerup', onPointerUp)
      canvas.addEventListener('pointercancel', onPointerUp)

      const render = () => {
        const { clientWidth: w, clientHeight: h } = canvas
        if (!w || !h) return
        renderer.setSize(w, h, false)
        view.aspect = w / h
        view.updateProjectionMatrix()
        renderer.render(scene, view)
      }
      const rebuild = () => {
        const { kind: k, enclosure: e, layout: l, units: us } = latest.current
        if (content) {
          scene.remove(content)
          content.traverse((o) => { o.geometry?.dispose(); [o.material].flat().forEach((mat) => { mat?.map?.dispose(); mat?.dispose() }) })
        }
        const built = BUILDERS[k](THREE, e, l, us, palette(), !!latest.current.onChangeLayout)
        drop = built
        content = built.group
        scene.add(content)
        const frameKey = JSON.stringify(e)
        if (framedFor !== frameKey) { // reenquadra só quando a caixa muda, não a cada item movido
          framedFor = frameKey
          controls.target.copy(built.center)
          view.position.copy(built.center).add(new THREE.Vector3(built.size * 0.9, built.size * 0.5, built.size * 1.8))
          controls.update()
        }
        render()
      }
      controls.addEventListener('change', render)
      const resize = new ResizeObserver(render)
      resize.observe(canvas)
      rebuild()
      stage.current = { rebuild, placeAt }
      cleanup = () => {
        canvas.removeEventListener('pointerdown', onPointerDown, { capture: true })
        canvas.removeEventListener('pointermove', onPointerMove)
        canvas.removeEventListener('pointerup', onPointerUp)
        canvas.removeEventListener('pointercancel', onPointerUp)
        resize.disconnect()
        controls.dispose()
        scene.traverse((o) => { o.geometry?.dispose(); [o.material].flat().forEach((mat) => { mat?.map?.dispose(); mat?.dispose() }) })
        renderer.dispose()
      }
    }).catch(() => setFailed(true))
    return () => {
      disposed = true
      stage.current = null
      cleanup()
    }
  }, [])

  useEffect(() => { stage.current?.rebuild() }, [kind, enclosure, layout, units])

  if (failed) return <p className="text-sm text-muted-foreground">Vista 3D indisponível neste navegador.</p>
  return (
    <div className="flex flex-col gap-1.5">
      <canvas
        ref={ref}
        role="img"
        aria-label="Montagem em 3D dos equipamentos dentro da caixa. Arraste o fundo para girar, um equipamento para mudá-lo de lugar; role para aproximar."
        {...dropProps}
        className={`aspect-[4/3] w-full cursor-grab touch-none rounded-xl border active:cursor-grabbing ${dragOver ? 'border-[var(--fg-primary)] ring-2 ring-[var(--fg-primary)]' : 'border-border'}`}
      />
      {onChangeLayout ? (
        <p className="text-xs text-muted-foreground">
          Arraste um equipamento (da lista ou do próprio 3D) e solte onde ele deve ficar{kind === 'panel' ? ' (abaixo das faixas abre uma faixa nova; embaixo, vai para o piso)' : ''}. Para girar, arraste o fundo, fora do {kind === 'panel' ? 'quadro' : 'rack'}.
        </p>
      ) : null}
    </div>
  )
}
