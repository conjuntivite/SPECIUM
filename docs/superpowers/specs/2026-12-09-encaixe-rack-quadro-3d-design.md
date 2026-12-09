# Encaixe de equipamentos em Rack e Quadro de comando (3D) — design

Data: 2026-12-09

## Intenção

Depois de montar o orçamento, o consultor precisa saber **qual caixa comporta os equipamentos** e **como eles ficam arrumados dentro dela**. Hoje isso é decidido de cabeça (e às vezes erra: equipamento fundo demais, U a menos). A ideia é aproveitar o three.js que já existe no simulador de câmera para mostrar os equipamentos com as dimensões reais dentro da caixa, com o sistema escolhendo a menor caixa que serve e o consultor podendo trocar a caixa e reorganizar.

Existem **dois tipos de caixa**, com regras de encaixe diferentes:

1. **Rack (CFTV)** — caixa preta de parede com porta, escolhida por **U** (5U, 6U, 8U…). Leva DVR/NVR, switch, nobreak, régua, organizador. Validado com o usuário pela imagem de referência (vista frontal + lateral, resumo "7 de 8U · item mais fundo 340 mm ≤ 450 mm ✓ cabe").
2. **Quadro de comando (controle de acesso)** — caixa metálica com chapa de montagem laranja no fundo, escolhida por **medidas em mm**. Padrão da empresa = foto "CAIXA U": canaletas formando moldura (verticais nas laterais, horizontais dividindo a chapa em faixas), equipamentos parafusados na chapa entre canaletas (placas de fonte, módulos, fontes, controladoras, trilho DIN com relés), baterias enfileiradas no piso, réguas nas paredes laterais.

## Objetivos

- Cadastro de produto ganha **ficha de dimensões** (L × A × P em mm) e **tipo de fixação**.
- Cadastro de Rack/Quadro ganha **ficha da caixa** (U ou mm internos, profundidade útil).
- No mapa, o marcador de um Rack/Quadro mostra a caixa escolhida e a ocupação; botão abre janela com 3D + lista.
- O sistema **escolhe sozinho a menor caixa cadastrada** que comporta os itens que estão dentro dela no orçamento, e propõe uma arrumação.
- O consultor pode **trocar a caixa** (atualiza o orçamento, como a troca de câmera) e **reorganizar os equipamentos** pela lista ao lado do 3D (caminho 1). A arrumação fica salva no marcador.

## Fora de escopo (por agora)

- Arrastar equipamentos direto no 3D (caminho 2) — pode vir depois por cima deste.
- Modelos 3D realistas por produto (.glb). Equipamento é caixa com as medidas reais e o nome na frente.
- Cálculo de ventilação/calor, peso, consumo elétrico.
- Desenho dos cabos dentro da caixa.

## Anti-objetivos

- Dizer "cabe" quando não cabe. Se falta dimensão de algum item, o sistema **não pode** aprovar a caixa em silêncio: mostra "sem medida" no item e o veredito fica "incompleto".
- Arrumação do consultor ser sobrescrita pela automática. Depois que ele mexe, o sistema só recalcula o veredito; não reordena.

## Como funciona hoje (o que se reaproveita)

- **Containers no orçamento**: itens têm `containerId` (`web/src/hooks/useBudget.js`); categoria com `canBeContainer` vira container. Os filhos do Rack/Quadro no orçamento são a lista do que precisa caber.
- **Ficha no produto**: produto tem campo opcional `camera` validado em `lib/validators.js` (`validateCameraSpec`) e editado em `ProductFormDialog`. `useBudget` monta `Map(productTitle → camera)` (linha ~122) e o mapa usa isso. A ficha de dimensões segue o mesmo caminho.
- **Mapa**: marcador guarda dados próprios (direção/alcance da câmera) em `mapLayout.markers[]`, salvo com o orçamento. A arrumação da caixa vai no marcador do mesmo jeito.
- **Troca de produto no mapa**: `onSwapItemProduct` (usado em `CoverageFields`/`CameraSimulationDialog`) troca o título do item no orçamento. A troca de caixa usa o mesmo.
- **3D**: `CameraView3D.jsx` carrega three.js sob demanda e lê cores do tema (Trade UI) via CSS vars. A janela do rack segue o mesmo padrão (Dialog + canvas three + tokens).

## Abordagens consideradas (reorganização)

1. **Lista ao lado do 3D** — lista ordenada (U a U no rack; faixa a faixa no quadro), arrastar linhas/mover itens; 3D acompanha. **Escolhida**: preciso, simples, testável; não impede o caminho 2 depois.
2. Arrastar direto no 3D — mais impressionante, mas impreciso com câmera orbitando e bem mais trabalhoso. Adiado.
3. Vista frontal 2D clicável + 3D só para ver — intuitivo, mas duas representações para manter em sincronia. Descartado.

## Dados

### Produto — ficha de dimensões (campo `dimensions`)

