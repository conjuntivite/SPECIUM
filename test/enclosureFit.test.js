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
  const next = syncLayout(layout, units, 'rack', { kind: 'rack', units: 8, depth: 450 });
  assert.equal(next.edited, true);
  assert.deepEqual(next.slots.slice(0, 2), [{ unit: 3, keys: ['3:0'] }, { unit: 1, keys: ['1:0'] }]);
  assert.deepEqual(next.slots[2], { unit: 2, keys: ['4:0'] });
});

test('syncLayout (quadro): novo item de piso vai pro piso, outro vai pra primeira faixa com espaço', async () => {
  const { syncLayout } = await load();
  const plate = { width: 100, height: 100, depth: 50, mount: 'plate' };
  const floor = { width: 150, height: 94, depth: 65, mount: 'floor' };
  const units = [
    { key: '1:0', itemId: 1, title: 'a', dims: plate, estimated: false },
    { key: '2:0', itemId: 2, title: 'b', dims: plate, estimated: false },
    { key: '3:0', itemId: 3, title: 'bat', dims: floor, estimated: false },
  ];
  const next = syncLayout({ rows: [['1:0'], ['9:0']], floor: [], edited: true }, units, 'panel', panel(500, 700));
  assert.deepEqual(next.rows, [['1:0', '2:0'], []]);
  assert.deepEqual(next.floor, ['3:0']);
});

// ---------- Rack ----------
const unit = (key, title, dims) => ({ key, itemId: Number(key.split(':')[0]), title, dims, estimated: false });
const regua = unit('1:0', 'Régua', { width: 482, height: 44, depth: 60, mount: 'rail19', units: 1 });
const sw19 = unit('2:0', 'Switch 24p', { width: 440, height: 44, depth: 200, mount: 'rail19', units: 1 });
const dvr = unit('3:0', 'DVR 16 canais', { width: 360, height: 55, depth: 260, mount: 'shelf' });
const nobreak = unit('4:0', 'Nobreak', { width: 150, height: 90, depth: 340, mount: 'shelf' });
const rack = (units, depth = 450) => ({ kind: 'rack', units, depth });

test('autoRackLayout: régua em cima, switch 19" depois, nobreak na última bandeja; cabe no 8U', async () => {
  const { autoRackLayout, checkRack } = await load();
  const units = [nobreak, dvr, sw19, regua];
  const layout = autoRackLayout(units, rack(8));
  assert.deepEqual(layout.slots[0], { unit: 1, keys: ['1:0'] });
  assert.deepEqual(layout.slots[1], { unit: 2, keys: ['2:0'] });
  assert.ok(layout.slots.at(-1).keys.includes('4:0'));
  const verdict = checkRack(layout, units, rack(8));
  assert.equal(verdict.fits, true);
  assert.match(verdict.summary, /✓ cabe/);
});

test('checkRack: sem sobrar 1U de folga não cabe', async () => {
  const { autoRackLayout, checkRack, rackUsedU } = await load();
  const units = [regua, sw19, dvr, nobreak];
  const layout = autoRackLayout(units, rack(20));
  const used = rackUsedU(layout, units);
  const verdict = checkRack(layout, units, rack(used));
  assert.equal(verdict.fits, false);
  assert.match(verdict.summary, /faltam 1U/);
  assert.equal(checkRack(layout, units, rack(used + 1)).fits, true);
});

test('autoRackLayout: nobreak e switch pequeno dividem a mesma bandeja', async () => {
  const { autoRackLayout } = await load();
  const swSmall = unit('5:0', 'Switch 8p', { width: 158, height: 27, depth: 100, mount: 'shelf' });
  const layout = autoRackLayout([nobreak, swSmall], rack(8));
  assert.equal(layout.slots.length, 1);
  assert.deepEqual(new Set(layout.slots[0].keys), new Set(['4:0', '5:0']));
});

test('checkRack: item mais largo que a bandeja não cabe e a arrumação termina', async () => {
  const { autoRackLayout, checkRack } = await load();
  const wide = unit('6:0', 'Gigante', { width: 500, height: 50, depth: 100, mount: 'shelf' });
  const layout = autoRackLayout([wide], rack(8));
  const verdict = checkRack(layout, [wide], rack(8));
  assert.equal(verdict.fits, false);
  assert.ok(verdict.problems.some((p) => p.includes('Gigante')));
});

