const fs = require('node:fs');
const path = require('node:path');
const { STATIC_DIRECTORY, MIME_TYPES } = require('./env');

function sendJson(response, statusCode, body, extraHeaders = {}) {
  response.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, PATCH, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', ...extraHeaders });
  response.end(JSON.stringify(body));
}

function parseCookies(request) {
  const header = request.headers.cookie;
  if (!header) return {};
  return Object.fromEntries(header.split(';').map((pair) => {
    const index = pair.indexOf('=');
    if (index === -1) return null;
    return [pair.slice(0, index).trim(), decodeURIComponent(pair.slice(index + 1).trim())];
  }).filter(Boolean));
}

function sendCsv(response, filename, content) {
  response.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Access-Control-Allow-Origin': '*',
  });
  response.end(content);
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    let body = '';
    let tooLarge = false;
    // Acima de 1 MB: para de guardar e rejeita, mas deixa o resto chegar (descartado) — derrubar a
    // conexão (destroy) impedia a rota de responder, e o usuário ficava esperando sem mensagem.
    request.on('data', (chunk) => {
      if (tooLarge) return;
      body += chunk;
      if (body.length > 1_000_000) { tooLarge = true; body = ''; reject(new Error('Corpo da requisição muito grande.')); }
    });
    request.on('end', () => { if (tooLarge) return; try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('Corpo JSON inválido.')); } });
    request.on('error', reject);
  });
}

function serveStatic(requestPath, response) {
  const relativePath = requestPath === '/' ? 'index.html' : requestPath.replace(/^\/(?:static\/)?/, '');
  const filePath = path.resolve(STATIC_DIRECTORY, relativePath);
  if (!filePath.startsWith(`${STATIC_DIRECTORY}${path.sep}`)) return sendJson(response, 403, { detail: 'Acesso negado.' });
  fs.readFile(filePath, (error, file) => {
    if (error) return sendJson(response, 404, { detail: 'Arquivo não encontrado.' });
    response.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath)] || 'application/octet-stream' });
    response.end(file);
  });
}

// Mesmo formato de serveStatic, mas apontado pra um diretório qualquer (ex: uploads/) — usado pra
// servir a planta baixa enviada pelo consultor, que fica fora de STATIC_DIRECTORY de propósito.
function serveFromDirectory(directory, requestPath, response) {
  const filePath = path.resolve(directory, requestPath);
  if (!filePath.startsWith(`${directory}${path.sep}`)) return sendJson(response, 403, { detail: 'Acesso negado.' });
  fs.readFile(filePath, (error, file) => {
    if (error) return sendJson(response, 404, { detail: 'Arquivo não encontrado.' });
    response.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath)] || 'application/octet-stream' });
    response.end(file);
  });
}

// Corpo binário cru (upload de arquivo) — mesmo padrão de readJson (acumula e limita), mas devolve
// Buffer em vez de fazer JSON.parse.
function readBinary(request, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) { request.destroy(); reject(new Error('Arquivo excede o tamanho máximo permitido.')); return; }
      chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks)));
    request.on('error', reject);
  });
}

// Erro de rota → resposta. As validações lançam Error com a mensagem pro usuário (400); erro do driver
// do MongoDB (MongoNetworkError, MongoServerError...) é falha do servidor: 500 genérico, detalhe só no log.
function errorResponse(error) {
  if (String(error?.name).startsWith('Mongo')) return { status: 500, detail: 'Erro interno do servidor.' };
  return { status: 400, detail: error?.message || 'Erro interno do servidor.' };
}

module.exports = { errorResponse, sendJson, sendCsv, readJson, readBinary, serveStatic, serveFromDirectory, parseCookies };
