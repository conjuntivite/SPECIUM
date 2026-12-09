import { useEffect, useRef, useState } from 'react'
import { TARGETS, groundBands, verticalAngle } from '@/lib/coverage'

const INSET = 0.38 // largura do quadro "Visão da câmera" em fração do palco
const MARGIN = 12 // px entre o quadro e a borda do palco
const toRad = (deg) => (deg * Math.PI) / 180

// three + addons + modelos (CC0, ver web/public/simulation/README.md) carregados uma vez, só ao abrir a janela.
let assets
const loadAssets = () =>
  (assets ??= Promise.all([
    import('three'),
    import('three/addons/loaders/GLTFLoader.js'),
    import('three/addons/controls/OrbitControls.js'),
    import('three/addons/utils/SkeletonUtils.js'),
  ]).then(async ([THREE, { GLTFLoader }, { OrbitControls }, { clone }]) => {
    const loader = new GLTFLoader()
    const [car, person] = await Promise.all(['/simulation/car.glb', '/simulation/person.glb'].map((url) => loader.loadAsync(url)))
    for (const gltf of [car, person]) gltf.scene.traverse((o) => { o.userData.shared = true }) // clone() copia userData
    return { THREE, OrbitControls, clone, car: car.scene, person: person.scene }
  }))

// Cores do tema ativo (Trade UI) resolvidas na hora de montar a cena.
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

// Cópia do modelo com o tamanho real: `size` metros no eixo `axis` ('y' = altura, 'z' = comprimento),
// apoiada no chão e centrada em x/z. Modelo de carro deitado no eixo x é girado pra ficar no z.
// Mede o original: a caixa da cópia (SkeletonUtils.clone, que o esqueleto da pessoa exige — o clone()
// comum vira um risco esticado) sai errada até o esqueleto copiado ser atualizado.
function placed({ THREE, clone }, source, axis, size) {
  const box = new THREE.Box3().setFromObject(source)
  const dims = box.getSize(new THREE.Vector3())
  const center = box.getCenter(new THREE.Vector3())
  const model = clone(source)
  model.position.set(-center.x, -box.min.y, -center.z)
  const inner = new THREE.Group()
  inner.add(model)
  if (axis === 'z' && dims.x > dims.z) inner.rotation.y = Math.PI / 2
  inner.scale.setScalar(size / (axis === 'y' ? dims.y : Math.max(dims.x, dims.z)))
  const wrapper = new THREE.Group() // posição/rumo na cena ficam aqui, sem mexer no acerto de cima
  wrapper.add(inner)
  return wrapper
}

// Cone de visão até o chão: da câmera ao mesmo setor pintado com as faixas (da borda de baixo da imagem
// até onde a densidade ainda é útil, ou até a borda de cima tocar o chão) — as linhas fecham o chão colorido.
function viewCone(THREE, { height, heading, half, near, far }, color) { // heading e half em graus
  const apex = new THREE.Vector3(0, height, 0)
  const ground = (bearing, r) => ahead(THREE, bearing).multiplyScalar(r)
  const STEPS = 16
  const arc = (r, from, to) => Array.from({ length: STEPS + 1 }, (_, i) => ground(from + ((to - from) * i) / STEPS, r))
  const left = heading - half
  const right = heading + half
  const outline = [...arc(near, left, right), ...arc(far, right, left)] // contorno fechado do setor no chão
  const faces = outline.flatMap((point, i) => [apex, point, outline[(i + 1) % outline.length]])
  const group = new THREE.Group()
  group.add(new THREE.Mesh(
    new THREE.BufferGeometry().setFromPoints(faces),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
  ))
  const corners = [ground(left, near), ground(right, near), ground(right, far), ground(left, far)]
  const lines = [...corners.flatMap((c) => [apex, c]), ...outline.flatMap((point, i) => [point, outline[(i + 1) % outline.length]])]
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(lines), new THREE.LineBasicMaterial({ color })))
  return group
}

// Rumo (0 = norte, horário) → vetor unitário no chão; norte = -z, leste = +x.
const ahead = (THREE, bearing) => new THREE.Vector3(Math.sin(toRad(bearing)), 0, -Math.cos(toRad(bearing)))
const rightOf = (THREE, bearing) => new THREE.Vector3(Math.cos(toRad(bearing)), 0, Math.sin(toRad(bearing)))

