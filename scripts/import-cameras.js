#!/usr/bin/env node
// Importa fichas de câmeras (datasheet) para o catálogo: produtos de câmera que já existem recebem a
// ficha, e os modelos em linha que faltam viram produtos novos. Só SIMULA sem --apply.
//
//   node scripts/import-cameras.js data/cameras/intelbras-vip.txt [--apply] [--brand Intelbras]
const fs = require('node:fs');
require('../lib/env');
const db = require('../db');
const { parseCameraRows, planCameraImport } = require('../lib/cameraCatalog');

async function main() {
  const [file] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  const brandAt = process.argv.indexOf('--brand');
  const brand = brandAt > 0 ? process.argv[brandAt + 1] : 'Intelbras';
  if (!file) throw new Error('Informe o arquivo: node scripts/import-cameras.js data/cameras/intelbras-vip.txt');
  const rows = parseCameraRows(fs.readFileSync(file, 'utf8'));
  const categories = await db.listCategories();
  const cameraCategories = new Set(categories.filter((c) => c.coverage === 'camera').map((c) => c.value));
  const plan = planCameraImport(rows, await db.listProducts(), cameraCategories, brand);
  const missing = [...new Set(plan.create.map((p) => p.category))].filter((c) => !cameraCategories.has(c));
  if (missing.length) throw new Error(`Categoria de câmera inexistente: ${missing.join(', ')}`);

  const products = new Map((await db.listProducts()).map((p) => [p.id, p]));
  console.log(`${rows.length} modelos no arquivo.`);
  console.log(`Atualizar ficha (${plan.update.length}):`);
  for (const u of plan.update) console.log(`  ${products.get(u.id).brand} ${products.get(u.id).model}  ←  ${u.model}`);
  console.log(`Cadastrar (${plan.create.length}): ${plan.create.map((p) => p.model).join(', ')}`);
  if (!process.argv.includes('--apply')) { console.log('Simulação: nada gravado. Rode com --apply para gravar.'); return; }
  console.log(await db.applyCameraPlan(plan));
}

main().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => db.closeDb());