test('checkRack: item mais fundo que o rack não cabe', async () => {
  const { autoRackLayout, checkRack } = await load();
  const deep = unit('7:0', 'NVR fundo', { width: 380, height: 55, depth: 480, mount: 'shelf' });
  const verdict = checkRack(autoRackLayout([deep], rack(8)), [deep], rack(8));
  assert.equal(verdict.fits, false);
  assert.match(verdict.summary, /480 mm > 450 mm/);
});

test('checkRack: peça sem medida deixa o veredito incompleto', async () => {
  const { autoRackLayout, checkRack } = await load();
  const unknown = { key: '8:0', itemId: 8, title: 'Coisa', dims: null, estimated: false };
  const units = [regua, unknown];
  const verdict = checkRack(autoRackLayout(units, rack(8)), units, rack(8));
  assert.equal(verdict.complete, false);
  assert.equal(verdict.fits, false);
  assert.deepEqual(verdict.missing, ['Coisa']);
});

test('chooseRack: menor que cabe; nenhum cabe → o maior com veredito negativo; sem racks → null', async () => {
  const { chooseRack } = await load();
  const units = [regua, sw19, dvr, nobreak];
  const boxes = [12, 5, 8].map((u) => ({ title: `Rack ${u}U`, enclosure: rack(u) }));
  assert.equal(chooseRack(units, boxes).title, 'Rack 8U');
  const tooSmall = chooseRack(units, boxes.slice(1, 2).concat([{ title: 'Rack 4U', enclosure: rack(4) }]));
  assert.equal(tooSmall.title, 'Rack 5U');
  assert.equal(tooSmall.verdict.fits, false);
  assert.equal(chooseRack(units, [{ title: 'Quadro', enclosure: { kind: 'panel', width: 1, height: 1, depth: 1 } }]), null);
});

// ---------- Quadro de comando ----------
const plateU = (key, title, width, height, depth = 40) => unit(key, title, { width, height, depth, mount: 'plate' });
const panel = (width, height, depth = 200) => ({ kind: 'panel', width, height, depth });
// Itens da imagem aprovada: 3 placas, controladora, fonte, DIN, 3 fontes de tomada, 3 baterias.
const approved = [
  plateU('1:0', 'Placa fonte', 120, 110), plateU('1:1', 'Placa fonte', 120, 110), plateU('1:2', 'Placa fonte', 120, 110),
  plateU('2:0', 'Controladora', 150, 100, 60), plateU('3:0', 'Fonte 12V', 100, 60), plateU('4:0', 'Relés DIN', 120, 80, 70),
  plateU('5:0', 'Fonte tomada', 70, 90, 45), plateU('5:1', 'Fonte tomada', 70, 90, 45), plateU('5:2', 'Fonte tomada', 70, 90, 45),
  ...['0', '1', '2'].map((n) => unit(`6:${n}`, 'Bateria 7Ah', { width: 151, height: 94, depth: 65, mount: 'floor' })),
];

test('quadro da imagem aprovada: 3 faixas, baterias no piso, 594 de 700 mm, cabe', async () => {
  const { checkPanel } = await load();
  const layout = { rows: [['1:0', '1:1', '1:2'], ['2:0', '3:0', '4:0'], ['5:0', '5:1', '5:2']], floor: ['6:0', '6:1', '6:2'], edited: true };
  const verdict = checkPanel(layout, approved, panel(500, 700));
  assert.equal(verdict.fits, true);
  assert.match(verdict.summary, /594 de 700 mm/);
});

test('autoPanelLayout: comporta os itens aprovados no 500×700 e põe baterias no piso', async () => {
  const { autoPanelLayout, checkPanel } = await load();
  const layout = autoPanelLayout(approved, panel(500, 700));
  assert.deepEqual(layout.floor, ['6:0', '6:1', '6:2']);
  assert.ok(layout.rows.every((r) => r.length));
  assert.equal(checkPanel(layout, approved, panel(500, 700)).fits, true);
});

test('checkPanel: faixa mais larga que a útil não cabe; o auto quebra em outra faixa', async () => {
  const { autoPanelLayout, checkPanel } = await load();
  const wide = [plateU('1:0', 'A', 250, 100), plateU('2:0', 'B', 250, 100)];
  assert.equal(checkPanel({ rows: [['1:0', '2:0']], floor: [], edited: true }, wide, panel(500, 700)).fits, false);
  assert.equal(autoPanelLayout(wide, panel(500, 700)).rows.length, 2);
});

