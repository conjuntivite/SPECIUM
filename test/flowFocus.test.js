const test = require('node:test');
const assert = require('node:assert/strict');

const load = () => import('../web/src/lib/flowFocus.js');

test('flowFocus: card clicado, os ligados a ele e os containers que os contêm ficam em destaque', async () => {
  const { flowFocus } = await load();
  const nodes = [{ id: 'dvr', parentId: 'quadro' }, { id: 'quadro' }, { id: 'cam1' }, { id: 'cam2' }, { id: 'fonte' }];
  const edges = [{ id: 'e1', source: 'dvr', target: 'cam1' }, { id: 'e2', target: 'dvr', source: 'cam2' }, { id: 'e3', source: 'fonte', target: 'cam1' }];
  const focus = flowFocus(nodes, edges, 'dvr');
  assert.deepEqual([...focus.edgeIds].sort(), ['e1', 'e2']);
  assert.deepEqual([...focus.nodeIds].sort(), ['cam1', 'cam2', 'dvr']);
  assert.deepEqual([...focus.keepIds].sort(), ['cam1', 'cam2', 'dvr', 'quadro']); // não apaga o container do DVR
  assert.equal(flowFocus(nodes, edges, null), null);
  assert.equal(flowFocus(nodes, edges, 'sumiu'), null); // card removido: sem destaque
});
