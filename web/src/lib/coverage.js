// Geometria da área de cobertura (câmera, central de alarme sem fio...) desenhada em cima do mapa ou
// da planta baixa. Tudo aqui é puro (sem Leaflet/React) — o "frame" traduz entre o espaço de
// coordenadas do canvas ({ lat, lng }) e metros ao redor do ponto do equipamento, então o mesmo
// cálculo serve pro mapa geográfico e pra planta em pixels.
// Direção (heading) em graus, 0 = pra cima/norte, sentido horário. Ângulo só vale pro cone.

// Formas: 'cone' (setor com direção), 'circle' (360°) e 'camera' (cone com faixas de cor por
// densidade de pixels — precisa da resolução, ver DENSITY_BANDS).
export const COVERAGE_DEFAULTS = { heading: 0, range: 15, angle: 90, resolution: 1920 }
export const COVERAGE_LIMITS = { range: [1, 500], angle: [10, 350] }

// Resolução = pixels na horizontal do sensor. Lista do seletor do popup (label = como o mercado chama).
export const RESOLUTIONS = [
  [1280, '1MP (720p)'], [1920, '2MP (1080p)'], [2304, '3MP'], [2560, '4MP'], [2592, '5MP'], [3072, '6MP'], [3840, '8MP (4K)'],
]
const WIDTH_BY_MP = { 1: 1280, 2: 1920, 3: 2304, 4: 2560, 5: 2592, 6: 3072, 8: 3840 }

// Resolução padrão do equipamento a partir do título do orçamento ("Câmera IP 4MP PoE" → 2560).
// Sem sinal no título cai no padrão (Full HD) — o consultor ajusta no popup.
export const resolutionFromTitle = (title) => resolutionInTitle(title) ?? COVERAGE_DEFAULTS.resolution

// Só o que o título diz (null sem sinal) — pra saber se o consultor precisa informar a resolução.
function resolutionInTitle(title) {
  const t = String(title || '').toLowerCase()
  const mp = t.match(/\b(\d{1,2})\s*(?:mp|mega(?:pixels?)?)\b/) // "4MP", "4 MP", "4 MEGA"
  if (mp && WIDTH_BY_MP[mp[1]]) return WIDTH_BY_MP[mp[1]]
  if (/\b4k\b/.test(t)) return 3840
  if (/full\s?hd|1080p?\b/.test(t)) return 1920
  if (/\bhd\b|720p?\b/.test(t)) return 1280
  return null
}

// Faixas de densidade de pixels (px/m) da IEC 62676-4:2025 (vídeo visível visto por operador; térmica e
// análise por software têm critérios próprios), da mais nítida (perto) pra mais fraca. A edição 2014
// (DORI: 250/125/62,5/25) foi substituída — os nomes em pt-BR são os do guia, conferir na norma licenciada.
export const DENSITY_BANDS = [
  { ppm: 1500, color: '#14532d', label: 'Examinar' },
  { ppm: 500, color: '#15803d', label: 'Validar' },
  { ppm: 250, color: '#22c55e', label: 'Caracterizar' },
  { ppm: 125, color: '#facc15', label: 'Perceber' },
  { ppm: 80, color: '#fb923c', label: 'Discernir' },
  { ppm: 40, color: '#ef4444', label: 'Contorno' },
  { ppm: 20, color: '#991b1b', label: 'Visão geral' },
]

const METERS_PER_DEGREE = 111320
const toRad = (deg) => (deg * Math.PI) / 180

// Largura útil do sensor (mm) por formato — a mesma tabela que o cálculo de lentes da Intelbras usa
// (o nome em polegadas é comercial, não dá pra derivar a largura dele). Padrão: 1/2.8", o mais comum.
export const SENSORS = [
  ['1/4"', 3.2], ['1/3"', 4.8], ['1/2.9"', 5.45], ['1/2.8"', 5.6], ['1/2.7"', 5.8], ['1/2.5"', 6.2], ['1/2"', 6.4], ['1/1.8"', 7.2],
]
export const DEFAULT_SENSOR = '1/2.8"'
export const FOCAL_LIMITS = [1, 50]
// Ângulo de visão horizontal (°) de uma lente de `focal` mm num sensor de `sensorWidth` mm, e o inverso.
export const lensAngle = (focal, sensorWidth) => (2 * Math.atan(sensorWidth / (2 * focal)) * 180) / Math.PI
export const focalForAngle = (angle, sensorWidth) => sensorWidth / (2 * Math.tan(toRad(Math.min(angle, 170)) / 2))

