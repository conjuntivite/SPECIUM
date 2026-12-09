const test = require('node:test');
const assert = require('node:assert/strict');
const { validateProductRequest } = require('../lib/validators');

const base = { category: 'Switch', brand: 'Intelbras', model: 'SF 800' };

test('dimensions: ficha válida volta com números', () => {
  const { dimensions } = validateProductRequest({ ...base, dimensions: { width: '158', height: 27, depth: 100, mount: 'shelf' } });
  assert.deepEqual(dimensions, { width: 158, height: 27, depth: 100, mount: 'shelf' });
});

test('dimensions: trilho 19" aceita U; fixação/faixa inválida = erro', () => {
  assert.equal(validateProductRequest({ ...base, dimensions: { width: 440, height: 44, depth: 200, mount: 'rail19', units: 1 } }).dimensions.units, 1);
  assert.throws(() => validateProductRequest({ ...base, dimensions: { width: 1, height: 1, depth: 1, mount: 'xyz' } }), /fixação/i);
  assert.throws(() => validateProductRequest({ ...base, dimensions: { width: 0, height: 1, depth: 1, mount: 'shelf' } }));
  assert.throws(() => validateProductRequest({ ...base, dimensions: { width: 5000, height: 1, depth: 1, mount: 'shelf' } }));
  assert.throws(() => validateProductRequest({ ...base, dimensions: { width: 440, height: 44, depth: 200, mount: 'rail19', units: 0 } }));
});

test('dimensions: null apaga, ausente não mexe', () => {
  assert.equal(validateProductRequest({ ...base, dimensions: null }).dimensions, null);
  assert.equal('dimensions' in validateProductRequest(base), false);
});

test('enclosure: rack e quadro válidos; incompleto ou tipo desconhecido = erro', () => {
  assert.deepEqual(validateProductRequest({ ...base, enclosure: { kind: 'rack', units: 8, depth: 450 } }).enclosure, { kind: 'rack', units: 8, depth: 450 });
  assert.deepEqual(validateProductRequest({ ...base, enclosure: { kind: 'panel', width: 500, height: 700, depth: 200 } }).enclosure, { kind: 'panel', width: 500, height: 700, depth: 200 });
  assert.throws(() => validateProductRequest({ ...base, enclosure: { kind: 'panel', width: 500, depth: 200 } }));
  assert.throws(() => validateProductRequest({ ...base, enclosure: { kind: 'x' } }));
  assert.equal(validateProductRequest({ ...base, enclosure: null }).enclosure, null);
  assert.equal('enclosure' in validateProductRequest(base), false);
});
