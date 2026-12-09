# Simulador de visão da câmera — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Janela "Simular visão" no popup da câmera que compara câmera do cliente × alternativa com vista 3D fixa e prévias pixeladas de rosto e placa.

**Architecture:** Geometria pura em `web/src/lib/coverage.js` (testada com `node --test`); componentes React em `web/src/components/map/` (prévia pixelada em canvas 2D, vista 3D com three.js carregado por `import()`, janela com `Dialog` da casa). O botão entra em `CoverageFields`, que já serve o mapa e a planta baixa.

**Tech Stack:** React 19, Vite 8, Tailwind v4 + tokens Trade UI (`web/src/design-system/tokens.css`), three.js (novo), node:test.

**Spec:** `docs/superpowers/specs/2026-12-09-simulador-visao-camera-design.md`

## Global Constraints

- Mesmas fórmulas do cone: `pixelDensity`, `lensAngle`, `focalForAngle`, `DENSITY_BANDS`, `SENSORS`, `RESOLUTIONS` de `coverage.js`.
- three.js só via `import('three')` dentro do componente 3D — nada de import estático.
- Rosto 0,16 m de largura a 1,6 m do chão; placa 0,40 m a 0,5 m do chão; imagem 16:9.
- `height` padrão 3 m, limite [1, 30]; `targetDistance` padrão 6 m, limite [1, 200].
- Abaixo de 20 px/m o rótulo é "Abaixo de Visão geral".
- UI Trade UI: só tokens semânticos (CSS vars), `tabular-nums` nos números, temas claro e escuro. Na vista 3D, cores lidas das CSS vars via `getComputedStyle(document.documentElement)` (o projeto não tem `tokens.ts`).
- Não copiar imagens/modelos/textos da Intelbras. Rosto: foto de domínio público com fonte e licença em `web/public/simulation/README.md`.
- Textos de UI em pt-BR. Commits terminam com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Janela aberta de dentro do popup do Leaflet fica **por cima** do mapa e dos controles (z-index do Leaflet vai até 1000+) — conferir na Task 4.
2. Câmera instalada **abaixo** do rosto (altura 1 m): tilt negativo (olha pra cima), distância real ainda > 0 — teste na Task 1.
3. Alvo tão longe que o rosto dá < 1 px: prévia desenha 1 px (bloco único), sem erro — teste na Task 1 (`px` arredonda com mínimo 1).
4. Marker antigo sem `sensor`/`height`/`targetDistance`: cai nos padrões — teste na Task 1.
5. WebGL indisponível ou falha ao carregar three: a vista 3D mostra aviso e as prévias/números continuam — Task 3.

---

### Task 0: Commitar a escolha de lente (sensor + focal) já feita

**Files:** `web/src/lib/coverage.js`, `web/src/components/map/CoverageOverlay.jsx`, `test/coverage.test.js` (alterados, não commitados).

- [ ] **Step 1:** `node --test test/coverage.test.js` → `ℹ fail 0`.
- [ ] **Step 2:** Commit "Mapa: escolha de lente (sensor + distância focal) calcula o ângulo da câmera".

### Task 1: Geometria da simulação

**Files:**
- Modify: `web/src/lib/coverage.js`
- Test: `test/coverage.test.js`

**Interfaces:**
- Produces:
  - `SIM_DEFAULTS = { height: 3, targetDistance: 6 }`, `SIM_LIMITS = { height: [1, 30], targetDistance: [1, 200] }`
  - `TARGETS = { face: { width: 0.16, elevation: 1.6 }, plate: { width: 0.40, elevation: 0.5 } }`
  - `verticalAngle(angle: number) => number` (graus, 16:9)
  - `bandFor(ppm: number) => { label: string, color: string | null }`
  - `simulationOf(marker, defaultResolution) => { resolution, angle, sensor, height, targetDistance }` (como `coverageOf`: valores do marker com padrões e limites; `sensor` inválido → `DEFAULT_SENSOR`)
  - `simulate({ resolution, angle, height, targetDistance }) => { tilt, face: Shot, plate: Shot }` onde `Shot = { distance, ppm, px, band }`; `tilt` em graus, positivo = olhando pra baixo, mirando `TARGETS.face`; `px = Math.max(1, Math.round(ppm * width))`.