test('checkPanel: baterias somando mais que a largura não cabem', async () => {
  const { checkPanel } = await load();
  const bats = ['0', '1', '2', '3'].map((n) => unit(`6:${n}`, 'Bateria 7Ah', { width: 151, height: 94, depth: 65, mount: 'floor' }));
  assert.equal(checkPanel({ rows: [], floor: bats.map((b) => b.key), edited: true }, bats, panel(500, 700)).fits, false);
});

test('checkPanel: régua lateral não ocupa altura', async () => {
  const { checkPanel } = await load();
  const regua = unit('9:0', 'Régua', { width: 50, height: 300, depth: 40, mount: 'side' });
  const verdict = checkPanel({ rows: [], floor: [], edited: true }, [regua], panel(500, 700));
  assert.equal(verdict.fits, true);
  assert.match(verdict.summary, /Altura 50 de 700 mm/);
});

test('choosePanel: menor área que cabe; sem quadros → null', async () => {
  const { choosePanel } = await load();
  const boxes = [[600, 800], [400, 500], [500, 700]].map(([w, h]) => ({ title: `Quadro ${w}x${h}`, enclosure: panel(w, h) }));
  assert.equal(choosePanel(approved, boxes).title, 'Quadro 500x700');
  assert.equal(choosePanel(approved, [{ title: 'Rack', enclosure: { kind: 'rack', units: 8, depth: 450 } }]), null);
});

// ---------- Estado da caixa no mapa ----------
const rackCatalog = () => ({
  specsByTitle: new Map([
    ['Régua', regua.dims], ['Switch 24p', sw19.dims], ['DVR 16 canais', dvr.dims], ['Nobreak', nobreak.dims],
  ]),
  boxes: [5, 8, 12].map((u) => ({ title: `Rack ${u}U`, enclosure: rack(u) })),
});
const rackChildren = [
  { id: 1, title: 'Régua', quantity: 1 }, { id: 2, title: 'Switch 24p', quantity: 1 },
  { id: 3, title: 'DVR 16 canais', quantity: 1 }, { id: 4, title: 'Nobreak', quantity: 1 },
];

test('enclosureState: rack atual pequeno sugere o menor que cabe', async () => {
  const { enclosureState } = await load();
  const state = enclosureState({ id: 9, title: 'Rack 5U' }, rackChildren, { id: 'm1' }, rackCatalog());
  assert.equal(state.kind, 'rack');
  assert.equal(state.current.title, 'Rack 5U');
  assert.equal(state.verdict.fits, false);
  assert.equal(state.suggested.title, 'Rack 8U');
});

test('enclosureState: arrumação salva é usada como está e não sugere troca', async () => {
  const { enclosureState } = await load();
  const saved = { slots: [{ unit: 1, keys: ['4:0'] }, { unit: 4, keys: ['3:0'] }, { unit: 6, keys: ['2:0'] }, { unit: 7, keys: ['1:0'] }], edited: true };
  const state = enclosureState({ id: 9, title: 'Rack 8U' }, rackChildren, { id: 'm1', enclosureLayout: saved }, rackCatalog());
  assert.deepEqual(state.layout.slots, saved.slots);
  assert.equal(state.suggested, null);
});

test('enclosureState: item que não é caixa → null', async () => {
  const { enclosureState } = await load();
  assert.equal(enclosureState({ id: 1, title: 'DVR 16 canais' }, [], { id: 'm' }, rackCatalog()), null);
});

// ---------- Edição da arrumação do rack ----------
test('moveRackUnit: tira a peça da bandeja e cria slot no U escolhido', async () => {
  const { moveRackUnit } = await load();
  const layout = { slots: [{ unit: 1, keys: ['1:0'] }, { unit: 3, keys: ['4:0', '5:0'] }], edited: false };
  const next = moveRackUnit(layout, '5:0', 7);
  assert.deepEqual(next.slots, [{ unit: 1, keys: ['1:0'] }, { unit: 3, keys: ['4:0'] }, { unit: 7, keys: ['5:0'] }]);
  assert.equal(next.edited, true);
});

test('joinRackSlot: põe a peça lado a lado numa bandeja existente; slot que esvazia some', async () => {
  const { joinRackSlot } = await load();
  const layout = { slots: [{ unit: 2, keys: ['3:0'] }, { unit: 5, keys: ['4:0'] }], edited: false };
  const next = joinRackSlot(layout, '3:0', 1);
  assert.deepEqual(next.slots, [{ unit: 5, keys: ['4:0', '3:0'] }]);
  assert.equal(next.edited, true);
});

