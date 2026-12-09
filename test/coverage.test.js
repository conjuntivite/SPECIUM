const test = require('node:test');
const assert = require('node:assert/strict');

// Geometria da área de cobertura é ESM do front (web/src/lib/coverage.js, sem dependência de
// Leaflet/React) — import dinâmico a partir do teste CommonJS.
const load = () => import('../web/src/lib/coverage.js');
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

test('planFrame: heading 0 aponta pra cima (lat), 90 pra direita (lng), na escala em px/m', async () => {
  const { coverageHandle, planFrame } = await load();
  const frame = planFrame(20);
  const up = coverageHandle({ lat: 100, lng: 100, heading: 0, range: 10 }, 'cone', frame);
  near(up.lat, 300);
  near(up.lng, 100);
  const right = coverageHandle({ lat: 100, lng: 100, heading: 90, range: 10 }, 'cone', frame);
  near(right.lat, 100);
  near(right.lng, 300);
});

test('coverageFromHandle é o inverso do coverageHandle (cone: alcance + direção; círculo: só alcance)', async () => {
  const { coverageFromHandle, coverageHandle, geoFrame } = await load();
  const marker = { lat: -23.55, lng: -46.63, heading: 225, range: 30 };
  const back = coverageFromHandle(marker, 'cone', geoFrame, coverageHandle(marker, 'cone', geoFrame));
  near(back.range, 30, 1e-4);
  near(back.heading, 225, 1e-4);
  const circle = coverageFromHandle(marker, 'circle', geoFrame, coverageHandle(marker, 'circle', geoFrame));
  near(circle.range, 30, 1e-4);
  assert.equal(circle.heading, undefined);
});

test('coveragePolygon: cone parte do equipamento e não passa do alcance; círculo é 360° fechado', async () => {
  const { coveragePolygon, planFrame } = await load();
  const frame = planFrame(10);
  const marker = { lat: 0, lng: 0, heading: 0, range: 20, angle: 90 };
  const cone = coveragePolygon(marker, 'cone', frame);
  assert.deepEqual(cone[0], [0, 0]);
  for (const [lat, lng] of cone.slice(1)) near(Math.hypot(lat, lng), 200, 1e-6);
  const circle = coveragePolygon(marker, 'circle', frame);
  assert.equal(circle.length, 72);
  for (const [lat, lng] of circle) near(Math.hypot(lat, lng), 200, 1e-6);
});

test('resolutionFromTitle: lê MP/4K/HD do título e cai em Full HD sem sinal', async () => {
  const { resolutionFromTitle } = await load();
  assert.equal(resolutionFromTitle('Câmera IP Intelbras 4MP PoE'), 2560);
  assert.equal(resolutionFromTitle('Camera Bullet 8 MP'), 3840);
  assert.equal(resolutionFromTitle('Câmera 4K'), 3840);
  assert.equal(resolutionFromTitle('Câmera HD 720p'), 1280);
  assert.equal(resolutionFromTitle('Câmera Full HD'), 1920);
  assert.equal(resolutionFromTitle('Câmera bullet'), 1920);
});

test('faixas de densidade (IEC 62676-4:2025): 2MP com 90° caracteriza até 3,84 m e dá visão geral até 48 m; o alcance corta as fatias', async () => {
  const { DENSITY_BANDS, bandLimits, coverageBands, pixelDensity, planFrame } = await load();
  assert.deepEqual(DENSITY_BANDS.map((b) => b.ppm), [1500, 500, 250, 125, 80, 40, 20]);
  const marker = { lat: 0, lng: 0, heading: 0, range: 20, angle: 90, resolution: 1920 };
  const limits = bandLimits(marker);
  near(limits[2].distance, 1920 / (250 * 2), 1e-6); // Caracterizar; tan(45°) = 1 → cena = 2·d
  near(limits[6].distance, 1920 / (20 * 2), 1e-6); // Visão geral
  near(pixelDensity(1920, 90, limits[3].distance), 125, 1e-6);
  // Alcance 20 m: 0,64 / 1,92 / 3,84 / 7,68 / 12 / 12–20 (a última é cortada) — 6 fatias; com 10 m sobram 5.
  assert.equal(coverageBands(marker, planFrame(1)).length, 6);
  const bands = coverageBands({ ...marker, range: 10 }, planFrame(1));
  assert.deepEqual(bands.map((b) => b.color), ['#14532d', '#15803d', '#22c55e', '#facc15', '#fb923c']);
  // Resolução maior empurra tudo pra longe: 4K vê 2x mais longe que 2MP com o mesmo ângulo.
  near(bandLimits({ ...marker, resolution: 3840 })[2].distance, limits[2].distance * 2, 1e-6);
  // Exemplo do guia: 2.688 px numa cena de 10 m = ~269 px/m (Caracterizar) e em 35 m = ~77 px/m (abaixo de Discernir).
  near(2688 / 10, 268.8, 1e-6);
  near(2688 / 35, 76.8, 1e-6);
});

