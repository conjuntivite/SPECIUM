# Encaixe de equipamentos em Rack e Quadro (3D) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No mapa, o marcador de um Rack/Quadro escolhe sozinho a menor caixa cadastrada que comporta os equipamentos dentro dela no orçamento, mostra a montagem em 3D e deixa o consultor trocar a caixa e reorganizar pela lista.

**Architecture:** Ficha `dimensions`/`enclosure` no produto (mesmo caminho da ficha `camera`). Toda a regra de encaixe num módulo puro ESM `web/src/lib/enclosureFit.js` (testado via `node --test`, como `coverage.js`). Janela no mapa no padrão do `CameraSimulationDialog`: 3D (three, carregado sob demanda) + lista editável; arrumação salva em `marker.enclosureLayout` dentro de `mapLayout`.

**Tech Stack:** Node 22 (`node --test`), React + Vite, three.js (já instalado), Leaflet (react-leaflet), Trade UI tokens.

**Spec:** `docs/superpowers/specs/2026-12-09-encaixe-rack-quadro-3d-design.md`

## Global Constraints

- 1U = 44,45 mm; espessura da bandeja 8 mm; folga entre itens lado a lado 10 mm; eletrocalha 50 mm; largura útil padrão do rack 430 mm; rack exige **1U livre**; quadro sem folga automática.
- Ordem de medida: ficha do produto > medida padrão pelo título (selo "estimada") > "sem medida". Item sem medida nunca deixa o veredito dar "cabe".
- Medidas padrão são **provisórias** (o usuário define os valores reais depois); cada linha da tabela marcada `// provisório`.
- Sem dependência nova (arrastar na lista: HTML5 drag ou botões ↑↓).
- UI: só tokens Trade UI (`var(--bg-surface)` etc.), temas claro e escuro, botão só de ícone com `aria-label`. Textos em pt-BR.
- Comentários de atalho no formato `shortcut: <limite>, <quando melhorar>`.
- Commits: o git desta máquina não tem `user.name`/`user.email`; o usuário precisa configurar antes do primeiro commit (não configurar por conta própria).

## Review Focus

- Item com quantidade > 1 dentro da caixa → vira N unidades, cada uma ocupando espaço (teste em Task 2: `resolveUnits`).
- Rack exatamente cheio, sem sobrar 1U → "não cabe" (teste em Task 3).
- Equipamento mais largo que a bandeja/faixa → "não cabe" com motivo, e a arrumação automática termina (teste em Tasks 3 e 4).
- Arrumação salva e depois filho adicionado/removido no orçamento → item novo entra no primeiro espaço livre, removido some, ordem do consultor preservada (teste em Task 2: `syncLayout`).
- Nenhuma caixa cadastrada do tipo → sem escolha, balão diz "nenhum rack/quadro cadastrado" (teste em Tasks 3/4: `choose*` retorna `null`).

---

### Task 1: Ficha de dimensões e de caixa no produto

**Files:**
- Modify: `lib/validators.js` (`validateProductRequest`, novas `validateDimensions`, `validateEnclosure`)
- Modify: `db.js:41-56` (`createProduct`, `updateProduct`)
- Modify: `web/src/components/products/ProductFormDialog.jsx`, `web/src/components/products/ProductsView.jsx` (resumo na lista, como faz com `camera`)
- Test: `test/productDimensions.test.js`

**Interfaces:**
- Produces: produto pode ter `dimensions: { width, height, depth, mount: 'rail19'|'shelf'|'plate'|'floor'|'side', units?: int }` (mm) e `enclosure: { kind: 'rack', units, depth, width? } | { kind: 'panel', width, height, depth }`. Mesma semântica de `camera`: ausente no request = mantém, `null` = apaga.

- [ ] **Step 1: Testes que falham** — `validateProductRequest`:
  - `{..., dimensions: { width: 158, height: 27, depth: 100, mount: 'shelf' }}` → devolve `dimensions` igual, números.
  - `dimensions` com `mount: 'xyz'` → throw `/fixação/i`; `width: 0` ou `5000` → throw (faixa 1–2000 mm); `units: 0` com `rail19` → throw (faixa 1–50).
  - `enclosure: { kind: 'rack', units: 8, depth: 450 }` ok; `kind: 'panel'` sem `height` → throw; `kind: 'x'` → throw.
  - `dimensions: null` → `dimensions: null`; ausente → chave ausente.