test('shiftRackSlot: sobe/desce um slot sem passar do U1', async () => {
  const { shiftRackSlot } = await load();
  const layout = { slots: [{ unit: 1, keys: ['1:0'] }, { unit: 3, keys: ['2:0'] }], edited: false };
  assert.equal(shiftRackSlot(layout, 1, -1).slots[1].unit, 2);
  assert.equal(shiftRackSlot(layout, 0, -1).slots[0].unit, 1);
  assert.equal(shiftRackSlot(layout, 1, 2).slots[1].unit, 5);
});

test('joinRackSlot: soltar a peça na própria bandeja não a perde', async () => {
  const { joinRackSlot } = await load();
  const layout = { slots: [{ unit: 2, keys: ['3:0'] }], edited: false };
  assert.deepEqual(joinRackSlot(layout, '3:0', 0).slots, [{ unit: 2, keys: ['3:0'] }]);
});

// ---------- Edição da arrumação do quadro ----------
test('movePanelUnit: leva a peça para outra faixa, piso ou faixa nova; faixa que esvazia fica', async () => {
  const { movePanelUnit } = await load();
  const layout = { rows: [['1:0', '2:0'], ['3:0']], floor: ['6:0'], edited: false };
  assert.deepEqual(movePanelUnit(layout, '3:0', { row: 0 }).rows, [['1:0', '2:0', '3:0'], []]);
  const toFloor = movePanelUnit(layout, '2:0', { floor: true });
  assert.deepEqual(toFloor.floor, ['6:0', '2:0']);
  assert.deepEqual(toFloor.rows, [['1:0'], ['3:0']]);
  const newRow = movePanelUnit(layout, '6:0', { newRow: true });
  assert.deepEqual(newRow.rows, [['1:0', '2:0'], ['3:0'], ['6:0']]);
  assert.deepEqual(newRow.floor, []);
  assert.equal(newRow.edited, true);
});

test('removePanelRow: só remove faixa vazia', async () => {
  const { removePanelRow } = await load();
  const layout = { rows: [['1:0'], []], floor: [], edited: false };
  assert.deepEqual(removePanelRow(layout, 1).rows, [['1:0']]);
  assert.deepEqual(removePanelRow(layout, 0).rows, [['1:0'], []]);
});

test('quadro: régua de 19" vai para a parede lateral, não para a chapa', async () => {
  const { autoPanelLayout, checkPanel, syncLayout } = await load();
  const regua19 = unit('9:0', 'Régua 8 tomadas', { width: 482, height: 44, depth: 60, mount: 'rail19', units: 1 });
  const units = [plateU('1:0', 'Placa fonte', 120, 110), regua19];
  const layout = autoPanelLayout(units, panel(500, 700));
  assert.deepEqual(layout.rows, [['1:0']]);
  assert.equal(checkPanel(layout, units, panel(500, 700)).fits, true);
  assert.deepEqual(syncLayout({ rows: [['1:0']], floor: [], edited: true }, units, 'panel', panel(500, 700)).rows, [['1:0']]);
});

// ---------- Correções da revisão final ----------
test('dois slots no mesmo U: setas e juntar mexem só no slot escolhido (sem duplicar a peça)', async () => {
  const { shiftRackSlot, joinRackSlot } = await load();
  const layout = { slots: [{ unit: 1, keys: ['1:0'] }, { unit: 1, keys: ['2:0'] }, { unit: 3, keys: ['3:0'] }], edited: true };
  assert.deepEqual(shiftRackSlot(layout, 1, 1).slots.map((s) => s.unit), [1, 2, 3]);
  const joined = joinRackSlot(layout, '3:0', 0);
  assert.deepEqual(joined.slots, [{ unit: 1, keys: ['1:0', '3:0'] }, { unit: 1, keys: ['2:0'] }]);
});

test('syncLayout (quadro): peça nova vai para a primeira faixa com espaço, senão abre faixa nova', async () => {
  const { syncLayout } = await load();
  const units = [plateU('1:0', 'A', 300, 100), plateU('2:0', 'B', 300, 100), plateU('3:0', 'C', 300, 100), plateU('4:0', 'D', 50, 100)];
  const next = syncLayout({ rows: [['1:0'], ['2:0']], floor: [], edited: true }, units, 'panel', panel(500, 700));
  assert.deepEqual(next.rows, [['1:0', '4:0'], ['2:0'], ['3:0']]);
});

