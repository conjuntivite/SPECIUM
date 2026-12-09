import { useEffect, useRef, useState } from 'react'
import { TARGETS, verticalAngle } from '@/lib/coverage'

const WIDTH = 480
const HEIGHT = 270 // 16:9, igual ao verticalAngle
let threeModule
const loadThree = () => (threeModule ??= import('three'))

// Cores do tema ativo (Trade UI) resolvidas na hora de desenhar.
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim()

// Cena fixa vista pela câmera: chão com grade de 1 m, pessoa 0,5 m à esquerda e carro 1,5 m à direita,
// ambos na distância-alvo (a frente do carro, onde fica a placa, encosta nela). Câmera mira o rosto.
function buildScene(THREE, { angle, height, targetDistance: d }) {
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(token('--bg-page'))
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2.2))
  const sun = new THREE.DirectionalLight(0xffffff, 1.5)
  sun.position.set(5, 10, 5)
  scene.add(sun)

  const material = (name) => new THREE.MeshLambertMaterial({ color: new THREE.Color(token(name)) })
  const add = (geometry, mat, x, y, z) => {
    const mesh = new THREE.Mesh(geometry, mat)
    mesh.position.set(x, y, z)
    scene.add(mesh)
    return mesh
  }

  const ground = add(new THREE.PlaneGeometry(400, 400), material('--bg-elevated'), 0, 0, -200)
  ground.rotation.x = -Math.PI / 2
  const grid = new THREE.GridHelper(400, 400, new THREE.Color(token('--border-strong')), new THREE.Color(token('--border-subtle')))
  grid.position.set(0, 0.001, -200)
  scene.add(grid)

  const person = material('--info')
  add(new THREE.CapsuleGeometry(0.2, 1.0, 4, 12), person, -0.5, 0.7, -d)
  add(new THREE.SphereGeometry(0.12, 16, 12), person, -0.5, TARGETS.face.elevation + 0.02, -d)

  const car = material('--fg-secondary')
  add(new THREE.BoxGeometry(1.8, 0.8, 4.2), car, 1.5, 0.55, -d - 2.1)
  add(new THREE.BoxGeometry(1.6, 0.6, 2.2), car, 1.5, 1.25, -d - 2.3)
  add(new THREE.PlaneGeometry(TARGETS.plate.width, 0.13), new THREE.MeshBasicMaterial({ color: 0xffffff }), 1.5, TARGETS.plate.elevation, -d + 0.01)

  const camera = new THREE.PerspectiveCamera(verticalAngle(angle), WIDTH / HEIGHT, 0.1, 500)
  camera.position.set(0, height, 0)
  camera.lookAt(0, TARGETS.face.elevation, -d)
  return { scene, camera }
}

export function CameraView3D({ angle, height, targetDistance }) {
  const ref = useRef(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let renderer
    let scene
    let cancelled = false
    loadThree().then((THREE) => {
      if (cancelled || !ref.current) return
      renderer = new THREE.WebGLRenderer({ canvas: ref.current, antialias: true })
      renderer.setPixelRatio(window.devicePixelRatio)
      renderer.setSize(WIDTH, HEIGHT, false)
      const built = buildScene(THREE, { angle, height, targetDistance })
      scene = built.scene
      renderer.render(scene, built.camera)
    }).catch(() => setFailed(true))
    return () => {
      cancelled = true
      scene?.traverse((o) => { o.geometry?.dispose(); o.material?.dispose() })
      renderer?.dispose()
    }
  }, [angle, height, targetDistance])

  if (failed) return <p className="text-sm text-muted-foreground">Vista 3D indisponível neste navegador.</p>
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={`Vista simulada da câmera: pessoa e carro a ${Math.round(targetDistance)} m`}
      className="aspect-video w-full rounded-lg border border-border"
    />
  )
}
