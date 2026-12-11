const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/lib/containerOverlaps.js');
const OPTS = { originX: 16, footerHeight: 72 };
const node = (id, x, y, width, height, parentId) => ({ id: `item-${id}`, parentId: parentId ? `item-${parentId}` : undefined, position: { x, y }, measured: { width, height }, data: { item: { id } } });

test('abrir container ao lado de outro card empurra o vizinho; cards encostados de propósito noutro canto não mexem', async () => {
  const { resolveContainerOverlaps } = await load();
  const nodes = [
    node(9, 0, 0, 1100, 900), // quadro aberto
    node(11, 12, 70, 500, 300, 9), // DVR acabou de abrir: cresceu até cobrir o Mikrotik
    node(13, 266, 82, 220, 120, 9), // Mikrotik ao lado
    node(14, 600, 500, 220, 120, 9), // dois cards encostados (gap < 24) longe do DVR
    node(15, 600, 630, 220, 120, 9),
  ];
  const { positionUpdates } = resolveContainerOverlaps(nodes, 'item-11', OPTS);
  assert.deepEqual(positionUpdates, { 'item-13': { x: 266, y: 70 + 300 + 24 } });
});

test('o vizinho empurrado empurra em cadeia quem estava embaixo dele', async () => {
  const { resolveContainerOverlaps } = await load();
  const nodes = [
    node(1, 0, 0, 500, 300), // container aberto
    node(2, 266, 10, 220, 120), // coberto
    node(3, 266, 150, 220, 120), // embaixo do coberto
  ];
  const { positionUpdates } = resolveContainerOverlaps(nodes, 'item-1', OPTS);
  assert.deepEqual(positionUpdates['item-2'], { x: 266, y: 324 });
  assert.deepEqual(positionUpdates['item-3'], { x: 266, y: 324 + 120 + 24 });
});

test('container aninhado que passa do pai faz o pai crescer, e o pai crescido empurra os vizinhos dele', async () => {
  const { resolveContainerOverlaps } = await load();
  const nodes = [
    node(9, 0, 0, 600, 400), // quadro
    node(11, 12, 70, 500, 500, 9), // DVR aberto: vai até y=570 dentro do quadro
    node(20, 0, 450, 220, 120), // card solto logo abaixo do quadro
  ];
  const { positionUpdates, sizeUpdates } = resolveContainerOverlaps(nodes, 'item-11', OPTS);
  assert.deepEqual(sizeUpdates[9], { width: 600, height: 570 + 72 });
  assert.deepEqual(positionUpdates['item-20'], { x: 0, y: 570 + 72 + 24 });
});