- [ ] **Step 1: Testes que falham**

```js
test('simulate: distância real, px no rosto/placa e faixa IEC no alvo', async () => {
  const { simulate, verticalAngle, bandFor } = await load();
  const s = simulate({ resolution: 1920, angle: 90, height: 3, targetDistance: 6 });
  near(s.face.distance, Math.hypot(6, 1.4), 1e-9);
  near(s.face.ppm, 1920 / (2 * s.face.distance), 1e-9);
  assert.equal(s.face.px, Math.round(s.face.ppm * 0.16));
  near(s.plate.distance, Math.hypot(6, 2.5), 1e-9);
  near(s.tilt, Math.atan2(1.4, 6) * 180 / Math.PI, 1e-9);
  assert.equal(s.face.band.label, 'Perceber'); // ~148 px/m
  near(verticalAngle(90), 2 * Math.atan(9 / 16) * 180 / Math.PI, 1e-9);
  assert.equal(bandFor(19).label, 'Abaixo de Visão geral');
  assert.equal(bandFor(250).label, 'Caracterizar');
});

test('simulate: câmera abaixo do rosto olha pra cima; alvo muito longe dá 1 px', async () => {
  const { simulate } = await load();
  assert.ok(simulate({ resolution: 1920, angle: 90, height: 1, targetDistance: 6 }).tilt < 0);
  assert.equal(simulate({ resolution: 1280, angle: 120, height: 3, targetDistance: 200 }).face.px, 1);
});

test('simulationOf: marker antigo cai nos padrões; limites aplicados', async () => {
  const { simulationOf } = await load();
  const s = simulationOf({ lat: 0, lng: 0 }, 2560);
  assert.deepEqual([s.height, s.targetDistance, s.sensor, s.resolution, s.angle], [3, 6, '1/2.8"', 2560, 90]);
  assert.equal(simulationOf({ height: 99, targetDistance: 0.1, sensor: 'x' }).height, 30);
  assert.equal(simulationOf({ targetDistance: 0.1 }).targetDistance, 1);
});
```

- [ ] **Step 2:** `node --test test/coverage.test.js` → FAIL (`simulate is not a function`).
- [ ] **Step 3:** Implementar em `coverage.js`, reaproveitando `coverageOf`, `pixelDensity` e `clamp`.
- [ ] **Step 4:** `node --test test/coverage.test.js` → `ℹ fail 0`.
- [ ] **Step 5:** Commit "Simulação da câmera: geometria do rosto, placa e tilt".

### Task 2: Prévia pixelada (rosto e placa) + foto de domínio público

**Files:**
- Create: `web/src/components/map/PixelPreview.jsx`
- Create: `web/public/simulation/face.jpg`, `web/public/simulation/README.md`

**Interfaces:**
- Consumes: `Shot.px` da Task 1.
- Produces: `<PixelPreview kind="face" | "plate" px={number} label={string} />` — canvas exibido em 128×(proporção) CSS px.

- [ ] **Step 1:** Baixar uma foto de rosto frontal de **domínio público** (Wikimedia Commons, licença "Public domain"/CC0, ≥ 256 px de largura), recortar no rosto, salvar `face.jpg`; README com URL da página, autor e licença. Pedir aprovação do usuário para o download (nome, fonte, tamanho) antes de baixar.
- [ ] **Step 2:** Implementar: imagem fonte (face: `Image` de `/simulation/face.jpg`; plate: canvas desenhado — fundo branco, faixa azul no topo com "BRASIL", texto "BRA2E19" preto, proporção 40×13) → canvas intermediário com `px` de largura → canvas visível com `imageSmoothingEnabled = false`. `aria-label` = `label`. Cores da placa fixas (é um objeto físico, não UI) — comentar o porquê.
- [ ] **Step 3:** `cd web && npm run build && npx oxlint src/components/map/PixelPreview.jsx` → sem erro.
- [ ] **Step 4:** Commit "Simulação da câmera: prévia pixelada de rosto e placa".

