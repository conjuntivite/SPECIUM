# Correções da auditoria — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** corrigir os 10 achados da auditoria de 2026-12-09 (acesso, troca de câmera, login, limpeza), sem mudar o resto.

**Architecture:** cada achado é uma mudança pequena no lugar onde o problema nasce (rota em `server.js`, função em `lib/` ou `db.js`, hook `useBudget`). Lógica nova fica em função pura testada; rota nova ganha teste HTTP no `test/server.test.js`, que já sobe o `requestHandler` num servidor de teste com Mongo real.

**Tech Stack:** Node 22 (`node:test`, `http` puro), MongoDB 7, React 19 + Vite.

**Spec:** a própria auditoria (achados 1–10, mensagem de 2026-12-09 nesta conversa). Resumo dos achados ao lado de cada tarefa.

## Global Constraints

- Testes de servidor precisam de MongoDB em `mongodb://localhost:27017` (`docker compose up -d`) e `npm install` na raiz. Nesta máquina faltam os dois: instalar antes da Task 1; sem Docker, rodar a suíte no CT 117 (`/opt/specium`, `npm test`).
- Commits com `git -c user.name=conjuntivite -c user.email=tawan.barbosa@gmail.com`, terminando em `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Mensagens ao usuário em pt-BR. Front segue Trade UI (tokens, temas claro e escuro).
- Nada de dependência nova.

## Review Focus

- Conta antiga sem `screens` continua com todas as telas (só conta **nova** nasce sem telas) — Task 1.
- Admin cadastrando usuário pela aba Usuários continua escolhendo as telas — Task 1.
- Câmera separada que já estava colocada nas duas vistas (mapa e planta) — Task 5.
- Senha certa depois de várias erradas, dentro e fora da janela de bloqueio — Task 4.
- Erro de validação continua 400 com a mensagem; só erro do banco vira 500 — Task 8.

---

### Task 1: Conta criada pelo cadastro nasce sem telas (achado 1)

**Files:**
- Modify: `db.js:550-558` (`createUser` aceita `screens`)
- Modify: `server.js:82-88` (cadastro passa `screens: []`)
- Modify: `web/src/App.jsx:35-37` (aviso quando não há tela liberada)
- Test: `test/server.test.js` (helper `loggedInFetch` + teste novo)

**Interfaces:**
- Produces: `createUser({ email, passwordHash, name = null, screens })` — grava `screens` só quando vier array.

- [ ] **Step 1: Ajustar o helper dos testes.** `loggedInFetch` hoje confia que o cadastro libera tudo. Sem `screens` passado, ele passa a fazer `users.updateOne({ email }, { $unset: { screens: '' } })` (conta com todas as telas, como antes); com `screens`, `$set` como hoje.

- [ ] **Step 2: Teste que falha**

```js
test('cadastro aberto cria conta sem telas: login funciona, telas dão 403', async (t) => {
  // sobe requestHandler; POST /api/auth/register (email descartável, apagado no t.after)
  // assert register.status === 201 e body.screens deepEqual []
  // GET /api/budgets com o cookie → 403
  // GET /api/auth/me com o cookie → 200
});
```

- [ ] **Step 3:** `npm test -- --test-name-pattern="cadastro aberto"` → FAIL (budgets responde 200).
- [ ] **Step 4:** `createUser` grava `screens` quando `Array.isArray(screens)`; a rota de cadastro chama `createUser({ email, passwordHash, screens: [] })`. `POST /api/users` (admin) fica como está.
- [ ] **Step 5:** em `App.jsx`, se `allowed` vazio e não é admin, mostrar um `Card` com "Sua conta foi criada. Peça ao administrador para liberar as telas." no lugar das abas.
- [ ] **Step 6:** `npm test` → PASS (a suíte toda, por causa do helper).
- [ ] **Step 7:** Commit `Cadastro aberto cria conta sem telas; admin libera`.

### Task 2: Item novo da troca de câmera mantém o cone (achado 2)

**Files:**
- Modify: `web/src/lib/budgetItems.js` (função pura nova)
- Modify: `web/src/hooks/useBudget.js:544-552`
- Test: `test/budgetItems.test.js`

**Interfaces:**
- Produces: `itemCategory(title, detected, categoryValues) → string | null` — `detected` (categoria das sugestões do servidor) vence; sem ela, a categoria cujo valor + espaço começa o título.

- [ ] **Step 1: Teste que falha**

```js
test('itemCategory: usa a detectada; sem ela, o começo do título (categoria marca modelo)', async () => {
  const { itemCategory } = await load();
  const values = ['Câmera IP', 'Câmera IP PoE', 'NVR'];
  assert.equal(itemCategory('Câmera IP PoE Intelbras VIP 3430B', 'NVR', values), 'NVR');
  assert.equal(itemCategory('Câmera IP PoE Intelbras VIP 3430B', undefined, values), 'Câmera IP PoE'); // o mais longo vence
  assert.equal(itemCategory('Cabo UTP', undefined, values), null);
});
```

- [ ] **Step 2:** `node --test test/budgetItems.test.js` → FAIL (`itemCategory is not a function`).
- [ ] **Step 3:** implementar (prefixo `${value} `, maior primeiro). Em `coverageByItemId`: `shapeByCategory.get(itemCategory(item.title, suggestionsData.items?.[index]?.category, categories.map((c) => c.value)))`.
- [ ] **Step 4:** `node --test test/budgetItems.test.js` → PASS; `cd web && npm run build` ok.
- [ ] **Step 5:** Commit `Troca de câmera: item novo mantém o cone enquanto as sugestões não chegam`.

### Task 3: Catálogo só com login (achado 3)

**Files:**
- Modify: `server.js:334-336, 357-358, 379-380, 394-395`
- Test: `test/server.test.js`

- [ ] **Step 1: Teste que falha**

```js
test('catálogo (products, categories, groups, resources) exige login', async (t) => {
  // sem cookie: GET de cada uma das 4 rotas → 401
  // com loggedInFetch: GET /api/categories → 200
});
```

- [ ] **Step 2:** rodar → FAIL (200 sem login).
- [ ] **Step 3:** nas 4 rotas GET, `const user = await getAuthenticatedUser(request); if (!user) return sendJson(response, 401, { detail: 'Não autenticado.' });` (só login, sem tela: o orçamento, a auditoria e o mapa leem o catálogo). Conferir com `grep -n "fetch(\`\${baseUrl}/api/\(products\|categories\|groups\|resources\)" test/server.test.js` que todo GET de teste já usa o fetch logado.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `Catálogo só para quem está logado`.

### Task 4: Login com limite de tentativas e scrypt assíncrono (achado 4)

**Files:**
- Modify: `lib/auth.js` (`hashPassword`/`verifyPassword` assíncronos; `allowLoginAttempt`, `clearLoginAttempts`)
- Modify: `server.js:84, 90-96, 114, 151, 160, 501` (`await` nos hashes; limite no login)
- Test: `test/auth.test.js`

**Interfaces:**
- Produces: `hashPassword(p): Promise<string>`, `verifyPassword(p, stored): Promise<boolean>`, `allowLoginAttempt(email, now = Date.now()): boolean` (falso com 10 falhas nos últimos 15 min), `recordLoginFailure(email, now)`, `clearLoginAttempts(email)`.

- [ ] **Step 1: Testes que falham** — os 3 testes de hash passam a usar `await`; teste novo:

```js
test('login: 10 falhas em 15 min bloqueiam o e-mail; acerto zera; janela passa', () => {
  // 10× recordLoginFailure('a@x', t0) → allowLoginAttempt('a@x', t0) === false
  // allowLoginAttempt('b@x', t0) === true
  // allowLoginAttempt('a@x', t0 + 15 * 60 * 1000 + 1) === true
  // clearLoginAttempts('a@x') → allowLoginAttempt('a@x', t0) === true
});
```

- [ ] **Step 2:** `node --test test/auth.test.js` → FAIL.
- [ ] **Step 3:** `util.promisify(crypto.scrypt)`; contador em `Map` como `lib/passwordReset.js` (comentário `shortcut: contador em memória, uma instância só; mover pro Mongo se houver mais de uma`). Rota de login: bloqueado → 429 "Muitas tentativas. Tente de novo em 15 minutos." antes de conferir a senha; senha errada → `recordLoginFailure`; certa → `clearLoginAttempts`. `await` em todos os chamadores de hash.
- [ ] **Step 4:** `npm test` → PASS.
- [ ] **Step 5:** Commit `Login: limite de tentativas e hash de senha sem travar o servidor`.

### Task 5: Separar câmera leva junto o marcador da outra vista (achado 5)

**Files:**
- Modify: `web/src/lib/budgetItems.js` (função pura)
- Modify: `web/src/hooks/useBudget.js` (`swapItemProduct`)
- Test: `test/budgetItems.test.js`

**Interfaces:**
- Consumes: `swapProduct` (já existe).
- Produces: `rebalanceLayout(layout, fromId, toId, fromQuantity) → layout` — se a vista tem mais marcadores de `fromId` que `fromQuantity`, o último passa pra `toId` (sem posição/lente salvas: `resolution`, `angle`, `sensor` saem). Devolve o mesmo objeto quando não muda.

- [ ] **Step 1: Teste que falha**

```js
test('rebalanceLayout: marcador excedente do item antigo vai pro item novo', async () => {
  const { rebalanceLayout } = await load();
  const layout = { markers: [{ id: 'a', itemId: 1, angle: 30 }, { id: 'b', itemId: 1 }], lines: [] };
  const out = rebalanceLayout(layout, 1, 9, 1);
  assert.deepEqual(out.markers.map((m) => [m.id, m.itemId]), [['a', 1], ['b', 9]]);
  assert.equal(rebalanceLayout(layout, 1, 9, 2), layout);
  assert.equal(rebalanceLayout({}, 1, 9, 0).markers, undefined); // vista vazia não quebra
});
```

- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** implementar; em `swapItemProduct`, quando `result.targetId !== itemId`, aplicar em `setMapLayout` e `setFloorPlanLayout` com a quantidade nova do item antigo. (A vista aberta reescreve o próprio layout no próximo `emit`, já com o marcador trocado — por isso o ajuste só pesa na vista fechada.)
- [ ] **Step 4:** testes PASS; `npm run build` ok.
- [ ] **Step 5:** Commit `Troca de câmera: a outra vista não fica com câmera a mais`.

### Task 6: Corpo acima de 1 MB responde com erro (achado 9)

**Files:** Modify `lib/http.js:30-36`; Test `test/server.test.js`

- [ ] **Step 1:** teste: POST `/api/auth/login` com corpo de 1,1 MB → resposta 400 (hoje a conexão cai sem resposta; o fetch rejeita).
- [ ] **Step 2:** rodar → FAIL.
- [ ] **Step 3:** no `readJson`, ao passar do limite: `request.destroy(); reject(new Error('Corpo da requisição muito grande.'))` e parar de acumular, como `readBinary`. Atenção: o `destroy` fecha o socket — se o teste não receber o 400, trocar por parar de ler (`request.removeAllListeners('data'); request.resume()`) e rejeitar.
- [ ] **Step 4:** PASS. **Step 5:** Commit `Corpo grande demais responde erro em vez de ficar sem resposta`.

### Task 7: Sessões vencidas saem sozinhas (achado 8)

**Files:** Modify `db.js:611-614`

- [ ] **Step 1:** em `getSessionsCollection`, criar uma vez `sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })`, igual a `db.js:647` (resets). Sem teste novo: é configuração do Mongo, igual à dos resets; conferir no CT com `db.sessions.getIndexes()` depois do deploy.
- [ ] **Step 2:** `npm test` → PASS. **Step 3:** Commit `Sessões vencidas com limpeza automática`.

### Task 8: Falha do banco responde 500 (achado 10)

**Files:** Modify `lib/http.js` (função pura), `server.js:491-493`; Test `test/server.test.js` (unit)

**Interfaces:**
- Produces: `errorResponse(error) → { status, detail }` — `error.name` começando com `Mongo` → `{ 500, 'Erro interno do servidor.' }`; o resto → `{ 400, error.message || 'Erro interno do servidor.' }`.

- [ ] **Step 1:** teste unitário com `Object.assign(new Error('connect ECONNREFUSED'), { name: 'MongoNetworkError' })` → 500 e mensagem genérica; `new Error('Informe o e-mail.')` → 400 com a mensagem.
- [ ] **Step 2:** FAIL. **Step 3:** implementar; no `catch` do `requestHandler`, `console.error` quando 500.
- [ ] **Step 4:** PASS. **Step 5:** Commit `Falha do banco responde 500 e vai pro log`.

### Task 9: Enxugar (achados 6 e 7)

**Files:** Modify `server.js:509-553`, `test/server.test.js:7-36`; Delete `alarme_test_array.txt`

- [ ] **Step 1:** `test/server.test.js` importa cada função do seu módulo em `lib/` (`lib/specs`, `lib/providers/*`, `lib/recipeEngine`, `lib/validators`) e só `requestHandler`, `closeDb` de `../server`; `setGoogleShoppingFetcher` vira `setShoppingFetcher` de `lib/providers/shoppingFetcher`.
- [ ] **Step 2:** `server.js` exporta só `requestHandler`, `startServer`, `closeDb`; apaga o repasse `setGoogleShoppingFetcher` e os `require` que ficarem sem uso.
- [ ] **Step 3:** `git rm alarme_test_array.txt` (conferido: nada referencia o arquivo).
- [ ] **Step 4:** `npm test` → PASS (mesma contagem de testes de antes). **Step 5:** Commit `Enxuga exports do server.js e remove rascunho`.

### Task 10: Deploy

- [ ] Suíte completa verde; deploy no CT 117 pelo procedimento da memória (`git archive` dos arquivos mudados → `pct push` → build → restart). Conferir: cadastro novo vê o aviso; login com senha errada 11× dá 429; `curl /api/categories` sem cookie dá 401.