// Monta a parte fixa da cena (uma vez) e devolve `update`, que só reposiciona o que muda com os controles.
function createStage(loaded) {
  const { THREE, car, person } = loaded
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(token('--bg-page'))
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.2))
  const sun = new THREE.DirectionalLight(0xffffff, 1.5)
  sun.position.set(5, 10, 5)
  scene.add(sun)
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: new THREE.Color(token('--bg-elevated')) }))
  ground.rotation.x = -Math.PI / 2
  scene.add(ground)
  const grid = new THREE.GridHelper(400, 400, new THREE.Color(token('--border-strong')), new THREE.Color(token('--border-subtle')))
  grid.position.y = 0.001
  scene.add(grid)

  const man = placed(loaded, person, 'y', 1.75)
  const sedan = placed(loaded, car, 'z', 4.5)
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(TARGETS.plate.width, 0.13), new THREE.MeshBasicMaterial({ color: 0xffffff }))
  scene.add(man, sedan, plate)

  const dark = new THREE.MeshLambertMaterial({ color: new THREE.Color(token('--fg-secondary')) })
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1, 12), dark)
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.32), dark)
  scene.add(pole, body)
  const coneColor = new THREE.Color(token('--info'))
  const cone = new THREE.Group() // recriado a cada mudança; escondido no quadro da câmera
  const bands = new THREE.Group() // faixas IEC no chão, recriadas a cada mudança
  scene.add(cone, bands)
  const clear = (group) => group.children.splice(0).forEach((o) => o.traverse((c) => { c.geometry?.dispose(); c.material?.dispose() }))

  const pov = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 500)

  function update({ resolution, angle, height, targetDistance: d, tilt, heading, targetBearing }) {
    const forward = ahead(THREE, targetBearing)
    const right = rightOf(THREE, targetBearing)
    const target = forward.clone().multiplyScalar(d)
    const facing = -toRad(targetBearing) // os modelos olham pra +z (pra câmera) com rumo 0
    man.position.copy(target).addScaledVector(right, -0.5)
    sedan.position.copy(target).addScaledVector(right, 1.5).addScaledVector(forward, 2.25)
    plate.position.copy(target).addScaledVector(right, 1.5).addScaledVector(forward, -0.02).setY(TARGETS.plate.elevation)
    for (const o of [man, sedan, plate]) o.rotation.y = facing

    pov.fov = verticalAngle(angle)
    pov.position.set(0, height, 0)
    const look = ahead(THREE, heading).multiplyScalar(Math.cos(toRad(tilt))).setY(-Math.sin(toRad(tilt)))
    pov.lookAt(pov.position.clone().add(look))
    pov.updateProjectionMatrix()
    pole.scale.y = height
    pole.position.copy(ahead(THREE, heading).multiplyScalar(-0.25)).setY(height / 2)
    body.position.copy(pov.position)
    body.quaternion.copy(pov.quaternion)

    clear(bands)
    const half = toRad(Math.min(angle, 170)) / 2
    // Só as faixas úteis (≥ Discernir): Contorno e Visão geral vão até dezenas de metros e pintavam o chão quase todo de vermelho.
    const useful = groundBands({ resolution, angle, height, tilt }).filter((b) => b.ppm >= 80)
    clear(cone)
    if (useful.length) cone.add(viewCone(THREE, { height, heading, half: Math.min(angle, 170) / 2, near: useful[0].from, far: useful.at(-1).to }, coneColor))
    for (const band of useful) {
      // RingGeometry fica no plano XY; deitado (rotation.x = -90°) o ângulo θ aponta pro rumo 90° − θ.
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(band.from, band.to, 48, 1, Math.PI / 2 - toRad(heading) - half, 2 * half),
        new THREE.MeshBasicMaterial({ color: band.color, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }),
      )
      ring.rotation.x = -Math.PI / 2
      ring.position.y = 0.005
      bands.add(ring)
    }
  }

  return { scene, pov, rig: [pole, body, cone], update }
}