### Task 3: Vista 3D fixa da câmera

**Files:**
- Modify: `web/package.json` (`npm install three` em `web/`)
- Create: `web/src/components/map/CameraView3D.jsx`

**Interfaces:**
- Consumes: `verticalAngle`, `TARGETS` da Task 1.
- Produces: `<CameraView3D angle={number} height={number} targetDistance={number} />`

- [ ] **Step 1:** `cd web && npm install three`.
- [ ] **Step 2:** Implementar: `useEffect` faz `import('three')`, cria `WebGLRenderer` num canvas 480×270 (CSS largura 100%, 16:9), `PerspectiveCamera(verticalAngle(angle), 16/9, 0.1, 500)` em (0, height, 0) com `lookAt(0, 1.6, -targetDistance)`; chão + `GridHelper` de 1 m; pessoa (cápsula 1,75 m + esfera) em x = −0,5; carro (caixas 4,2×1,8×1,5 m, frente para a câmera, retângulo branco de placa 0,40×0,13 a 0,5 m) em x = +1,5; ambos em z = −targetDistance. Cores de `getComputedStyle(document.documentElement)` (`--bg-surface`, `--fg-muted`, `--border-subtle` etc.). Re-renderiza quando props mudam; `dispose()` no cleanup. Falha no import/WebGL → texto "Vista 3D indisponível neste navegador" (Review Focus 5).
- [ ] **Step 3:** `npm run build` → o three vai para um chunk separado (conferir na saída do Vite que o chunk principal não cresceu ~600 kB).
- [ ] **Step 4:** Commit "Simulação da câmera: vista 3D fixa (three.js sob demanda)".

### Task 4: Janela de comparação + botão no popup

**Files:**
- Create: `web/src/components/map/CameraSimulationDialog.jsx`
- Modify: `web/src/components/map/CoverageOverlay.jsx` (`CoverageFields`, ramo `shape === 'camera'`)

**Interfaces:**
- Consumes: `simulationOf`, `simulate`, `lensAngle`, `focalForAngle`, `SENSORS`, `RESOLUTIONS`, `SIM_LIMITS` (Task 1); `PixelPreview` (Task 2); `CameraView3D` (Task 3); `Dialog`/`DialogContent`/`DialogTitle` de `@/components/ui/dialog`.
- Produces: `<CameraSimulationDialog marker defaultResolution onChange />` — o próprio componente renderiza o botão "Simular visão" (DialogTrigger) e a janela.

- [ ] **Step 1:** Implementar a janela conforme o spec: campos comuns altura/distância (gravam no marker via `onChange({ height })`/`onChange({ targetDistance })`); coluna "Câmera do cliente" (valores do marker, só leitura: resolução · sensor · focal); coluna "Alternativa" (estado local iniciado com os do marker: resolução, sensor, focal → `angle = lensAngle(focal, largura)`); cada coluna: `CameraView3D`, duas `PixelPreview` com `px` + rótulo da faixa, px/m `tabular-nums`; botão "Usar esta na câmera" → `onChange({ resolution, sensor, angle })`. Duas colunas em `md:`, empilhadas no mobile. `DialogContent` com z-index acima do Leaflet (Review Focus 1).
- [ ] **Step 2:** Em `CoverageFields`, ramo `camera`, renderizar `<CameraSimulationDialog marker={marker} defaultResolution={defaultResolution} onChange={onChange} />`.
- [ ] **Step 3:** `cd web && npm run build && npx oxlint src/components/map` → sem erro; `cd .. && node --test test/coverage.test.js` → `ℹ fail 0`.
- [ ] **Step 4:** Verificação no app (`npm run dev` + API): abrir um orçamento com câmera no mapa e na planta, clicar "Simular visão", conferir: janela por cima do mapa; mudar focal da alternativa muda 3D, prévias e px; "Usar esta" atualiza o cone; temas claro e escuro.
- [ ] **Step 5:** Commit "Simulação da câmera: janela de comparação cliente × alternativa".