// Ângulo padrão da câmera pela lente do título ("LENTE FIXA 2,8MM" → 90°; varifocal "2,8-12mm" usa a
// ponta grande-angular). Título não traz o sensor: assume 1/2.8" (o mais comum). Sem lente → null.
export function angleFromTitle(title) {
  // Número colado em letra/dígito é código do modelo ("DS2CD1323GOEI28MM"), não lente.
  const lens = String(title || '').match(/(?<![\w.,])(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:-\s*\d{1,2}(?:[.,]\d{1,2})?\s*)?mm\b/i)
  const focal = lens && Number(lens[1].replace(',', '.'))
  if (!focal || focal < FOCAL_LIMITS[0] || focal > FOCAL_LIMITS[1]) return null
  return lensAngle(focal, Object.fromEntries(SENSORS)[DEFAULT_SENSOR])
}

// Lente de uma câmera cadastrada pelo nome; null no que o nome não traz (aí o consultor informa).
export const lensFromTitle = (title) => ({ resolution: resolutionInTitle(title), angle: angleFromTitle(title) })

// Lente de um item: a ficha do produto cadastrado (`camera`, vinda do datasheet) vence o nome.
// null no que nenhum dos dois traz — aí o consultor informa no popup.
// Ficha incompleta completa campo a campo: ângulo pela focal + sensor da ficha, depois pelo nome.
export function lensOf(title, camera) {
  const fromTitle = lensFromTitle(title)
  if (!camera) return { ...fromTitle, focal: null }
  const width = Object.fromEntries(SENSORS)[`${String(camera.sensor || '').replace(/["”]$/, '')}"`]
  const angleFromFocal = camera.focal && width ? lensAngle(camera.focal, width) : null
  return {
    resolution: camera.resolution ?? fromTitle.resolution,
    angle: camera.angle ?? angleFromFocal ?? fromTitle.angle,
    focal: camera.focal ?? null,
    ...(camera.focalMax ? { focalMax: camera.focalMax, angleMin: camera.angleMin ?? null } : {}),
    ...(camera.approximate ? { approximate: true } : {}),
  }
}

// Varifocal/PTZ: faixa da ficha (focal e ângulo nas duas pontas); null se a lente é fixa.
// Modelo tan(ângulo/2) = A/f + B ajustado às duas pontas (bate o datasheet nelas, a distorção fica no meio);
// sem o ângulo da ponta longa, B = 0 (lente ideal pela ponta aberta).
export function zoomOf(lens) {
  if (!lens?.focal || !lens.focalMax || lens.focalMax <= lens.focal || lens.angle == null) return null
  const half = (deg) => Math.tan(toRad(deg) / 2)
  const [f1, f2] = [lens.focal, lens.focalMax]
  const A = lens.angleMin != null ? ((half(lens.angle) - half(lens.angleMin)) * f1 * f2) / (f2 - f1) : half(lens.angle) * f1
  const B = half(lens.angle) - A / f1
  const angleAt = (f) => (2 * Math.atan(A / f + B) * 180) / Math.PI
  const focalAt = (angle) => A / (half(angle) - B)
  return { focal: [f1, f2], angle: [angleAt(f2), lens.angle], angleAt, focalAt }
}

// Lente conhecida manda no marcador: resolução sempre; ângulo fixo na lente fixa, ou dentro da faixa
// na varifocal (o consultor escolhe a focal; sem escolha, a ponta aberta).
export function withLens(marker, lens) {
  const out = { ...marker }
  if (lens?.resolution != null) out.resolution = lens.resolution
  const zoom = zoomOf(lens)
  if (zoom) out.angle = clamp(Number.isFinite(marker.angle) ? marker.angle : lens.angle, zoom.angle)
  else if (lens?.angle != null) out.angle = lens.angle
  return out
}

// Mapa: lat/lng reais. Aproximação plana ao redor do ponto — sobra pra alcance de dezenas de metros.
export const geoFrame = {
  toMeters: (c, p) => ({ x: (p.lng - c.lng) * METERS_PER_DEGREE * Math.cos(toRad(c.lat)), y: (p.lat - c.lat) * METERS_PER_DEGREE }),
  fromMeters: (c, { x, y }) => ({ lat: c.lat + y / METERS_PER_DEGREE, lng: c.lng + x / (METERS_PER_DEGREE * Math.cos(toRad(c.lat))) }),
}

