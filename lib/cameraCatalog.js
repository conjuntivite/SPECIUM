// Fichas de câmeras (datasheet) importadas de arquivo texto, uma câmera por linha:
//   codigo|modelo|MP|sensor|focal|ângulo H|lente|em linha|fora de linha
// ver data/cameras/*.txt e scripts/import-cameras.js.

// Largura em px por MP — a mesma tabela do front (web/src/lib/coverage.js, WIDTH_BY_MP); fora dela, 16:9.
const WIDTH_BY_MP = { 1: 1280, 2: 1920, 3: 2304, 4: 2560, 5: 2592, 6: 3072, 8: 3840 };
const widthOf = (mp) => WIDTH_BY_MP[mp] || Math.round(Math.sqrt((mp * 1e6 * 16) / 9));
const firstNumber = (text) => { const m = String(text).match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : null; };

function parseCameraRows(text) {
  return String(text).split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('#')).map((line) => {
    const [code, model, mp, sensor, focal, angle, , inLine] = line.split('|');
    const angles = (angle.match(/\d+(?:\.\d+)?/g) || []).map(Number);
    return {
      code,
      model: model.trim(),
      inLine: inLine === '1',
      camera: {
        resolution: widthOf(Number(mp)),
        angle: angles.length ? Math.max(...angles) : null, // varifocal/motorizada: ponta grande-angular
        focal: firstNumber(focal.replace(/^[^\d]*:/, '')),
        sensor: sensor || null,
      },
    };
  });
}

const compact = (text) => String(text).toUpperCase().replace(/[^A-Z0-9+]/g, '');

// Produto de câmera cadastrado recebe a ficha do modelo mais longo do arquivo que aparece no nome dele
// ("CAMERA BULLET VIP 3430B IA 4 MP" ← "VIP 3430 B IA"); modelo em linha que nenhum produto cobre vira
// produto novo (Wi-Fi em "Câmera IP", o resto em "Câmera IP PoE"). Fora de linha só atualiza.
function planCameraImport(rows, products, cameraCategories, brand = 'Intelbras') {
  const byLength = [...rows].sort((a, b) => compact(b.model).length - compact(a.model).length);
  const covered = new Set();
  const update = [];
  for (const product of products) {
    if (!cameraCategories.has(product.category)) continue;
    const name = compact(`${product.brand} ${product.model}`);
    const row = byLength.find((r) => name.includes(compact(r.model)));
    if (!row) continue;
    covered.add(row.model);
    update.push({ id: product.id, model: row.model, camera: row.camera });
  }
  const create = rows.filter((r) => r.inLine && !covered.has(r.model)).map((r) => ({
    category: r.model.startsWith('VIPW') ? 'Câmera IP' : 'Câmera IP PoE', brand, model: r.model, camera: r.camera,
  }));
  return { update, create };
}

module.exports = { parseCameraRows, planCameraImport };
