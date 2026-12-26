import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { aiDailyLimit, countAiMessage, hashLinkCode, newLinkCode, resolveTelegramAccount } from '../src/lib/telegramAccounts.mjs';

const CODE = 'ABCDEFGH23';
const env = { TELEGRAM_ALLOWED_CHAT_ID: '1', TELEGRAM_TEST_USER_ID: 'owner' };

function fakeAdmin({ links = {}, status = 'approved', missing = false, rpc } = {}) {
  let code = hashLinkCode(CODE);
  const missingError = { code: 'PGRST205', message: 'missing' };
  const from = (table) => {
    let chat; let removing = false;
    const result = () => {
      if (table === 'account_approval_requests') return { data: [{ account_status: status }], error: null };
      if (missing) return { data: null, error: missingError };
      if (removing) { delete links[chat]; return { data: null, error: null }; }
      return { data: links[chat] ? { user_id: links[chat] } : null, error: null };
    };
    const query = {
      select: () => query, limit: () => query, delete: () => { removing = true; return query; },
      eq: (key, value) => { if (key === 'chat_id') chat = value; return query; },
      maybeSingle: async () => result(),
      then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
    };
    return query;
  };
  return {
    links, from,
    auth: { admin: { getUserById: async () => ({ data: { user: { email: 'customer@example.com' } } }) } },
    rpc: rpc || (async (_name, args) => {
      if (args.p_code_hash !== code) return { data: null, error: null };
      code = ''; links[args.p_chat_id] = 'new-user';
      return { data: 'new-user', error: null };
    }),
  };
}
const say = (admin, id, text) => resolveTelegramAccount({
  admin, env, siteUrl: 'https://site.test', message: { text, chat: { id }, from: { first_name: 'Ravi' } },
});

test('a new chat gets instructions and never an account', async () => {
  for (const text of ['/start', 'turn on all', '/devices', undefined]) {
    const result = await say(fakeAdmin(), 99, text);
    assert.equal(result.userId, undefined);
    assert.match(result.reply, /https:\/\/site\.test\/settings\?tab=telegram/);
  }
});

test('a code connects once, then the chat controls only that account', async () => {
  const admin = fakeAdmin();
  const joined = await say(admin, 99, `/start ${CODE}`);
  assert.match(joined.reply, /Connected to cu\*\*\*@example\.com/);
  assert.deepEqual(await say(admin, 99, '/devices'), { userId: 'new-user' });
  assert.match((await say(admin, 100, CODE.toLowerCase())).reply, /wrong, already used or expired/);
  assert.match((await say(admin, 99, '/disconnect')).reply, /Disconnected/);
  assert.match((await say(admin, 99, '/devices')).reply, /not connected/);
});

test('a revoked account cannot use a connected chat', async () => {
  assert.match((await say(fakeAdmin({ links: { 99: 'u' }, status: 'revoked' }), 99, '/on all')).reply, /not active/);
});

test('the owner test chat still works, even before the database is updated', async () => {
  assert.equal((await say(fakeAdmin(), 1, '/devices')).userId, 'owner');
  assert.equal((await say(fakeAdmin({ missing: true }), 1, '/devices')).userId, 'owner');
  assert.equal((await say(fakeAdmin({ missing: true }), 99, '/devices')).userId, undefined);
});

test('the daily assistant limit stops the AI and fails closed', async () => {
  const use = (answer, extra = {}) => countAiMessage({ admin: { rpc: async () => answer }, userId: 'u', limit: 30, ...extra });
  await use({ data: true, error: null });
  await assert.rejects(use({ data: false, error: null }), (error) => /today's 30/.test(error.reply));
  await assert.rejects(use({ data: null, error: { code: 'PGRST202' } }));
  await use({ data: null, error: { code: 'PGRST202' } }, { isOwnerChat: true });
  assert.equal(aiDailyLimit({}), 30);
  assert.equal(aiDailyLimit({ TELEGRAM_AI_DAILY_LIMIT: '5' }), 5);
});

test('codes are random and the link API checks device and account approval', async () => {
  assert.match(newLinkCode(), /^[A-HJKMNP-Z2-9]{10}$/);
  assert.notEqual(newLinkCode(), newLinkCode());
  const route = await readFile(new URL('../src/app/api/telegram/link/route.js', import.meta.url), 'utf8');
  assert.equal(route.match(/if \(auth\.denied\) return auth\.denied;/g).length, 3);
  assert.match(route, /canManageSessions\(session\)/);
});