// Palco 3D: vista livre (arrastar gira, roda aproxima) com o quadro "Visão da câmera" no canto.
export function CameraView3D(props) {
  const { resolution, angle, height, targetDistance, tilt, heading, targetBearing } = props
  const ref = useRef(null)
  const stage = useRef(null) // { update, render } — cena criada uma vez; controles só reposicionam
  const latest = useRef(props)
  const [failed, setFailed] = useState(false)

  useEffect(() => { latest.current = props })

  useEffect(() => {
    let disposed = false
    let cleanup = () => {}
    loadAssets().then((loaded) => {
      const canvas = ref.current
      if (disposed || !canvas) return
      const { THREE, OrbitControls } = loaded
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
      renderer.setPixelRatio(window.devicePixelRatio)
      const built = createStage(loaded)
      const view = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 1000)
      const controls = new OrbitControls(view, canvas)
      controls.maxPolarAngle = Math.PI / 2 - 0.02 // não passa pra baixo do chão
      // Começa de lado, enquadrando poste e bonecos.
      const start = latest.current
      const forward = ahead(THREE, start.targetBearing)
      view.position.copy(forward.clone().multiplyScalar(start.targetDistance * 0.35))
        .addScaledVector(rightOf(THREE, start.targetBearing), -(start.targetDistance + 6)).setY(start.height + 5)
      controls.target.copy(forward.multiplyScalar(start.targetDistance * 0.55)).setY(1)

      const render = () => {
        const { clientWidth: w, clientHeight: h } = canvas
        if (!w || !h) return
        renderer.setSize(w, h, false)
        view.aspect = w / h
        view.updateProjectionMatrix()
        renderer.setScissorTest(false)
        renderer.setViewport(0, 0, w, h)
        built.rig.forEach((o) => { o.visible = true })
        renderer.render(built.scene, view)
        // Quadro da câmera no canto superior direito (16:9), sem o próprio poste/cone na frente da lente.
        const iw = Math.round(w * INSET)
        const ih = Math.round((iw * 9) / 16)
        renderer.setScissorTest(true)
        renderer.setScissor(w - iw - MARGIN, h - ih - MARGIN, iw, ih)
        renderer.setViewport(w - iw - MARGIN, h - ih - MARGIN, iw, ih)
        built.rig.forEach((o) => { o.visible = false })
        renderer.render(built.scene, built.pov)
      }
      controls.addEventListener('change', render)
      const resize = new ResizeObserver(render)
      resize.observe(canvas)
      built.update(latest.current)
      controls.update()
      render()
      stage.current = { update: built.update, render }
      cleanup = () => {
        resize.disconnect()
        controls.dispose()
        // Modelos são clones que dividem geometria/material com o cache: descarta só o que a cena criou.
        built.scene.traverse((o) => { if (!o.userData.shared) { o.geometry?.dispose(); o.material?.dispose?.() } })
        renderer.dispose()
      }
    }).catch(() => setFailed(true))
    return () => {
      disposed = true
      stage.current = null
      cleanup()
    }
  }, [])

  useEffect(() => {
    if (!stage.current) return
    stage.current.update({ resolution, angle, height, targetDistance, tilt, heading, targetBearing })
    stage.current.render()
  }, [resolution, angle, height, targetDistance, tilt, heading, targetBearing])

  if (failed) return <p className="text-sm text-muted-foreground">Vista 3D indisponível neste navegador.</p>
  return (
    <div className="relative">
      <canvas
        ref={ref}
        role="img"
        aria-label={`Cena 3D: câmera a ${height} m de altura com o cone de visão; pessoa e carro a ${targetDistance} m. No canto, o que a câmera grava. Arraste para girar, role para aproximar.`}
        className="aspect-video w-full cursor-grab touch-none rounded-xl border border-border active:cursor-grabbing"
      />
      {/* Rótulo do quadro da câmera: mesmo canto e largura que o render() desenha (INSET, MARGIN). */}
      <span
        className="pointer-events-none absolute rounded-md bg-card/90 px-2 py-0.5 text-xs font-medium"
        style={{ right: MARGIN, top: MARGIN, width: `${INSET * 100}%` }}
      >
        Visão da câmera
      </span>
    </div>
  )
}