test('pxPerMeterFromDrawingScale: A3 em 1:25 (planta de exemplo, 1677×1188) dá ~160 px/m, batendo com a cota de 4,81 m (~758 px)', async () => {
  const { PAPER_LONG_SIDE_M, pxPerMeterFromDrawingScale } = await load();
  const pxPerMeter = pxPerMeterFromDrawingScale(1677, 1188, PAPER_LONG_SIDE_M.A3, 25);
  near(pxPerMeter, 1677 / 10.5, 1e-9);
  assert.ok(Math.abs(758 / pxPerMeter - 4.81) < 0.1);
  // Retrato dá o mesmo resultado (usa o lado maior da imagem); escala inválida não gera número.
  near(pxPerMeterFromDrawingScale(1188, 1677, PAPER_LONG_SIDE_M.A3, 25), pxPerMeter, 1e-9);
  assert.equal(pxPerMeterFromDrawingScale(1677, 1188, PAPER_LONG_SIDE_M.A3, 0), null);
});

test('coverageOf: marker sem valores salvos usa o padrão; valores fora do limite são contidos', async () => {
  const { COVERAGE_DEFAULTS, coverageOf } = await load();
  assert.deepEqual(coverageOf({}), COVERAGE_DEFAULTS);
  assert.equal(coverageOf({ range: 99999, angle: 1 }).range, 500);
  assert.equal(coverageOf({ range: 99999, angle: 1 }).angle, 10);
});

test('lente: focal + sensor → ângulo de visão (bate com o cálculo de lentes da Intelbras) e o inverso', async () => {
  const { SENSORS, focalForAngle, lensAngle } = await load();
  const width = Object.fromEntries(SENSORS);
  near(lensAngle(2.8, width['1/2.8"']), 90, 1e-9);
  near(lensAngle(2.8, width['1/3"']), 81.2, 0.1);
  near(lensAngle(2.8, width['1/1.8"']), 104.3, 0.1);
  near(focalForAngle(lensAngle(6, width['1/2.7"']), width['1/2.7"']), 6, 1e-9);
});

test('simulate: distância real, px no rosto/placa e faixa IEC no alvo', async () => {
  const { simulate, verticalAngle, bandFor } = await load();
  const s = simulate({ resolution: 1920, angle: 90, height: 3, targetDistance: 6 });
  near(s.face.distance, Math.hypot(6, 1.4), 1e-9);
  near(s.face.ppm, 1920 / (2 * s.face.distance), 1e-9);
  assert.equal(s.face.px, Math.round(s.face.ppm * 0.16));
  near(s.plate.distance, Math.hypot(6, 2.5), 1e-9);
  near(s.tilt, Math.atan2(1.4, 6) * 180 / Math.PI, 1e-9);
  assert.equal(s.face.band.label, 'Perceber'); // ~156 px/m
  near(verticalAngle(90), 2 * Math.atan(9 / 16) * 180 / Math.PI, 1e-9);
  assert.equal(bandFor(19).label, 'Abaixo de Visão geral');
  assert.equal(bandFor(250).label, 'Caracterizar');
});