// Planta baixa (L.CRS.Simple): lat = linha (cresce pra cima), lng = coluna, em pixels da imagem.
export const planFrame = (pxPerMeter) => ({
  toMeters: (c, p) => ({ x: (p.lng - c.lng) / pxPerMeter, y: (p.lat - c.lat) / pxPerMeter }),
  fromMeters: (c, { x, y }) => ({ lat: c.lat + y * pxPerMeter, lng: c.lng + x * pxPerMeter }),
})

// Escala impressa no desenho ("ESCALA 1:25") → px/m. O arquivo de imagem não guarda o tamanho do
// papel nem o DPI, então assume que a imagem é a folha inteira: o lado maior da imagem vale o lado
// maior do papel × N. Se a imagem foi recortada, o resultado sai errado — daí a medição manual
// (dois cliques + distância real) continuar existindo como conferência/alternativa.
export const PAPER_LONG_SIDE_M = { A4: 0.297, A3: 0.42, A2: 0.594, A1: 0.841, A0: 1.189 }
export function pxPerMeterFromDrawingScale(widthPx, heightPx, paperLongSideM, ratio) {
  if (!(ratio > 0) || !(paperLongSideM > 0)) return null
  return Math.max(widthPx, heightPx) / (paperLongSideM * ratio)
}

const clamp = (value, [min, max]) => Math.min(max, Math.max(min, value))
const at = (frame, center, bearing, meters) =>
  frame.fromMeters(center, { x: meters * Math.sin(toRad(bearing)), y: meters * Math.cos(toRad(bearing)) })

// Valores salvos no marker (opcionais) com o padrão por baixo — marker antigo/recém-colocado não
// tem nada disso ainda. `defaultResolution` vem do título do item (resolutionFromTitle).
export function coverageOf(marker, defaultResolution = COVERAGE_DEFAULTS.resolution) {
  return {
    heading: Number.isFinite(marker.heading) ? marker.heading : COVERAGE_DEFAULTS.heading,
    range: Number.isFinite(marker.range) ? clamp(marker.range, COVERAGE_LIMITS.range) : COVERAGE_DEFAULTS.range,
    angle: Number.isFinite(marker.angle) ? clamp(marker.angle, COVERAGE_LIMITS.angle) : COVERAGE_DEFAULTS.angle,
    resolution: Number.isFinite(marker.resolution) && marker.resolution > 0 ? marker.resolution : defaultResolution,
  }
}

// Setor com o próprio ponto do equipamento na ponta (rIn = 0) ou fatia entre dois raios (rIn > 0).
function sector(frame, marker, heading, angle, rIn, rOut) {
  const steps = Math.max(2, Math.ceil(angle / 5))
  const arc = (r, reverse) =>
    Array.from({ length: steps + 1 }, (_, i) => at(frame, marker, heading - angle / 2 + (angle * (reverse ? steps - i : i)) / steps, r))
  const points = rIn > 0 ? [...arc(rOut, false), ...arc(rIn, true)] : [{ lat: marker.lat, lng: marker.lng }, ...arc(rOut, false)]
  return points.map((p) => [p.lat, p.lng])
}

// Vértices [lat, lng] do polígono: setor (cone/câmera) ou círculo.
export function coveragePolygon(marker, shape, frame) {
  const { heading, range, angle } = coverageOf(marker)
  if (shape !== 'circle') return sector(frame, marker, heading, angle, 0, range)
  const points = []
  for (let bearing = 0; bearing < 360; bearing += 5) points.push(at(frame, marker, bearing, range))
  return points.map((p) => [p.lat, p.lng])
}

// Pixels por metro a `meters` da câmera: a cena mede 2·d·tan(ângulo/2) de largura e o sensor tem
// `resolution` pixels nela. Ângulo limitado a 170° só pra tan() não estourar (nenhuma lente passa disso).
const sceneFactor = (angle) => 2 * Math.tan((toRad(Math.min(angle, 170))) / 2)
export const pixelDensity = (resolution, angle, meters) => resolution / (meters * sceneFactor(angle))

// Até que distância cada faixa de DENSITY_BANDS vale (a última é o alcance útil de detecção).
export function bandLimits(marker, defaultResolution) {
  const { resolution, angle } = coverageOf(marker, defaultResolution)
  return DENSITY_BANDS.map((band) => ({ ...band, distance: resolution / (band.ppm * sceneFactor(angle)) }))
}

// Fatias coloridas do cone da câmera, coladas uma na outra e cortadas no alcance definido.
// Além da faixa "Visão geral" (menos de 20 px/m) não desenha nada — não dá nem pra entender o contexto.
export function coverageBands(marker, frame, defaultResolution) {
  const { heading, range, angle } = coverageOf(marker, defaultResolution)
  let from = 0
  const bands = []
  for (const { color, distance } of bandLimits(marker, defaultResolution)) {
    const to = Math.min(range, distance)
    if (to > from) bands.push({ color, positions: sector(frame, marker, heading, angle, from, to) })
    from = Math.max(from, to)
  }
  return bands
}

