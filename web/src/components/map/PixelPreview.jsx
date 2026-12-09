import { useEffect, useRef } from 'react'

// Recorte do rosto em face.jpg (960×1200): a largura do recorte ≈ largura do rosto (TARGETS.face.width).
const FACE_CROP = { x: 370, y: 80, w: 300, h: 420 }
const PLATE_SIZE = { w: 400, h: 130 } // placa Mercosul 40×13 cm
const SHOWN_WIDTH = 128

let faceImage
const loadFace = () => {
  faceImage ??= new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = '/simulation/face.jpg'
  })
  return faceImage
}

// Cores fixas: é a placa física, não UI — não muda com o tema.
function drawPlate() {
  const c = document.createElement('canvas')
  c.width = PLATE_SIZE.w
  c.height = PLATE_SIZE.h
  const g = c.getContext('2d')
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, c.width, c.height)
  g.fillStyle = '#1e3a8a'
  g.fillRect(0, 0, c.width, 28)
  g.fillStyle = '#ffffff'
  g.font = 'bold 18px sans-serif'
  g.textAlign = 'center'
  g.fillText('BRASIL', c.width / 2, 21)
  g.fillStyle = '#000000'
  g.font = 'bold 82px monospace'
  g.fillText('BRA2E19', c.width / 2, 112)
  g.strokeStyle = '#000000'
  g.lineWidth = 6
  g.strokeRect(3, 3, c.width - 6, c.height - 6)
  return { source: c, crop: { x: 0, y: 0, ...PLATE_SIZE } }
}

// Rosto ou placa como a câmera os amostra: reduz pra `px` pixels de largura e amplia sem suavizar.
export function PixelPreview({ kind, px, label }) {
  const ref = useRef(null)
  const crop = kind === 'face' ? FACE_CROP : PLATE_SIZE
  const shownHeight = Math.round((SHOWN_WIDTH * crop.h) / crop.w)

  useEffect(() => {
    let cancelled = false
    const sourceOf = kind === 'face'
      ? loadFace().then((img) => ({ source: img, crop: FACE_CROP }))
      : Promise.resolve(drawPlate())
    sourceOf.then(({ source, crop: area }) => {
      const canvas = ref.current
      if (cancelled || !canvas) return
      const small = document.createElement('canvas')
      small.width = Math.max(1, px)
      small.height = Math.max(1, Math.round((px * area.h) / area.w))
      small.getContext('2d').drawImage(source, area.x ?? 0, area.y ?? 0, area.w, area.h, 0, 0, small.width, small.height)
      const g = canvas.getContext('2d')
      g.imageSmoothingEnabled = false
      g.clearRect(0, 0, canvas.width, canvas.height)
      g.drawImage(small, 0, 0, canvas.width, canvas.height)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [kind, px])

  return (
    <canvas
      ref={ref}
      width={SHOWN_WIDTH}
      height={shownHeight}
      role="img"
      aria-label={label}
      className="rounded-md border border-border"
      style={{ width: SHOWN_WIDTH, height: shownHeight, imageRendering: 'pixelated' }}
    />
  )
}
