const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/lib/budgetItems.js');
const item = (id, title, quantity, extra = {}) => ({ id, title, quantity, icon: 'cam', containerId: null, averagePrice: 10, bestOffer: {}, ...extra });

test('swapProduct: item com 1 unidade troca o título e zera preço', async () => {
  const { swapProduct } = await load();
  const r = swapProduct([item(1, 'Cam A', 1)], 1, 'Cam B', 9);
  assert.equal(r.targetId, 1);
  assert.equal(r.created, null);
  assert.deepEqual(r.items, [{ ...item(1, 'Cam B', 1), averagePrice: null, bestOffer: null }]);
});

test('swapProduct: item com várias unidades separa só esta câmera num item novo', async () => {
  const { swapProduct } = await load();
  const r = swapProduct([item(1, 'Cam A', 4, { containerId: 7 })], 1, 'Cam B', 9);
  assert.equal(r.targetId, 9);
  assert.equal(r.items[0].quantity, 3);
  assert.deepEqual(r.created, { id: 9, title: 'Cam B', quantity: 1, icon: 'cam', containerId: 7, containerOpen: true, averagePrice: null, bestOffer: null });
  assert.deepEqual(r.items[1], r.created);
});

test('swapProduct: soma num item que já tem o produto no mesmo lugar; mesmo produto não muda nada', async () => {
  const { swapProduct } = await load();
  const items = [item(1, 'Cam A', 2), item(2, 'Cam B', 1)];
  const r = swapProduct(items, 1, 'Cam B', 9);
  assert.equal(r.targetId, 2);
  assert.equal(r.created, null);
  assert.deepEqual(r.items.map((i) => [i.id, i.quantity]), [[1, 1], [2, 2]]);
  const same = swapProduct(items, 1, 'Cam A', 9);
  assert.equal(same.items, items);
  assert.equal(same.targetId, 1);
});

test('itemCategory: usa a detectada; sem ela, o começo do título (categoria marca modelo)', async () => {
  const { itemCategory } = await load();
  const values = ['Câmera IP', 'Câmera IP PoE', 'NVR'];
  assert.equal(itemCategory('Câmera IP PoE Intelbras VIP 3430B', 'NVR', values), 'NVR');
  assert.equal(itemCategory('Câmera IP PoE Intelbras VIP 3430B', undefined, values), 'Câmera IP PoE'); // o mais longo vence
  assert.equal(itemCategory('Câmera IP', undefined, values), 'Câmera IP'); // item genérico: o título é a categoria
  assert.equal(itemCategory('Cabo UTP', undefined, values), null);
});

test('rebalanceLayout: marcador excedente do item antigo vai pro item novo, sem a lente salva', async () => {
  const { rebalanceLayout } = await load();
  const layout = { markers: [{ id: 'a', itemId: 1, angle: 30 }, { id: 'b', itemId: 1, angle: 40, resolution: 2560, sensor: '1/3"' }], lines: [] };
  const out = rebalanceLayout(layout, 1, 9, 1);
  assert.deepEqual(out.markers, [{ id: 'a', itemId: 1, angle: 30 }, { id: 'b', itemId: 9 }]);
  assert.deepEqual(out.lines, []);
  assert.equal(rebalanceLayout(layout, 1, 9, 2), layout);
  assert.deepEqual(rebalanceLayout({}, 1, 9, 0), {}); // vista vazia não quebra
});

test('dropItemFromLayout: remover o item apaga os marcadores dele e as linhas ligadas a eles', async () => {
  const { dropItemFromLayout } = await load();
  const layout = {
    markers: [{ id: 'a', itemId: 9 }, { id: 'b', itemId: 7 }, { id: 'c', itemId: 9 }],
    lines: [{ id: 'l1', fromId: 'a', toId: 'b' }, { id: 'l2', fromId: 'b', toId: 'b2' }],
    addressPoint: { lat: 1, lng: 2 },
  };
  const out = dropItemFromLayout(layout, 9);
  assert.deepEqual(out.markers, [{ id: 'b', itemId: 7 }]);
  assert.deepEqual(out.lines, [{ id: 'l2', fromId: 'b', toId: 'b2' }]);
  assert.deepEqual(out.addressPoint, { lat: 1, lng: 2 });
  assert.equal(dropItemFromLayout(layout, 99), layout); // item sem marcador: nada muda
  assert.deepEqual(dropItemFromLayout({}, 9), {}); // vista vazia não quebra
});

test('searchCatalog: texto que bate com o grupo traz o grupo inteiro; senão, só as categorias com o texto', async () => {
  const { searchCatalog } = await load();
  const cat = (label) => ({ value: label, label });
  const catalog = [
    { group: 'Controle de acesso e alarme', items: [cat('Controladora'), cat('Fonte 12V Colmeia')] },
    { group: 'Energia', items: [cat('Fonte 12V'), cat('Nobreak')] },
    { group: 'Câmeras', items: [cat('Câmera IP')] },
  ];
  assert.deepEqual(searchCatalog(catalog, 'controle de acesso'), [catalog[0]]);
  assert.deepEqual(searchCatalog(catalog, 'FONTE'), [
    { group: 'Controle de acesso e alarme', items: [cat('Fonte 12V Colmeia')] },
    { group: 'Energia', items: [cat('Fonte 12V')] },
  ]);
  assert.deepEqual(searchCatalog(catalog, 'camera'), [catalog[2]]); // sem acento
  assert.equal(searchCatalog(catalog, '  '), catalog); // vazio = tudo
  assert.deepEqual(searchCatalog(catalog, 'xyz'), []);
});

test('addContainerCopy: + num rack/quadro cria outra caixa vazia (card novo), não ×2', async () => {
  const { addContainerCopy, rebalanceLayout } = await load();
  const quadro = item(1, 'Quadro', 1, { containerOpen: false });
  const dentro = item(2, 'Fonte', 3, { containerId: 1 });
  const r = addContainerCopy([quadro, dentro], 1, 9);
  assert.deepEqual(r.created, { ...item(9, 'Quadro', 1), containerOpen: true });
  assert.deepEqual(r.items, [quadro, dentro, r.created]); // equipamentos ficam no quadro original
  assert.equal(addContainerCopy([quadro], 5, 9).created, null);
  // caso antigo "×2" reduzido para 1: o marcador sobrando vai para a caixa nova
  const layout = { markers: [{ id: 'a', itemId: 1 }, { id: 'b', itemId: 1 }] };
  assert.deepEqual(rebalanceLayout(layout, 1, 9, 1).markers.map((m) => m.itemId), [1, 9]);
});
