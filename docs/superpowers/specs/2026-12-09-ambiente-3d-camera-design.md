# Ambiente 3D da câmera (substitui a comparação do "Simular visão")

Referência visual: `hubintelbras.png` (print do Ambiente 3D da Intelbras, enviado pelo usuário). Segue o
layout dele, com tokens e componentes do Trade UI (sem copiar cores, marca ou assets da Intelbras).

## Por quê

O consultor precisa provar ao cliente, no cenário real, se a câmera reconhece rosto e placa, e trocar a
câmera do orçamento conforme esse teste. A comparação lado a lado (cliente × alternativa) confundia e
sai. Fica uma câmera por vez, e o seletor troca o produto do orçamento.

## O que muda

Botão "Simular visão" no popup da câmera (mapa e planta) abre uma janela quase em tela cheia:

```
┌ Ambiente 3D ─────────────────────────────────────────┐┌ Câmera e imagem ─────────────┐
│ palco 3D (vista livre, arrasta pra girar, roda=zoom)  ││ Modelo [▾ câmeras cadastradas]│
│  poste + câmera + cone; chão pintado pelas faixas IEC ││ Resolução · Lente (do nome)   │
│        ┌ Visão da câmera ──────────┐                  ││ HFOV · VFOV                   │
│        │ o que a câmera grava      │                  ││ Pessoa px/m · Veículo px/m    │
│        └───────────────────────────┘                  │├ Instalação ──────────────────┤
│ [Rosto 29 px · faixa]   [Placa 95 px · faixa]         ││ Altura  ──●──   Tilt ──●──    │
└───────────────────────────────────────────────────────┘│ Direção ──●──  Distância ──●──│
                                                          └──────────────────────────────┘
```

- **Modelo da câmera:** lista as câmeras cadastradas (produtos das categorias com cobertura
  "camera"), começando na do item. Escolher outra **troca o produto no orçamento** só para esta câmera:
  item com quantidade 1 troca o título; item com quantidade > 1 perde 1 unidade e a câmera passa para um
  item novo (ou soma num item que já tenha esse produto). Resolução e lente vêm do nome; o que o nome
  não trouxer aparece como campo editável (regra já existente).
- **Instalação:** altura, tilt, direção e distância até o ponto crítico, em controles deslizantes, gravados
  na câmera. Tilt começa no automático (mira o rosto) até o consultor mexer. Direção é a mesma do mapa
  (girar aqui gira o cone no mapa).
- **Palco 3D:** vista livre com órbita, pessoa e carro (modelos CC0 já baixados) na distância do ponto
  crítico, poste e câmera, cone translúcido e o chão coberto pintado com as faixas IEC 62676-4 (as mesmas
  cores do cone do mapa).
- **Visão da câmera:** quadro sobreposto com o que a câmera grava (tilt e direção incluídos).
- **Rosto e placa:** os cartões pixelados que já existem, com px e faixa IEC.

## Fora

Comparação lado a lado (removida), régua/medidor, mover os bonecos arrastando no 3D (a distância é pelo
controle), DFOV, ficha de datasheet (material, tipo de lente).

## Calls meus (corrija se discordar)

- Troca de modelo com quantidade > 1 separa só esta câmera (não troca as N do item).
- Orçamento fechado (somente leitura): seletor e controles desabilitados, a simulação continua visível.
- Tilt manual só muda o 3D e o cone; o px no rosto/placa continua pela distância real até o alvo.