test('simulate: câmera abaixo do rosto olha pra cima; alvo muito longe dá 1 px', async () => {
  const { simulate } = await load();
  assert.ok(simulate({ resolution: 1920, angle: 90, height: 1, targetDistance: 6 }).tilt < 0);
  assert.equal(simulate({ resolution: 1280, angle: 120, height: 3, targetDistance: 200 }).face.px, 1);
});

test('simulationOf: marker antigo cai nos padrões; limites aplicados', async () => {
  const { simulationOf } = await load();
  const s = simulationOf({ lat: 0, lng: 0 }, 2560);
  assert.deepEqual([s.height, s.targetDistance, s.sensor, s.resolution, s.angle], [3, 6, '1/2.8"', 2560, 90]);
  assert.equal(simulationOf({ height: 99, targetDistance: 0.1, sensor: 'x' }).height, 30);
  assert.equal(simulationOf({ targetDistance: 0.1 }).targetDistance, 1);
});

test('angleFromTitle: lente do título vira o ângulo (sensor 1/2.8"); sem lente, null', async () => {
  const { angleFromTitle } = await load();
  near(angleFromTitle('CAMERA BULLET VIPC 1230B G2 2MP FULL HD LENTE FIXA 2,8MM'), 90, 0.01);
  near(angleFromTitle('CAMERA BULLET VIP 3430B IA 4 MP LENTE FIXA 3,6MM'), 75.75, 0.01);
  near(angleFromTitle('CAMERA COLORVU IP DS-2CD1027G0-L 2.8 MM BULLET'), 90, 0.01);
  near(angleFromTitle('CAMERA BULLET 2MP/12MM IR 40 METROS VARIFOCAL'), 26.27, 0.01);
  near(angleFromTitle('Câmera varifocal 2,8-12mm'), 90, 0.01); // varifocal: ponta grande-angular
  assert.equal(angleFromTitle('CAMERA DE VIDEO VIP 1220 B FULL COLOR G4'), null);
  assert.equal(angleFromTitle('Rack 19" 600mm'), null); // fora da faixa de lente
});

test('lensFromTitle: resolução e ângulo do nome da câmera; null no que o nome não traz', async () => {
  const { lensFromTitle } = await load();
  const vip = lensFromTitle('Câmera IP PoE Intelbras VIP 3430B IA 4 MP LENTE FIXA 3,6MM');
  assert.equal(vip.resolution, 2560);
  near(vip.angle, 75.75, 0.01);
  assert.equal(lensFromTitle('Câmera VIPC 1230B FULL HD 2,8MM').resolution, 1920);
  assert.deepEqual(lensFromTitle('Câmera IP Intelbras VIP 1220 B G4'), { resolution: null, angle: null });
});

test('groundBands: faixas no chão em ordem, recortadas entre a borda de baixo e a de cima da imagem', async () => {
  const { groundBands, verticalAngle } = await load();
  const bands = groundBands({ resolution: 1920, angle: 90, height: 3, tilt: 14 });
  const nearEdge = 3 / Math.tan(((14 + verticalAngle(90) / 2) * Math.PI) / 180);
  near(bands[0].from, nearEdge, 1e-6);
  bands.forEach((b, i) => { assert.ok(b.to > b.from); if (i) assert.equal(b.from, bands[i - 1].to); });
  // Câmera olhando pra cima do horizonte: a última faixa vai até onde a densidade acaba (Visão geral, 20 px/m).
  const last = bands.at(-1);
  near(Math.hypot(last.to, 3), 1920 / (20 * 2), 1e-6);
  assert.equal(last.label, 'Visão geral');
  // Tilt íngreme: a borda de cima encosta no chão e corta as faixas longas.
  const steep = groundBands({ resolution: 1920, angle: 90, height: 3, tilt: 60 });
  near(steep.at(-1).to, 3 / Math.tan(((60 - verticalAngle(90) / 2) * Math.PI) / 180));
});