// Puxador de arrastar: na ponta do cone (mira e alcance de uma vez) ou a leste no círculo (só alcance).
export function coverageHandle(marker, shape, frame) {
  const { heading, range } = coverageOf(marker)
  return at(frame, marker, shape === 'circle' ? 90 : heading, range)
}

// Inverso do puxador: onde o usuário soltou → novo alcance (e direção, no cone).
export function coverageFromHandle(marker, shape, frame, point) {
  const { x, y } = frame.toMeters(marker, point)
  const range = clamp(Math.hypot(x, y), COVERAGE_LIMITS.range)
  if (shape === 'circle') return { range }
  return { range, heading: (((Math.atan2(x, y) * 180) / Math.PI) + 360) % 360 }
}

// --- Simulação da visão da câmera (rosto e placa no ponto crítico) ---
export const SIM_DEFAULTS = { height: 3, targetDistance: 6 }
export const SIM_LIMITS = { height: [1, 30], targetDistance: [1, 200] }
// Largura real (m) e altura do chão (m) de cada alvo: rosto adulto e placa Mercosul.
export const TARGETS = { face: { width: 0.16, elevation: 1.6 }, plate: { width: 0.4, elevation: 0.5 } }

// Ângulo vertical (°) a partir do horizontal, assumindo imagem 16:9.
export const verticalAngle = (angle) => (2 * Math.atan(Math.tan(toRad(Math.min(angle, 170)) / 2) * 9 / 16) * 180) / Math.PI

export const bandFor = (ppm) => DENSITY_BANDS.find((band) => ppm >= band.ppm) ?? { label: 'Abaixo de Visão geral', color: null }

export function simulationOf(marker, defaultResolution) {
  const { resolution, angle } = coverageOf(marker, defaultResolution)
  const num = (key) => (Number.isFinite(marker[key]) ? clamp(marker[key], SIM_LIMITS[key]) : SIM_DEFAULTS[key])
  return {
    resolution,
    angle,
    sensor: SENSORS.some(([name]) => name === marker.sensor) ? marker.sensor : DEFAULT_SENSOR,
    height: num('height'),
    targetDistance: num('targetDistance'),
  }
}

// Tilt mira o rosto; positivo = olhando pra baixo.
export function simulate({ resolution, angle, height, targetDistance }) {
  const shot = ({ width, elevation }) => {
    const distance = Math.hypot(targetDistance, height - elevation)
    const ppm = pixelDensity(resolution, angle, distance)
    return { distance, ppm, px: Math.max(1, Math.round(ppm * width)), band: bandFor(ppm) }
  }
  return {
    tilt: autoTilt(height, targetDistance),
    face: shot(TARGETS.face),
    plate: shot(TARGETS.plate),
  }
}

// Tilt automático: mira o rosto no ponto crítico (o mesmo de simulate().tilt).
export const autoTilt = (height, targetDistance) => (Math.atan2(height - TARGETS.face.elevation, targetDistance) * 180) / Math.PI

// Faixas IEC pintadas no chão do Ambiente 3D: distância horizontal (m) do pé do poste onde cada faixa
// começa e termina. A densidade usa a distância real (inclinada) até o ponto do chão; o trecho fica entre
// a borda de baixo da imagem e a de cima (ou até onde a densidade acaba, se a imagem passa do horizonte).
export function groundBands({ resolution, angle, height, tilt }) {
  const half = verticalAngle(angle) / 2
  const groundAt = (deg) => (deg >= 90 ? 0 : height / Math.tan(toRad(deg)))
  const nearEdge = groundAt(tilt + half)
  const farEdge = tilt - half > 0 ? groundAt(tilt - half) : Infinity
  const horizontal = (slant) => (slant > height ? Math.sqrt(slant * slant - height * height) : 0)
  let from = 0
  const bands = []
  for (const band of DENSITY_BANDS) {
    const to = horizontal(resolution / (band.ppm * sceneFactor(angle)))
    const start = Math.max(from, nearEdge)
    const end = Math.min(to, farEdge)
    if (end > start) bands.push({ ...band, from: start, to: end })
    from = to
  }
  return bands
}
export const TILT_LIMITS = [-10, 90] // ° — negativo olha acima do horizonte, 90 = pra baixo
