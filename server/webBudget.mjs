// One atomic operation. Counters have no expiry and are shared by all service instances.
const reserveScript = `
local cost = tonumber(redis.call('GET', KEYS[1]) or '0')
local count = tonumber(redis.call('GET', KEYS[2]) or '0')
if cost + tonumber(ARGV[1]) > tonumber(ARGV[2]) then return 0 end
if tonumber(ARGV[3]) > 0 and count >= tonumber(ARGV[3]) then return 0 end
redis.call('INCRBY', KEYS[1], ARGV[1])
redis.call('INCR', KEYS[2])
return 1
`;

export function createWebBudget(env, send = fetch) {
  const url = new URL(env.UPSTASH_REDIS_REST_URL);
  const token = env.UPSTASH_REDIS_REST_TOKEN?.trim();
  const voiceRate = Number(env.AHA_WEB_VOICE_NANO_USD_PER_SECOND);
  const admin = Number(env.AHA_WEB_ADMIN_NANO_USD);
  const guest = Number(env.AHA_WEB_GUEST_NANO_USD);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.upstash.io') || !token ||
    ![voiceRate, admin].every(n => Number.isSafeInteger(n) && n > 0) || !Number.isSafeInteger(guest) || guest < 0 ||
    admin > 1_000_000_000 || guest > 1_000_000_000 || !Number.isSafeInteger(63 * voiceRate)) {
    throw new Error('Invalid persistent Web budget configuration.');
  }
  async function execute(command) {
    let response;
    try {
      response = await send(new URL(url.origin), {
      method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify(command), signal: AbortSignal.timeout(5000), redirect: 'error',
      });
    } catch (error) {
      const code = error?.cause?.code;
      console.warn('Aha budget Redis transport:', typeof code === 'string' && /^[A-Z0-9_]+$/.test(code) ? code
        : error?.name === 'TimeoutError' ? 'TIMEOUT' : 'FETCH_FAILED');
      throw error;
    }
    if (!response.ok) {
      console.warn('Aha budget Redis HTTP status:', response.status);
      throw new Error('Budget service unavailable.');
    }
    const payload = await response.json();
    if (!Object.hasOwn(payload, 'result')) {
      console.warn('Aha budget Redis response omitted result.');
      throw new Error('Unexpected budget response.');
    }
    return payload.result;
  }

  const reserve = async function reserve(role, invitation, action, amount) {
    if (role === 'guest' && guest === 0) return false;
    const chat = action === 'chat';
    const cost = chat ? amount : voiceRate * amount;
    if (!Number.isSafeInteger(cost) || cost < 1) throw new Error('Invalid reservation amount.');
    const command = ['EVAL', reserveScript, 2, 'aha:web:v1:cost:' + role,
      'aha:web:v1:count:' + invitation + ':' + action, cost,
      role === 'admin' ? admin : guest, role === 'admin' ? 0 : chat ? 8 : 4];
    const result = await execute(command);
    if (result !== 0 && result !== 1) throw new Error('Unexpected budget response.');
    return result === 1;
  };
  reserve.probe = async () => {
    const result = await execute(['EVAL',
      "redis.call('SET',KEYS[1],'ok','EX',30); return redis.call('GET',KEYS[1])",
      1, 'aha:web:v1:probe']);
    if (result !== 'ok') throw new Error('Budget read/write probe failed.');
  };
  reserve.readAdmin = async () => {
    const value = await execute(['GET', 'aha:web:v1:cost:admin']);
    if (value !== null && !/^\d+$/.test(String(value))) throw new Error('Invalid saved budget.');
    return { reservedNanoUsd: Number(value), limitNanoUsd: admin };
  };
  return reserve;
}