```
dimensions: {
  width: mm, height: mm, depth: mm,        // obrigatórios quando a ficha existe
  mount: 'rail19' | 'shelf' | 'plate' | 'floor' | 'side',
  units?: inteiro                           // só rail19: U que ocupa (ex.: switch 1U); se ausente, ceil(height / 44.45)
}
```

- `rail19` — vai nos trilhos 19" do rack (switch de rack, patch panel, organizador, régua de rack).
- `shelf` — vai em bandeja no rack (DVR, switch de mesa, nobreak).
- `plate` — parafusado na chapa do quadro (placas, fontes, controladoras, módulos de trilho DIN — o trilho DIN é tratado como item `plate` comum, com a largura somada dos módulos; *decisão do construtor*).
- `floor` — no piso do quadro (bateria, nobreak de quadro).
- `side` — parede lateral do quadro (régua). Não ocupa chapa; só aparece no 3D.

Um produto pode ir em rack ou quadro dependendo do caso; o `mount` é o padrão, e no rack `plate` é tratado como `shelf`, no quadro `shelf`/`rail19` são tratados como `plate`. *(decisão do construtor — evita duplicar ficha.)*

### Medidas padrão (quando o produto não tem ficha)

Pedido do usuário: usar medidas médias de mercado para equipamentos parecidos, para o encaixe funcionar antes de cada produto ter ficha.