- [ ] **Step 2:** `node --test test/productDimensions.test.js` → FAIL.
- [ ] **Step 3:** Implementar no padrão de `validateCameraSpec` (helper `number` com faixa). `db.js`: `createProduct/updateProduct` tratam `dimensions` e `enclosure` igual a `camera` (`$unset` quando `null`).
- [ ] **Step 4:** Formulário: seção "Dimensões (mm)" sempre visível (L, A, P, tipo de fixação — Select com rótulos "Trilho 19\"", "Bandeja (rack)", "Chapa (quadro)", "Piso", "Lateral"; campo U só para Trilho 19"); seção "Caixa" com Select "Não é caixa / Rack (U) / Quadro (mm)" e campos correspondentes. Tudo vazio = envia `null`. Lista de produtos: linha extra "158×27×100 mm" / "Rack 8U · 450 mm".
- [ ] **Step 5:** `node --test` (tudo) PASS; `cd web && npm run lint && npm run build` sem erro. Conferir o formulário nos temas claro e escuro.
- [ ] **Step 6: Commit** `Ficha de dimensões e de caixa (rack/quadro) no cadastro de produto`

### Task 2: Medidas padrão e base do encaixe

**Files:**
- Create: `web/src/lib/dimensionDefaults.js`
- Create: `web/src/lib/enclosureFit.js` (parte comum)
- Test: `test/enclosureFit.test.js` (import dinâmico, como `test/coverage.test.js`)

**Interfaces:**
- Produces:
  - `defaultDimensionsFor(title: string) → dimensions | null` — primeira regra cujo regex casa o título normalizado (sem acento, minúsculo). Regras mínimas provisórias: switch ≤8 portas (`shelf`), switch 16/24 portas (`rail19`, 1U), DVR/NVR por canais (4–8, 16, 32 → `shelf`), nobreak (`shelf`), fonte 12V (`plate`), placa de fonte (`plate`), controladora (`plate`), relé/módulo DIN (`plate`), bateria 7Ah/18Ah (`floor`), régua (`rail19` 1U), organizador (`rail19` 1U), patch panel (`rail19` 1U).
  - Constantes: `U_MM = 44.45`, `TRAY_MM = 8`, `GAP_MM = 10`, `DUCT_MM = 50`, `DEFAULT_RACK_WIDTH = 430`, `RACK_SPARE_U = 1`.
  - `resolveUnits(children: {id, title, quantity}[], specsByTitle: Map<string, dimensions>) → Unit[]`, `Unit = { key: '<itemId>:<n>', itemId, title, dims: dimensions|null, estimated: boolean }` (n de 0 a quantity−1).
  - `syncLayout(layout, units, kind: 'rack'|'panel') → layout` — remove chaves que não existem mais; chaves novas: rack → nova linha no primeiro U livre; quadro → `floor` se `mount === 'floor'`, senão última faixa (ou nova faixa).
  - Layout (refina o spec, que usava `itemId`: chave por unidade para distinguir quantidades): rack `{ slots: [{ unit: int, keys: string[] }], edited: bool }`; quadro `{ rows: string[][], floor: string[], edited: bool }`.
  - `Verdict = { fits: boolean, complete: boolean, estimatedCount: int, missing: string[], deepest: { title, depth } | null, problems: string[], summary: string }`.

- [ ] **Step 1: Testes que falham:**
  - `defaultDimensionsFor('Switch Intelbras SF 800 8 portas')` → `mount: 'shelf'`; `('Switch 24 portas')` → `mount: 'rail19', units: 1`; `('DVR 16 canais')` não nulo; `('Bateria 12V 7Ah').mount === 'floor'`; `('Cabo CAT6')` → `null`.
  - `resolveUnits([{ id: 5, title: 'Nobreak X', quantity: 2 }], new Map())` → 2 units, keys `'5:0','5:1'`, `estimated: true`.
  - Ficha vence padrão: `specsByTitle` com o título → `estimated: false` e dims da ficha.
  - Título desconhecido → `dims: null`.
  - `syncLayout` rack: layout com chave removida some; unidade nova aparece; ordem das demais intacta; `edited` preservado.
- [ ] **Step 2:** `node --test test/enclosureFit.test.js` → FAIL.
- [ ] **Step 3:** Implementar. Valores com comentário `// provisório — usuário define depois`.
- [ ] **Step 4:** PASS.
- [ ] **Step 5: Commit** `Encaixe: medidas padrão provisórias e base comum`

### Task 3: Regras do rack

**Files:**
- Modify: `web/src/lib/enclosureFit.js`
- Test: `test/enclosureFit.test.js`

**Interfaces:**
- Produces:
  - `slotHeightU(slotUnits: Unit[]) → int` — `rail19`: `units ?? ceil(height/U_MM)`; bandeja: `max(1, ceil((maxHeight + TRAY_MM)/U_MM))`. No rack, `plate` conta como `shelf`; `floor`/`side` também viram bandeja.
  - `autoRackLayout(units: Unit[], enclosure) → layout` — rail19 em ordem (régua, switch/patch panel, organizador, demais); itens de bandeja por first-fit decreasing na largura (`width` útil = `enclosure.width ?? DEFAULT_RACK_WIDTH`, `GAP_MM` entre itens), mais altos primeiro; bandeja que contém nobreak por último; slots empilhados a partir do U1. Item sem medida não entra no layout.
  - `checkRack(layout, units, enclosure) → Verdict` — `fits` só se `complete` e usados + `RACK_SPARE_U` ≤ `enclosure.units` e toda bandeja na largura e todo `depth ≤ enclosure.depth` e slots não se sobrepõem. `summary`: `"7 de 8U (1U de folga) · mais fundo 340 mm ≤ 450 mm ✓ cabe"`, `"✗ não cabe: faltam 2U"`, `"✗ Nobreak X com 480 mm > 450 mm"`, acrescenta `" (medidas estimadas em N itens)"` quando N>0; incompleto: `"Incompleto — cadastre as medidas de: A, B"`.
  - `chooseRack(units, candidates: {title, enclosure}[]) → { title, layout, verdict } | null` — só `kind === 'rack'`; menor `units` que `fits`, empate menor `depth`; nenhum cabe → o de mais `units` com o verdict negativo; lista vazia → `null`.

- [ ] **Step 1: Testes que falham** (com `dims` explícitas nas units):
  - régua 1U + switch 1U + DVR 360×55×260 shelf + nobreak 150×90×340 shelf, rack 8U/450 → layout com régua U1, switch U2, nobreak na última bandeja; `checkRack.fits === true`.
  - Mesmo conjunto em rack de exatamente os U usados → `fits === false`, summary contém `faltam 1U`.
  - Nobreak + switch pequeno (shelf, larguras 150 e 158) ficam **na mesma bandeja**.
  - Item shelf com width 500 → `fits false`, problem cita o item; `autoRackLayout` termina.
  - depth 480 em rack 450 → `fits false`.
  - Unit com `dims: null` → `complete false`, `fits false`, `missing` com o título.
  - `chooseRack` entre 5U, 8U, 12U escolhe 8U; nenhum serve → devolve 12U com `fits false`; `[]` → `null`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5: Commit** `Encaixe: regras do rack (U, bandeja compartilhada, 1U de folga, profundidade)`

### Task 4: Regras do quadro

**Files:**
- Modify: `web/src/lib/enclosureFit.js`
- Test: `test/enclosureFit.test.js`

**Interfaces:**
- Produces:
  - `autoPanelLayout(units, enclosure) → layout` — `floor` à parte; `side` fora do layout (só 3D); demais (`rail19`/`shelf` viram `plate`) por altura decrescente, first-fit nas faixas com largura útil `enclosure.width − 2×DUCT_MM` e `GAP_MM` entre itens.
  - `checkPanel(layout, units, enclosure) → Verdict` — altura usada = `(rows.length + 1) × DUCT_MM + Σ maior altura de cada faixa + maior altura do piso`; `fits` se `complete`, altura ≤ `enclosure.height`, cada faixa ≤ largura útil, piso Σ larguras + gaps ≤ `enclosure.width`, todo `depth ≤ enclosure.depth`. `summary`: `"Altura 594 de 700 mm · faixa mais cheia 390 de 400 mm · mais fundo 70 ≤ 200 mm ✓ cabe"` (+ estimadas / incompleto como no rack).
  - `choosePanel(units, candidates) → { title, layout, verdict } | null` — só `kind === 'panel'`; menor área `width×height` que `fits`, empate menor `depth`; senão o de maior área com verdict negativo; vazio → `null`.

- [ ] **Step 1: Testes que falham** — reproduzir a imagem aprovada: 3 placas 120×110, controladora 150×100, fonte 100×60, DIN 120×80, 3 fontes 70×90, 3 baterias 151×94 (floor), quadro 500×700×200 → 3 faixas, `fits true`, summary contém `594 de 700`. Faixa com itens somando > 400 mm → quebra em outra faixa no auto, e um layout manual com faixa > 400 → `fits false`. Baterias somando > 500 → `fits false`. `side` não ocupa altura. `choosePanel` escolhe a menor área que cabe.
- [ ] **Step 2:** FAIL. **Step 3:** implementar. **Step 4:** PASS.
- [ ] **Step 5: Commit** `Encaixe: regras do quadro de comando (faixas entre eletrocalhas, piso, profundidade)`

### Task 5: Dados do encaixe no orçamento e resumo no balão do mapa

**Files:**
- Modify: `web/src/hooks/useBudget.js:118-123` (ao lado de `cameraSpecs`)
- Modify: `web/src/components/budget/BudgetView.jsx`, `web/src/components/map/MapView.jsx`, `web/src/components/map/MapCanvas.jsx:408-450` (popup do container)
- Create: `web/src/components/map/EnclosureSummary.jsx`

**Interfaces:**
- Consumes: `resolveUnits`, `syncLayout`, `chooseRack/choosePanel`, `checkRack/checkPanel`, `autoRackLayout/autoPanelLayout` (Tasks 2–4).
- Produces:
  - `useBudget` expõe `enclosureCatalog = { specsByTitle: Map<title, dimensions>, boxes: { title, enclosure }[] }` (um único `getProducts()` alimenta `cameraSpecs` e isto). Passado BudgetView → MapView → MapCanvas como prop `enclosureCatalog`.
  - `enclosureState(item, children, marker, catalog) → { kind, current: {title, enclosure} | null, units, layout, verdict, suggested: {title} | null } | null` em `enclosureFit.js` — `null` se o item não é caixa (título fora de `boxes`). Se `marker.enclosureLayout` existe: `syncLayout` + check com a caixa atual; senão: `choose*` e, se a escolhida difere do título atual, `suggested` aponta para ela.
  - Ao abrir o balão de um container cujo produto é caixa: `EnclosureSummary` mostra `verdict.summary`, "Sugerido: <título>" com botão "Usar" (chama `onSwapItemProduct(marker.itemId, title)` e grava `updateMarker(id, { itemId: novoId, enclosureLayout: layout })`), e botão "Ver montagem 3D" (abre Task 6/7). Sem filhos → "vazio"; `choose*` null → "Nenhum rack cadastrado" / "Nenhum quadro cadastrado".
  - shortcut: troca de caixa com quantidade > 1 cria item novo e os filhos continuam no item original (comportamento de `swapProduct`); melhorar se alguém usar várias caixas iguais num orçamento.

- [ ] **Step 1: Teste que falha** (`test/enclosureFit.test.js`): `enclosureState` com caixa 5U atual e itens que só cabem em 8U → `suggested.title` = o 8U; com `marker.enclosureLayout` salvo → usa o layout salvo (não reordena) e `suggested` null; item não-caixa → `null`.
- [ ] **Step 2:** FAIL. **Step 3:** implementar `enclosureState` + fiação React. **Step 4:** PASS; `npm run lint && npm run build`.
- [ ] **Step 5:** Conferir no app (skill `run`): orçamento com Rack contendo DVR/switch/nobreak, abrir mapa, colocar o rack, ver resumo e "Usar" trocando o rack no orçamento. Temas claro e escuro.
- [ ] **Step 6: Commit** `Mapa: resumo do encaixe e sugestão de rack/quadro no balão do container`

### Task 6: Janela de montagem — rack (3D + lista)

**Files:**
- Create: `web/src/components/map/EnclosureDialog.jsx` (Dialog: 3D à esquerda, seletor de caixa + lista + veredito à direita, rodapé "Refazer arrumação automática")
- Create: `web/src/components/map/EnclosureView3D.jsx` (cena three)
- Create: `web/src/components/map/RackLayoutList.jsx`
- Modify: `web/src/components/map/EnclosureSummary.jsx` (abre a janela)

**Interfaces:**
- Consumes: `enclosureState`, `checkRack`, `autoRackLayout`, `slotHeightU` (Tasks 3/5); `onSwapItemProduct`; `updateMarker(id, patch)`.
- Produces:
  - `EnclosureDialog({ marker, item, state, catalog, onChangeLayout(layout), onSwapBox(title) })`.
  - `EnclosureView3D({ kind, enclosure, layout, units })` — reaproveita o carregamento sob demanda de three/OrbitControls de `CameraView3D.jsx` (extrair `loadThree()` para módulo compartilhado se só o rack precisar do núcleo, sem os .glb). Rack: caixa com porta aberta, trilhos, numeração de U, itens como `BoxGeometry` com as medidas reais (mm→m) e nome na face frontal (textura de canvas), bandejas visíveis. Cores via CSS vars do tema na montagem da cena.
  - `RackLayoutList({ layout, units, enclosure, onChange })` — linhas U1…UN; cada slot mostra seus itens; mover item: arrastar (HTML5) para outro U ou para uma bandeja existente, ou botões ↑/↓ com `aria-label`; U vazio visível. Toda mudança: `onChange({ ...layout, edited: true })`.
  - Seletor de caixa: candidatas `kind === 'rack'` ordenadas por U, as que não cabem com "✗"; escolher chama `onSwapBox(title)` e mantém o layout (só recalcula veredito).
  - Selo "estimada" em itens com `estimated`; "sem medida" em `dims: null` (lista à parte, fora do 3D).

- [ ] **Step 1:** Implementar; o layout editado persiste em `marker.enclosureLayout` via `updateMarker` (salvo com `mapLayout`).
- [ ] **Step 2:** `npm run lint && npm run build`.
- [ ] **Step 3:** No app: abrir montagem, mover nobreak para a bandeja do switch, trocar 8U → 6U, ver veredito mudar; recarregar a página e conferir que a arrumação voltou igual. Temas claro e escuro.
- [ ] **Step 4: Commit** `Mapa: janela de montagem do rack em 3D com lista editável`

### Task 7: Janela de montagem — quadro

**Files:**
- Modify: `web/src/components/map/EnclosureDialog.jsx`, `web/src/components/map/EnclosureView3D.jsx`
- Create: `web/src/components/map/PanelLayoutList.jsx`

**Interfaces:**
- Consumes: `checkPanel`, `autoPanelLayout` (Task 4), `EnclosureDialog`/`EnclosureView3D` (Task 6).
- Produces:
  - `EnclosureView3D` com `kind === 'panel'`: caixa, chapa (cor de chapa como na imagem aprovada, via token/primitiva documentada), eletrocalhas de 50 mm (moldura e entre faixas), itens na chapa, baterias no piso, réguas `side` nas paredes laterais.
  - `PanelLayoutList({ layout, units, enclosure, onChange })` — faixas (cada uma com largura ocupada/útil), piso separado; mover item entre faixas, reordenar na faixa, "Nova faixa", faixa vazia removível; `edited: true`.

- [ ] **Step 1:** Implementar. **Step 2:** `npm run lint && npm run build`.
- [ ] **Step 3:** No app: orçamento com Quadro de comando contendo os itens da imagem aprovada → 3 faixas, baterias no piso, veredito "✓ cabe"; mover um item para nova faixa; trocar o quadro por um menor e ver "✗". Temas claro e escuro.
- [ ] **Step 4: Commit** `Mapa: janela de montagem do quadro de comando em 3D com faixas editáveis`
