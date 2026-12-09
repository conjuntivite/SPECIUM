const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCameraRows, planCameraImport } = require('../lib/cameraCatalog');

const ROWS = `# comentário
4570017|VIP 3430 B IA|4|1/2.9|3.6|78|F|1|0
4564215|VIP 3240 D Z G3|2|1/2.8|2.8a12mm|102.9-34.3|Motorizada|1|0
1950404|VIP 91210 F IA FT|12|1/1.7|1.85||F|1|0
4570036|VIPW 1220 D FC+|2|1/3|2.8|98|F|1|0
4570034|VIPW 1220 D FC|2|1/3|2.8|98|F|1|0
4564216|VIP 3830 B|8|1/2.7|2.8|87|F|0|1`;

test('parseCameraRows: MP vira largura em px, varifocal usa a ponta aberta, ângulo vazio = null', () => {
  const rows = parseCameraRows(ROWS);
  assert.equal(rows.length, 6);
  assert.deepEqual(rows[0], { code: '4570017', model: 'VIP 3430 B IA', inLine: true, camera: { resolution: 2560, angle: 78, focal: 3.6, sensor: '1/2.9' } });
  assert.deepEqual(rows[1].camera, { resolution: 1920, angle: 102.9, focal: 2.8, sensor: '1/2.8' });
  assert.equal(rows[2].camera.angle, null);
  assert.equal(rows[2].camera.resolution, 4619); // 12 MP em 16:9
  assert.equal(rows[5].inLine, false);
});

test('planCameraImport: produto cadastrado recebe a ficha do modelo mais longo que cabe no nome; modelo em linha que falta vira produto novo', () => {
  const rows = parseCameraRows(ROWS);
  const existing = [
    { id: 'a', category: 'Câmera IP PoE', brand: 'Intelbras', model: 'CAMERA BULLET VIP 3430B IA 4 MP LENTE FIXA 3,6MM' },
    { id: 'b', category: 'Câmera IP', brand: 'Genérico', model: 'CAMERA WIFI VIPW 1220 D FC+ BRANCA' },
    { id: 'c', category: 'Cabo', brand: 'Intelbras', model: 'VIP 3830 B' }, // categoria que não é câmera: ignora
  ];
  const plan = planCameraImport(rows, existing, new Set(['Câmera IP PoE', 'Câmera IP']));
  assert.deepEqual(plan.update.map((u) => [u.id, u.model]), [['a', 'VIP 3430 B IA'], ['b', 'VIPW 1220 D FC+']]);
  assert.deepEqual(plan.create.map((c) => [c.category, c.brand, c.model]), [
    ['Câmera IP PoE', 'Intelbras', 'VIP 3240 D Z G3'],
    ['Câmera IP PoE', 'Intelbras', 'VIP 91210 F IA FT'],
    ['Câmera IP', 'Intelbras', 'VIPW 1220 D FC'],
  ]); // fora de linha (VIP 3830 B) não entra como produto novo
  assert.deepEqual(plan.create[0].camera, rows[1].camera);
});

test('applyCameraPlan: grava a ficha no produto existente e cria os novos; listProducts devolve `camera`', async (t) => {
  const db = require('../db');
  const { MongoClient } = require('mongodb');
  const client = await MongoClient.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017');
  const products = client.db(process.env.MONGODB_DB || 'comprador_inviolavel').collection('products');
  const tag = `__teste__cam-${Date.now()}`;
  t.after(async () => { await products.deleteMany({ model: { $regex: tag } }); await client.close(); await db.closeDb(); });
  const existing = await db.createProduct({ category: 'Câmera IP PoE', brand: 'Intelbras', model: `${tag} antigo` });
  const camera = { resolution: 2560, angle: 78, focal: 3.6, sensor: '1/2.9' };
  const result = await db.applyCameraPlan({
    update: [{ id: existing.id, model: 'VIP 3430 B IA', camera }],
    create: [{ category: 'Câmera IP PoE', brand: 'Intelbras', model: `${tag} novo`, camera }],
  });
  assert.deepEqual(result, { updated: 1, created: 1 });
  const mine = (await db.listProducts()).filter((p) => p.model.includes(tag));
  assert.deepEqual(mine.map((p) => [p.model, p.camera]), [[`${tag} antigo`, camera], [`${tag} novo`, camera]]);
});

test('parseCameraRows: resolução exata "LxA" e categoria por linha (datasheets Hikvision)', () => {
  const [row] = parseCameraRows('|DS-2CE16D0T-LPFS (3,6 mm)|1920x1080||3.6|78|F|1|0|Câmera Analógica');
  assert.deepEqual(row, { code: '', model: 'DS-2CE16D0T-LPFS (3,6 mm)', inLine: true, category: 'Câmera Analógica', camera: { resolution: 1920, angle: 78, focal: 3.6, sensor: null } });
});

test('planCameraImport: variantes de lente — o produto pega a da lente do nome; sem lente no nome, a mais aberta; produto novo por variante', () => {
  const rows = parseCameraRows([
    '|DS-2CD1021G2-LIU (2,8 mm)|1920x1080|1/2.9|2.8|101|F|1|0|Câmera IP PoE',
    '|DS-2CD1021G2-LIU (4 mm)|1920x1080|1/2.9|4|80|F|1|0|Câmera IP PoE',
  ].join('\n'));
  const existing = [
    { id: 'a', category: 'Câmera IP PoE', brand: 'Hikvision', model: 'CAMERA IP DS-2CD1021G2-LIU 4MM BULLET' },
    { id: 'b', category: 'Câmera IP PoE', brand: 'Hikvision', model: 'DS-2CD1021G2-LIU' },
  ];
  const plan = planCameraImport(rows, existing, new Set(['Câmera IP PoE']), 'Hikvision');
  assert.deepEqual(plan.update.map((u) => [u.id, u.model]), [['a', 'DS-2CD1021G2-LIU (4 mm)'], ['b', 'DS-2CD1021G2-LIU (2,8 mm)']]);
  assert.deepEqual(plan.create, []); // as duas variantes já estão cobertas
  const fresh = planCameraImport(rows, [], new Set(['Câmera IP PoE']), 'Hikvision');
  assert.deepEqual(fresh.create.map((c) => [c.category, c.brand, c.model]), [
    ['Câmera IP PoE', 'Hikvision', 'DS-2CD1021G2-LIU (2,8 mm)'], ['Câmera IP PoE', 'Hikvision', 'DS-2CD1021G2-LIU (4 mm)'],
  ]);
});