test('título: "4 MEGA"/"2 MEGA" contam como MP; lente grudada no código do modelo não conta', async () => {
  const { lensFromTitle } = await load();
  assert.equal(lensFromTitle('CAMERA IP 4 MEGA BULLET 2.8MM DS- 2CD2047G2-LU COLORVU').resolution, 2560);
  assert.equal(lensFromTitle('CAMERA COLORVU IP DS-2CD1027G0-L 2.8 MM BULLET 2 MEGA').resolution, 1920);
  assert.equal(lensFromTitle('CAMERA IP DOME DS2CD1323GOEI28MM HIKIVISION').angle, null);
  near(lensFromTitle('CAMERA IP COLORVU DS-2CD1327G0-L(2.8MM)').angle, 90, 0.01);
});

test('lensOf: ficha do catálogo vence o título; sem ficha, o título', async () => {
  const { lensOf } = await load();
  const title = 'Câmera IP PoE Intelbras CAMERA BULLET VIP 3430B IA 4 MP LENTE FIXA 3,6MM';
  assert.deepEqual(lensOf(title, { resolution: 2560, angle: 78, focal: 3.6, sensor: '1/2.9' }), { resolution: 2560, angle: 78, focal: 3.6 });
  const fromTitle = lensOf(title, null);
  assert.equal(fromTitle.resolution, 2560);
  near(fromTitle.angle, 75.75, 0.01);
  assert.equal(fromTitle.focal, null);
  assert.deepEqual(lensOf('Câmera IP Intelbras VIP 91210 F', { resolution: 4619, angle: null, focal: 1.85 }), { resolution: 4619, angle: null, focal: 1.85 });
});

test('lensOf: ficha incompleta completa campo a campo — ângulo pela focal+sensor, depois pelo nome', async () => {
  const { lensOf, lensAngle } = await load();
  const lens = lensOf('Câmera IP X 2MP 2,8MM', { resolution: 2560, angle: null, focal: 4, sensor: '1/2.9' });
  assert.equal(lens.resolution, 2560);
  near(lens.angle, lensAngle(4, 5.45), 0.01); // 1/2.9" = 5,45 mm de largura (tabela SENSORS)
  near(lensOf('Câmera IP X 2MP 2,8MM', { resolution: 2560, angle: null, focal: null, sensor: null }).angle, 90, 0.01);
});

test('zoomOf: varifocal bate o datasheet nas duas pontas e interpola no meio; lente fixa = null', async () => {
  const { zoomOf } = await load();
  const zoom = zoomOf({ resolution: 1920, angle: 102.9, focal: 2.8, focalMax: 12, angleMin: 34.3 }); // VIP 3240 Z G3
  near(zoom.angleAt(2.8), 102.9, 1e-9);
  near(zoom.angleAt(12), 34.3, 1e-9);
  assert.deepEqual(zoom.focal, [2.8, 12]);
  near(zoom.angle[0], 34.3, 1e-9);
  near(zoom.focalAt(zoom.angleAt(6)), 6, 1e-9);
  const mid = zoom.angleAt(6);
  assert.ok(mid < 102.9 && mid > 34.3);
  // Sem o ângulo da ponta longa: lente ideal pela ponta aberta.
  near(zoomOf({ angle: 114, focal: 2.7, focalMax: 12 }).angleAt(2.7), 114, 1e-9);
  assert.equal(zoomOf({ angle: 101, focal: 2.8 }), null);
  assert.equal(zoomOf(null), null);
});

test('withLens: lente fixa força o ângulo; varifocal deixa o consultor escolher dentro da faixa', async () => {
  const { withLens } = await load();
  const fixed = { resolution: 2560, angle: 78, focal: 3.6 };
  assert.deepEqual(withLens({ id: 'm', angle: 40, resolution: 1280 }, fixed), { id: 'm', angle: 78, resolution: 2560 });
  const zoom = { resolution: 1920, angle: 102.9, focal: 2.8, focalMax: 12, angleMin: 34.3 };
  assert.equal(withLens({ angle: 60 }, zoom).angle, 60);
  near(withLens({ angle: 20 }, zoom).angle, 34.3, 1e-9);
  assert.equal(withLens({}, zoom).angle, 102.9);
  assert.deepEqual(withLens({ angle: 50 }, { resolution: null, angle: null, focal: null }), { angle: 50 });
});
