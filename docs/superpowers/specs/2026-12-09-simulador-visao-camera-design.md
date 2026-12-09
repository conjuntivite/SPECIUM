# Simulador de visão da câmera (rosto, placa e vista 3D)

## Por que

O consultor precisa **provar ao cliente** que a câmera que ele quer não vai reconhecer rosto ou placa no
ponto onde vai ser instalada, e **escolher a câmera certa** para o cenário. A prova é visual: o rosto e a
placa pixelados como a câmera do cliente os veria, lado a lado com a alternativa que o consultor recomenda.
Inspiração: o "Cálculo de Lentes" do Hub de Soluções da Intelbras (ambiente 3D + prévias de rosto/placa).

## Objetivos

- Botão **"Simular visão"** no popup da câmera (mapa e planta baixa — os dois usam `CoverageFields`).
- Janela (`Dialog` da casa) com duas colunas: **câmera do cliente** (valores do marker) × **alternativa** (editável).
- Cada coluna: vista 3D fixa pelo ponto de vista da câmera, prévia pixelada do rosto e da placa, px no alvo e
  o rótulo da faixa IEC 62676-4:2025 (`DENSITY_BANDS`, as mesmas do mapa).
- Botão **"Usar esta na câmera"** na alternativa: grava resolução, sensor e ângulo no marker.

## Não-objetivos

- Órbita/navegação livre na cena 3D, modelos 3D realistas, iluminação/compressão/movimento/foco.
- Catálogo de modelos de câmera por datasheet.
- Exportar a comparação para PDF/proposta (o consultor mostra na tela; pode virar pedido depois).

## Anti-objetivos

- Números que divergem do cone do mapa: a simulação usa as mesmas fórmulas de `web/src/lib/coverage.js`.
- Pesar o carregamento do sistema: o three.js só carrega quando a janela abre (`import()` dinâmico).
- Copiar imagens, modelos ou textos da ferramenta da Intelbras.

## Abordagens consideradas

- **A. Só prévias 2D de rosto/placa + comparação** — barata (~1 dia), sem dependência nova.
- **B. A + vista 3D simplificada (escolhida pelo usuário)** — mais convincente para o cliente; adiciona three.js.
- **C. Clone do ambiente 3D com órbita** — semanas, não prova mais que a comparação. Descartada.
- Iframe/link para a ferramenta Intelbras — descartado: exige login e não conversa com a planta/orçamento.

## Decisões

Do usuário:
- Caminho B.
- Foto do rosto: de **domínio público** (fonte e licença registradas junto do arquivo).

Minhas (o usuário pode corrigir):
- **Dados novos no marker** (opcionais, mesmo padrão de `coverageOf`): `height` (altura de instalação,
  padrão 3 m, limite 1–30 m) e `targetDistance` (distância horizontal até o ponto crítico, padrão 6 m,
  limite 1–200 m). Editáveis na janela; a coluna do cliente grava no marker, a alternativa não.
- **Tilt automático**: a câmera mira o rosto (1,6 m do chão) na distância-alvo. Sem campo de tilt.
- **Geometria** (funções puras novas em `coverage.js`, com teste):
  - Distância real até o alvo = hipotenusa (distância horizontal, altura da câmera − altura do alvo);
    rosto a 1,6 m, placa a 0,5 m.
  - px/m no alvo = `pixelDensity(resolução, ângulo, distância real)` (já existe).
  - Rosto = 0,16 m de largura → px no rosto = px/m × 0,16. Placa Mercosul = 0,40 m → px/m × 0,40.
  - Ângulo vertical a partir do horizontal assumindo imagem 16:9: `2·atan(tan(H/2)·9/16)`.
  - Rótulo = primeira faixa de `DENSITY_BANDS` com ppm ≤ px/m no alvo; abaixo de 20 px/m: "Abaixo de Visão geral".
- **Prévia pixelada**: desenha a imagem num canvas com a largura em px calculada (mín. 1 px) e amplia com
  `imageSmoothingEnabled = false` (`image-rendering: pixelated`).
- **Placa**: desenhada em canvas no código (fundo branco, faixa azul, texto genérico "BRA2E19").
- **Vista 3D** (three.js, `WebGLRenderer` num canvas 16:9 ~480×270): `PerspectiveCamera` com fov = ângulo
  vertical, na altura da câmera olhando para (0, 1,6, −distância); chão com grade de 1 m; pessoa (cápsula +
  esfera, 1,75 m) 0,5 m à esquerda do eixo e carro (caixas, 4,2×1,8×1,5 m, placa na frente) 1,5 m à
  direita, ambos na distância-alvo. Cores dos tokens resolvidos do tema (`tokens.ts`), funciona nos dois temas.
- **Alternativa** começa com os valores da câmera; campos: resolução (`RESOLUTIONS`), sensor (`SENSORS`),
  focal (mm). Altura e distância são comuns às duas colunas (mesmo cenário).
- **Asset do rosto**: `web/public/simulation/face.jpg` + `web/public/simulation/README.md` com fonte e licença.
- UI segue o Trade UI (tokens semânticos, `radius-xl` nos cards, `tabular-nums` nos números, dois temas).

## Restrições

- Front em React 19 + Vite 8, Leaflet; o popup do Leaflet é sempre branco (por isso o botão abre um `Dialog` fora dele).
- Testes: `node --test` na raiz importando `web/src/lib/coverage.js` (ESM puro).

## Fica com quem constrói

- Layout fino da janela no mobile (coluna única empilhada é aceitável).
- Escolha da foto de domínio público (rosto frontal, fundo neutro, ≥ 256 px de largura).