test('enclosureState: arrumação salva sem edição do consultor é refeita para a caixa e ainda sugere', async () => {
  const { enclosureState } = await load();
  const auto = { slots: [{ unit: 1, keys: ['1:0'] }], edited: false };
  const state = enclosureState({ id: 9, title: 'Rack 5U' }, rackChildren, { id: 'm1', enclosureLayout: auto }, rackCatalog());
  assert.equal(state.suggested.title, 'Rack 8U');
  assert.equal(state.layout.slots.length, 4);
});

// ---------- Quadro sem eletrocalhas (opção do consultor no mapa) ----------
test('quadro sem eletrocalhas: altura e largura útil não descontam os 50 mm', async () => {
  const { checkPanel, toggleDucts } = await load();
  const units = [plateU('1:0', 'A', 450, 100)];
  const withDucts = { rows: [['1:0']], floor: [], edited: true };
  assert.equal(checkPanel(withDucts, units, panel(500, 700)).fits, false); // 450 > 400 de faixa útil
  const without = toggleDucts(withDucts);
  assert.deepEqual(without.ductSlots, []);
  assert.equal(without.edited, true);
  const verdict = checkPanel(without, units, panel(500, 700));
  assert.equal(verdict.fits, true);
  assert.match(verdict.summary, /Altura 100 de 700 mm/);
  assert.deepEqual(toggleDucts(without).ductSlots, ['h0', 'h1', 'left', 'right']);
});

test('eletrocalhas por posição: quadro novo sem nenhuma; tirar a do meio junta duas faixas', async () => {
  const { autoPanelLayout, checkPanel, toggleDuct } = await load();
  const units = [plateU('1:0', 'A', 450, 100), plateU('2:0', 'B', 450, 100)];
  const auto = autoPanelLayout(units, panel(500, 700));
  assert.deepEqual(auto.rows, [['1:0'], ['2:0']]); // 450 + 450 não cabem lado a lado em 500
  assert.match(checkPanel(auto, units, panel(500, 700)).summary, /Altura 200 de 700/);
  // calha + A + B + calha: em cima e embaixo, sem a do meio
  const layout = toggleDuct(toggleDuct(auto, 'h0'), 'h2');
  assert.deepEqual(layout.ductSlots, ['h0', 'h2']);
  assert.match(checkPanel(layout, units, panel(500, 700)).summary, /Altura 300 de 700/);
  assert.deepEqual(toggleDuct(layout, 'h0').ductSlots, ['h2']);
  // calha lateral desconta a largura útil da faixa: 450 > 500 − 50 − 50
  assert.equal(checkPanel(toggleDuct(toggleDuct(layout, 'left'), 'right'), units, panel(500, 700)).fits, false);
});

// ---------- Peça deitada na chapa e soltura na posição (3D) ----------
test('toggleLying: peça deitada troca altura por profundidade no veredito', async () => {
  const { checkPanel, toggleLying } = await load();
  const dvr = [plateU('1:0', 'DVR', 300, 250, 50)]; // em pé: 250 de altura
  const standing = { rows: [['1:0']], floor: [], ducts: false, edited: true };
  assert.match(checkPanel(standing, dvr, panel(500, 700)).summary, /Altura 250 de 700/);
  const lying = toggleLying(standing, '1:0');
  assert.deepEqual(lying.lying, ['1:0']);
  assert.equal(lying.edited, true);
  assert.match(checkPanel(lying, dvr, panel(500, 700, 300)).summary, /Altura 50 de 700/);
  assert.deepEqual(toggleLying(lying, '1:0').lying, []);
  // deitada, a altura vira profundidade: 250 > 200 do quadro
  assert.equal(checkPanel(lying, [plateU('1:0', 'DVR', 300, 250, 50)], panel(500, 700, 200)).fits, false);
});

test('movePanelUnit: com index, entra naquela posição da faixa', async () => {
  const { movePanelUnit } = await load();
  const layout = { rows: [['1:0', '2:0'], ['3:0']], floor: [], edited: false };
  assert.deepEqual(movePanelUnit(layout, '3:0', { row: 0, index: 1 }).rows, [['1:0', '3:0', '2:0'], []]);
  assert.deepEqual(movePanelUnit(layout, '2:0', { row: 0, index: 0 }).rows, [['2:0', '1:0'], ['3:0']]);
});