- Tabela estática `web/src/lib/dimensionDefaults.js`, consultada pelo **título do item** (mesmo padrão de `resolutionFromTitle` em `lib/coverage.js`): regra por tipo + porte extraído do título. Exemplos de faixas: switch 5/8 portas (mesa) · 16 portas · 24 portas (19" 1U); DVR/NVR 4–8 canais · 16 canais · 32 canais; nobreak Intelbras 600–1500 VA; fonte 12V (colmeia e de tomada); placa de fonte; controladora de acesso; módulo/relé DIN; bateria 12V 7Ah / 18Ah; régua; organizador; patch panel 24p.
- **Os valores serão definidos pelo usuário depois da implementação**, analisando os equipamentos reais. A implementação entrega só o mecanismo (regras por título + ordem de prioridade + selo) com poucos valores provisórios, marcados no código como provisórios, só para o recurso ser testável.
- Ordem: ficha do produto > medida padrão pelo título > "sem medida".
- Item com medida padrão aparece na lista com o selo **"estimada"**; veredito vira "✓ cabe (medidas estimadas em N itens)". Sem medida nenhuma continua bloqueando o "cabe" (anti-objetivo mantido).

### Caixa — ficha (campo `enclosure` no produto da categoria Rack / Quadro de comando)

```
Rack:   enclosure: { kind: 'rack',  units: 8, depth: 450, width?: 482 }
Quadro: enclosure: { kind: 'panel', width: 500, height: 700, depth: 200 }   // medidas internas úteis da chapa / profundidade até a porta
```

Quem é caixa: o item container do orçamento cujo produto tem `enclosure`. As candidatas para a escolha automática são todos os produtos com `enclosure.kind` igual ao da caixa atual. *(construtor: não depende do nome da categoria.)*

### Marcador no mapa — arrumação (`marker.enclosureLayout`)

```
Rack:   { slots: [ { unit, itemIds: [itemId, ...] } ... ], edited: bool }   // unit = U inicial (1 = topo); rail19 = 1 item, bandeja = 1+ itens lado a lado
Quadro: { rows:  [ [itemId, ...], ... ], floor: [itemId, ...], edited: bool }   // faixas de cima para baixo
```

Quantidade > 1 de um mesmo filho gera várias entradas com o mesmo `itemId` (uma por unidade).

## Regras de encaixe

### Rack (U)

- U = 44,45 mm.
- `rail19`: ocupa `units` U.
- `shelf`: **vários itens por bandeja, lado a lado** (confirmado: ex. nobreak + switch pequeno). Largura útil da bandeja = `enclosure.width` interna (padrão 430 mm quando não cadastrada *(construtor)*), com 10 mm entre itens. A bandeja ocupa `ceil((maior altura da bandeja + 8 mm de espessura) / 44,45)` U, mínimo 1 *(construtor: espessura)*.
- **Folga obrigatória de 1U livre** (confirmado). Um rack só "cabe" se sobrar pelo menos 1U.
- Profundidade: cada item `depth ≤ enclosure.depth` (medido do trilho frontal para o fundo — validado pela vista lateral aprovada).
- **Escolha automática**: menor `units` entre os racks cadastrados em que U usados + 1 ≤ units e todos os itens dentro da profundidade; empate → menor profundidade.
- **Arrumação automática**: itens `rail19` em ordem fixa de cima para baixo (régua, switch/patch panel, organizador); itens `shelf` agrupados em bandejas por first-fit decreasing na largura (mais altos primeiro), bandeja com nobreak por último (mais pesado embaixo). U livres ficam no fim (embaixo). *(construtor: ordem por categoria; o consultor corrige na lista.)*
- Veredito: "X de N U (1U de folga) · item mais fundo D mm ≤ P mm ✓ cabe" / "✗ não cabe: faltam K U" / "✗ <item> com D mm > P mm".

### Quadro (mm)

- Rack não tem canaleta nem eletrocalha (confirmado); elas só existem no quadro, fixadas na chapa do fundo.
- Eletrocalha/canaleta horizontal e vertical: altura/largura **50 mm** (constante; `shortcut:` comentário no código — virar campo da caixa se aparecerem quadros com eletrocalha diferente). Confirmado pelo usuário.
- Quadro **sem folga automática** (a folga de 1U foi confirmada só para o rack). *(construtor)*
- Largura útil da faixa = `enclosure.width − 2 × 50`.
- Faixas empilhadas de cima para baixo: canaleta, faixa, canaleta, faixa, …, canaleta. Altura da faixa = maior item `plate` nela. Itens da faixa lado a lado, com **folga de 10 mm** entre eles *(construtor)*.
- Piso: itens `floor` lado a lado; soma das larguras ≤ `enclosure.width`; altura do piso = maior item `floor`, descontada da altura útil da chapa.
- Profundidade: cada item `depth ≤ enclosure.depth`.
- Cabe quando: soma (canaletas + faixas + piso) ≤ `enclosure.height` e nenhuma faixa passa da largura útil e todos dentro da profundidade.
- **Escolha automática**: menor área (width × height) entre os quadros cadastrados em que a arrumação automática cabe; empate → menor profundidade.
- **Arrumação automática**: itens `plate` ordenados por altura decrescente, colocados em faixas por "primeira faixa onde cabe na largura" (shelf packing / first-fit decreasing).
- Veredito: "Altura usada A de H mm · faixa mais cheia L de W mm · mais fundo D ≤ P mm ✓".

As duas regras ficam num módulo puro (`web/src/lib/enclosureFit.js`), sem React/three, com testes.

## Interface

- **Cadastro de produto** (`ProductFormDialog`): seção "Dimensões" (L, A, P em mm, tipo de fixação, U para trilho 19"). Para produtos de categoria Rack/Quadro: seção "Caixa" (U + profundidade, ou L × A × P internos). Lista de produtos mostra resumo como já faz com câmera.
- **Mapa** — balão do marcador do Rack/Quadro: linha de resumo ("Rack 8U · 7/8U ✓" / "Quadro 500×700 · ✓") e botão "Ver montagem 3D".
- **Janela** (padrão do `CameraSimulationDialog`):
  - esquerda: 3D (three, OrbitControls), caixa com porta aberta, itens como caixas com as medidas reais e o nome na frente; rack com trilhos e numeração de U; quadro com chapa, canaletas, piso e réguas laterais.
  - direita: seletor da caixa (racks/quadros cadastrados que cabem primeiro, os que não cabem marcados) + lista editável:
    - Rack: linhas U1…UN; arrastar item para outro U ou para uma bandeja existente (lado a lado); U vazio visível.
    - Quadro: faixas com seus itens; mover item entre faixas / reordenar na faixa; "nova faixa"; piso separado.
  - rodapé: veredito; "Refazer arrumação automática".
- Trocar a caixa chama `onSwapItemProduct` (atualiza o orçamento). Se o consultor já editou a arrumação, troca mantém a ordem e só recalcula o veredito.
- Trade UI: tokens nas cores do 3D e da lista, temas claro e escuro, botões só de ícone com `aria-label`.

## Casos de borda

- Item filho sem ficha de dimensões → usa a medida padrão pelo título (selo "estimada"). Se nem a tabela reconhece o título → aparece na lista como "sem medida", não entra no 3D, veredito "incompleto — cadastre as medidas de: …".
- Nenhuma caixa cadastrada comporta → mostra a maior com "✗ não cabe" e o motivo.
- Item adicionado/removido do container no orçamento depois da arrumação editada → item novo entra no primeiro espaço livre (U ou faixa); removido some da arrumação.
- Rack/Quadro sem filhos → balão mostra "vazio", sem escolha automática.
- Mais de um marcador do mesmo item container (quantidade > 1) → todos compartilham os mesmos filhos; arrumação é por marcador. *(construtor: simplificação aceitável.)*

## Ordem de entrega

1. Ficha de dimensões + ficha de caixa no cadastro (backend validação + formulário) e tabela de medidas padrão (mecanismo + valores provisórios + testes da busca por título).
2. `enclosureFit.js` — regras do rack, com testes.
3. Janela do rack (3D + lista + troca) no mapa.
4. Regras do quadro + testes.
5. Janela do quadro reaproveitando a do rack.

## Deixado para o construtor

Estrutura interna dos componentes, biblioteca/abordagem de arrastar na lista (preferir HTML5 drag ou setas ↑↓ sem dependência nova), visual exato do 3D dentro dos tokens Trade UI, valores marcados como *(construtor)* acima.
