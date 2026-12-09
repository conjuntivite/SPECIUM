const test = require('node:test');
const assert = require('node:assert/strict');

// Regras de encaixe são ESM do front, sem React/three — import dinâmico como em coverage.test.js.
const load = () => import('../web/src/lib/enclosureFit.js');
const loadDefaults = () => import('../web/src/lib/dimensionDefaults.js');

test('defaultDimensionsFor: reconhece o tipo e o porte pelo título', async () => {
  const { defaultDimensionsFor } = await loadDefaults();
  assert.equal(defaultDimensionsFor('Switch Intelbras SF 800 8 portas').mount, 'shelf');
  const sw24 = defaultDimensionsFor('Switch 24 portas');
  assert.equal(sw24.mount, 'rail19');
  assert.equal(sw24.units, 1);
  assert.ok(defaultDimensionsFor('DVR 16 canais'));
  assert.equal(defaultDimensionsFor('Bateria 12V 7Ah').mount, 'floor');
  assert.equal(defaultDimensionsFor('Cabo CAT6'), null);
});

test('resolveUnits: quantidade vira uma unidade por peça, com medida estimada', async () => {
  const { resolveUnits } = await load();
  const units = resolveUnits([{ id: 5, title: 'Nobreak X', quantity: 2 }], new Map());
  assert.deepEqual(units.map((u) => u.key), ['5:0', '5:1']);
  assert.ok(units.every((u) => u.estimated && u.dims && u.itemId === 5));
});

test('resolveUnits: ficha do produto vence a medida padrão; título desconhecido fica sem medida', async () => {
  const { resolveUnits } = await load();
  const ficha = { width: 100, height: 50, depth: 80, mount: 'shelf' };
  const [own] = resolveUnits([{ id: 1, title: 'Nobreak X', quantity: 1 }], new Map([['Nobreak X', ficha]]));
  assert.equal(own.estimated, false);
  assert.deepEqual(own.dims, ficha);
  const [unknown] = resolveUnits([{ id: 2, title: 'Coisa misteriosa', quantity: 1 }], new Map());
  assert.equal(unknown.dims, null);
});

test('syncLayout (rack): some quem saiu, entra quem chegou no primeiro U livre, resto intacto', async () => {
  const { syncLayout } = await load();
  const dims = { width: 400, height: 40, depth: 100, mount: 'rail19', units: 1 };
  const units = ['1:0', '3:0', '4:0'].map((key) => ({ key, itemId: Number(key[0]), title: key, dims, estimated: false }));
  const layout = { slots: [{ unit: 3, keys: ['3:0'] }, { unit: 1, keys: ['1:0'] }, { unit: 2, keys: ['2:0'] }], edited: true };
  const next = syncLayout(layout, units, 'rack');
  assert.equal(next.edited, true);
  assert.deepEqual(next.slots.slice(0, 2), [{ unit: 3, keys: ['3:0'] }, { unit: 1, keys: ['1:0'] }]);
  assert.deepEqual(next.slots[2], { unit: 2, keys: ['4:0'] });
});

test('syncLayout (quadro): novo item de piso vai pro piso, outro vai pra última faixa', async () => {
  const { syncLayout } = await load();
  const plate = { width: 100, height: 100, depth: 50, mount: 'plate' };
  const floor = { width: 150, height: 94, depth: 65, mount: 'floor' };
  const units = [
    { key: '1:0', itemId: 1, title: 'a', dims: plate, estimated: false },
    { key: '2:0', itemId: 2, title: 'b', dims: plate, estimated: false },
    { key: '3:0', itemId: 3, title: 'bat', dims: floor, estimated: false },
  ];
  const next = syncLayout({ rows: [['1:0'], ['9:0']], floor: [], edited: true }, units, 'panel');
  assert.deepEqual(next.rows, [['1:0'], ['2:0']]);
  assert.deepEqual(next.floor, ['3:0']);
});
