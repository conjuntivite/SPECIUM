const crypto = require('node:crypto');
const util = require('node:util');

// scrypt (stdlib, sem bcrypt) — formato armazenado "salt:hash", ambos hex. Versão assíncrona: a síncrona
// segurava o processo inteiro a cada login (um ataque de senhas travava todo mundo).
const SCRYPT_KEYLEN = 64;
const scrypt = util.promisify(crypto.scrypt);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = (await scrypt(password, salt, SCRYPT_KEYLEN)).toString('hex');
  return `${salt}:${hash}`;
}

async function verifyPassword(password, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const hashBuffer = Buffer.from(hash, 'hex');
  const candidateBuffer = await scrypt(password, salt, SCRYPT_KEYLEN);
  return hashBuffer.length === candidateBuffer.length && crypto.timingSafeEqual(hashBuffer, candidateBuffer);
}

// Limite de senhas erradas por e-mail: 10 em 15 min bloqueiam até a janela passar; acerto zera.
// shortcut: contador em memória (zera ao reiniciar; uma instância só). Se hospedar com várias, mover pro Mongo.
const LOGIN_MAX_FAILURES = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const loginFailures = new Map();
const recentFailures = (email, now) => (loginFailures.get(email) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
const allowLoginAttempt = (email, now = Date.now()) => recentFailures(email, now).length < LOGIN_MAX_FAILURES;
function recordLoginFailure(email, now = Date.now()) {
  // Muitos e-mails diferentes: apaga os que já saíram da janela, pro mapa não crescer pra sempre.
  if (loginFailures.size >= 1000) for (const key of loginFailures.keys()) if (!recentFailures(key, now).length) loginFailures.delete(key);
  loginFailures.set(email, [...recentFailures(email, now), now]);
}
const loginFailureCount = () => loginFailures.size;
const clearLoginAttempts = (email) => loginFailures.delete(email);

function generateSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

const SESSION_COOKIE_NAME = 'session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias

// Sem `Secure`: dev roda em HTTP. Ao publicar atrás de HTTPS, adicionar a flag.
function serializeSessionCookie(token) {
  return `${SESSION_COOKIE_NAME}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`;
}

function serializeClearSessionCookie() {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

// Telas que o admin libera por usuário (aba Usuários). Admin sempre acessa tudo, e as telas de
// administração (Usuários, Instruções da IA) nem entram aqui: são só dele. `screens` ausente (null)
// = todas liberadas — é o estado das contas criadas antes das permissões existirem.
const SCREENS = ['budget', 'search', 'products', 'categories', 'quote-audit', 'assistant'];

// Basta ter UMA das telas: rota compartilhada (ex.: cadastrar produto, usado em Produtos e em
// Validar orçamento) recebe a lista de telas que a usam.
function canAccessScreen(user, ...screens) {
  if (!user) return false;
  if (user.role === 'admin' || !Array.isArray(user.screens)) return true;
  return screens.some((s) => user.screens.includes(s));
}

module.exports = {
  SCREENS,
  canAccessScreen,
  hashPassword,
  verifyPassword,
  allowLoginAttempt,
  recordLoginFailure,
  clearLoginAttempts,
  loginFailureCount,
  generateSessionToken,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  serializeSessionCookie,
  serializeClearSessionCookie,
};
