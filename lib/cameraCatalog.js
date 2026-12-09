// Fichas de câmeras (datasheet) importadas de arquivo texto, uma câmera (ou variante de lente) por linha:
//   codigo|modelo|MP ou LxA|sensor|focal|ângulo H|lente|em linha|fora de linha[|categoria]
// Variantes de lente do mesmo modelo: "DS-2CD1021G2-LIU (2,8 mm)". Ver data/cameras/*.txt e scripts/import-cameras.js.

// Largura em px por MP — a mesma tabela do front (web/src/lib/coverage.js, WIDTH_BY_MP); fora dela, 16:9.
const WIDTH_BY_MP = { 1: 1280, 2: 1920, 3: 2304, 4: 2560, 5: 2592, 6: 3072, 8: 3840 };
const widthOf = (mp) => WIDTH_BY_MP[mp] || Math.round(Math.sqrt((mp * 1e6 * 16) / 9));
const firstNumber = (text) => { const m = String(text).match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : null; };

function parseCameraRows(text) {
  return String(text).split(/\r?\n/).filter((line) => line.trim() && !line.startsWith('#')).map((line) => {
    const [code, model, mp, sensor, focal, angle, , inLine, , category] = line.split('|');
    const angles = (angle.match(/\d+(?:\.\d+)?/g) || []).map(Number);
    const zoom = focal.match(/^\s*(\d+(?:\.\d+)?)\s*a\s*(\d+(?:\.\d+)?)\s*(?:mm)?\s*$/i); // "2.8a12mm"; multilente ("CH1:3.6/...") não
    const widest = angles.length ? Math.max(...angles) : null;
    return {
      code,
      model: model.trim(),
      inLine: inLine === '1',
      ...(category ? { category: category.trim() } : {}),
      camera: {
        resolution: /x/i.test(mp) ? Number(mp.split(/x/i)[0]) : widthOf(Number(mp)),
        angle: widest, // varifocal/motorizada: ponta grande-angular; a faixa vai em focalMax/angleMin
        focal: firstNumber(focal.replace(/^[^\d]*:/, '')),
        sensor: sensor || null,
        ...(zoom ? { focalMax: Number(zoom[2]), angleMin: angles.length > 1 ? Math.min(...angles) : null } : {}),
        // Olho de peixe/panorâmica (≥ 170°) e multilente ("/") não seguem a conta de lente comum.
        ...(widest >= 170 || focal.includes('/') ? { approximate: true } : {}),
      },
    };
  });
}

const compact = (text) => String(text).toUpperCase().replace(/[^A-Z0-9+]/g, '');
const baseModel = (model) => model.replace(/\s*\([^)]*\)\s*$/, ''); // "DS-2CD1021G2-LIU (2,8 mm)" → "DS-2CD1021G2-LIU"
const focalInName = (name) => { const m = String(name).match(/(?<![\w.,])(\d{1,2}(?:[.,]\d{1,2})?)\s*mm\b/i); return m ? Number(m[1].replace(',', '.')) : null; };

// Produto de câmera cadastrado recebe a ficha do modelo mais longo do arquivo que aparece no nome dele
// ("CAMERA BULLET VIP 3430B IA 4 MP" ← "VIP 3430 B IA"); com variantes de lente, a da lente do nome, ou a
// mais aberta. Variante em linha que nenhum produto cobre vira produto novo (categoria da linha; sem ela,
// Wi-Fi em "Câmera IP" e o resto em "Câmera IP PoE"). Fora de linha só atualiza.
function planCameraImport(rows, products, cameraCategories, brand = 'Intelbras') {
  const bases = [...new Set(rows.map((r) => baseModel(r.model)))].sort((a, b) => compact(b).length - compact(a).length);
  const covered = new Set();
  const update = [];
  for (const product of products) {
    if (!cameraCategories.has(product.category)) continue;
    const name = `${product.brand} ${product.model}`;
    const base = bases.find((b) => compact(name).includes(compact(b)));
    if (!base) continue;
    const variants = rows.filter((r) => baseModel(r.model) === base).sort((a, b) => a.camera.focal - b.camera.focal);
    const row = variants.find((r) => r.camera.focal === focalInName(name)) || variants[0];
    covered.add(row.model);
    update.push({ id: product.id, model: row.model, camera: row.camera });
  }
  const create = rows.filter((r) => r.inLine && !covered.has(r.model)).map((r) => ({
    category: r.category || (r.model.startsWith('VIPW') ? 'Câmera IP' : 'Câmera IP PoE'), brand, model: r.model, camera: r.camera,
  }));
  return { update, create };
}

module.exports = { parseCameraRows, planCameraImport };
