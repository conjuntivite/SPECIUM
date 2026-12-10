import { useEffect, useRef, useState } from 'react'
import { GAP_MM, U_MM, ductMm, panelMount, rackHeightU } from '@/lib/enclosureFit'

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
  return { group, center: new THREE.Vector3(0, H / 2, -D / 2), size: Math.max(EW, H, D) }
}

// Quadro: chapa no fundo (z = −profundidade), frente em z = 0, piso em y = 0. Eletrocalhas de 50 mm
// nas laterais e uma acima/abaixo de cada faixa; baterias no piso; réguas nas paredes laterais.
function buildPanel(THREE, enclosure, layout, units, colors) {
  const group = new THREE.Group()
  const byKey = new Map(units.map((u) => [u.key, u]))
  const pick = (keys) => keys.map((k) => byKey.get(k)).filter((u) => u?.dims)
  const W = m(enclosure.width)
  const H = m(enclosure.height)
  const D = m(enclosure.depth)
  const T = 0.01
  const duct = m(ductMm(layout))
  const back = -D + 0.004 // frente da chapa
  const add = (mesh, x, y, z) => { mesh.position.set(x, y, z); group.add(mesh); return mesh }
  add(slab(THREE, W + 2 * T, H + 2 * T, T, colors.panelBox, colors.edge), 0, H / 2, -D - T / 2)
  add(slab(THREE, T, H + 2 * T, D, colors.panelBox, colors.edge), -W / 2 - T / 2, H / 2, -D / 2)
  add(slab(THREE, T, H + 2 * T, D, colors.panelBox, colors.edge), W / 2 + T / 2, H / 2, -D / 2)
  add(slab(THREE, W, T, D, colors.panelBox, colors.edge), 0, H + T / 2, -D / 2)
  add(slab(THREE, W, T, D, colors.panelBox, colors.edge), 0, -T / 2, -D / 2)
  add(slab(THREE, W, H, 0.004, colors.plate), 0, H / 2, -D + 0.002)

  // Faixas de cima para baixo, cada uma entre duas eletrocalhas.
  let y = H
  const hDuct = () => { if (duct) add(slab(THREE, W - 2 * duct, duct, duct, colors.duct, colors.edge), 0, y - duct / 2, back + duct / 2); y -= duct }
  hDuct()
  layout.rows.forEach((keys) => {
    const parts = pick(keys)
    const rowH = m(Math.max(0, ...parts.map((u) => u.dims.height)))
    let x = -W / 2 + duct
    parts.forEach((u) => {
      add(equipment(THREE, u, colors, { color: colors.item, textColor: colors.text }), x + m(u.dims.width) / 2, y - m(u.dims.height) / 2, back + m(u.dims.depth) / 2)
      x += m(u.dims.width + GAP_MM)
    })
    y -= rowH
    hDuct()
  })
  const ductBottom = y
  if (duct) for (const x of [-W / 2 + duct / 2, W / 2 - duct / 2]) add(slab(THREE, duct, H - ductBottom, duct, colors.duct, colors.edge), x, (H + ductBottom) / 2, back + duct / 2)

  let fx = -W / 2
  pick(layout.floor).forEach((u) => {
    add(equipment(THREE, u, colors, { color: colors.floor, textColor: colors.textOnRail }), fx + m(u.dims.width) / 2, m(u.dims.height) / 2, back + m(u.dims.depth) / 2)
    fx += m(u.dims.width + GAP_MM)
  })
  // Réguas: em pé, encostadas nas paredes laterais, alternando lados.
  units.filter((u) => u.dims && panelMount(u) === 'side').forEach((u, i) => {
    const standing = { ...u, dims: { ...u.dims, width: u.dims.height, height: Math.min(u.dims.width, enclosure.height * 0.8) } }
    add(equipment(THREE, standing, colors, { color: colors.item, textColor: colors.text }), (i % 2 ? 1 : -1) * (W / 2 - m(u.dims.height) / 2), H * 0.6, -D / 2)
  })
  return { group, center: new THREE.Vector3(0, H / 2, -D / 2), size: Math.max(W, H, D) }
}

const BUILDERS = { rack: buildRack, panel: buildPanel }

// Montagem em 3D: arrastar gira, roda aproxima. Recria só o conteúdo quando a arrumação muda.
export function EnclosureView3D({ kind, enclosure, layout, units }) {
  const ref = useRef(null)
  const stage = useRef(null)
  const latest = useRef({ kind, enclosure, layout, units })
  const [failed, setFailed] = useState(false)

  useEffect(() => { latest.current = { kind, enclosure, layout, units } })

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
        const built = BUILDERS[k](THREE, e, l, us, palette())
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
      stage.current = { rebuild }
      cleanup = () => {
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
    <canvas
      ref={ref}
      role="img"
      aria-label="Montagem em 3D dos equipamentos dentro da caixa. Arraste para girar, role para aproximar."
      className="aspect-[4/3] w-full cursor-grab touch-none rounded-xl border border-border active:cursor-grabbing"
    />
  )
}
