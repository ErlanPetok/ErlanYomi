const vm = require('vm');

const DEFAULT_COMIX_ORIGINS = ['https://comix.li', 'https://comix.st', 'https://comix.ws'];
const COMIX_ORIGINS = (process.env.COMIX_ORIGINS || '')
  .split(',')
  .map(s => s.trim().replace(/\/+$/, ''))
  .filter(s => /^https?:\/\//i.test(s));
if (!COMIX_ORIGINS.length) {
  COMIX_ORIGINS.push(...DEFAULT_COMIX_ORIGINS);
}

const COMIX_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const SESSION_TTL_MS = 45 * 60 * 1000;
const MIN_REQUEST_GAP_MS = 180;

let cachedSession = null;
let sessionPromise = null;
let requestChain = Promise.resolve();
let lastRequestAt = 0;

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function enqueueComixTask(fn) {
  const run = async () => {
    const elapsed = Date.now() - lastRequestAt;
    if (elapsed < MIN_REQUEST_GAP_MS) {
      await sleep(MIN_REQUEST_GAP_MS - elapsed);
    }
    try {
      return await fn();
    } finally {
      lastRequestAt = Date.now();
    }
  };
  const next = requestChain.then(run, run);
  requestChain = next.catch(() => {});
  return next;
}

let bundledSecureCode = '';
try {
  bundledSecureCode = require('./comixSecureFallback.js');
} catch (_) {}

let latestSecureCode = bundledSecureCode;

function browserPageHeaders(referer) {
  const headers = {
    'User-Agent': COMIX_UA,
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache',
    'Upgrade-Insecure-Requests': '1',
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': referer ? 'same-origin' : 'none',
    'Sec-Fetch-User': '?1'
  };
  if (referer) headers['Referer'] = referer;
  return headers;
}

function buildReturnExprFromExport(secJs) {
  const m = String(secJs || '').match(/export\{([^}]+)\};?\s*$/);
  if (!m) return 'return { r: Ya, i: Q, n: _a, t: $a };';
  const pairs = m[1].split(',').map(part => {
    const segs = part.trim().split(/\s+as\s+/);
    const localName = segs[0]?.trim();
    const exportName = (segs[1] || segs[0])?.trim();
    return localName && exportName ? `${exportName}: ${localName}` : '';
  }).filter(Boolean);
  if (!pairs.length) return 'return { r: Ya, i: Q, n: _a, t: $a };';
  return `return { ${pairs.join(', ')} };`;
}

function buildSecureVmSession(secJs, origin) {
  const exportMatch = secJs.match(/export\{([^}]+)\};?\s*$/);
  const transformed = secJs.replace(/export\{[^}]+\};?\s*$/, buildReturnExprFromExport(secJs));
  const noop = () => {};
  const mkEl = (tag) => ({
    tagName: String(tag || 'div').toUpperCase(),
    style: {},
    setAttribute: noop,
    appendChild: noop,
    remove: noop,
    getContext: () => ({
      fillRect: noop,
      fillText: noop,
      measureText: () => ({ width: 10 }),
      getImageData: () => ({ data: new Uint8ClampedArray(16) })
    }),
    toDataURL: () => 'data:image/png;base64,'
  });

  const baseTarget = {
    console,
    setTimeout: noop,
    clearTimeout: noop,
    setInterval: noop,
    clearInterval: noop,
    Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON,
    Error, TypeError, RangeError, ReferenceError, SyntaxError,
    Map, Set, WeakMap, WeakSet, Promise,
    Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array,
    ArrayBuffer, DataView, Function, Symbol, Reflect, Proxy, BigInt, Intl,
    Blob, File, Response, Request, Headers,
    ReadableStream, WritableStream, TransformStream, DecompressionStream, CompressionStream,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent, encodeURI, decodeURI, escape, unescape,
    atob: (s) => Buffer.from(s, 'base64').toString('binary'),
    btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
    TextEncoder, TextDecoder, URL, URLSearchParams,
    crypto: globalThis.crypto,
    performance: { now: () => Date.now() },
    navigator: {
      appCodeName: 'Mozilla',
      appName: 'Netscape',
      appVersion: '5.0 (Windows NT 10.0; Win64; x64)',
      userAgent: COMIX_UA,
      language: 'en-US',
      languages: ['en-US', 'en'],
      platform: 'Win32',
      product: 'Gecko',
      vendor: 'Google Inc.',
      hardwareConcurrency: 8,
      deviceMemory: 8,
      webdriver: false
    },
    location: new URL(`${origin}/browse`),
    screen: { width: 1920, height: 1080, colorDepth: 24 },
    localStorage: {
      _d: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    },
    sessionStorage: {
      _d: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    },
    document: {
      addEventListener: noop,
      removeEventListener: noop,
      createElement: mkEl,
      querySelector: () => null,
      querySelectorAll: () => [],
      head: mkEl('head'),
      body: mkEl('body'),
      documentElement: mkEl('html'),
      cookie: '',
      domain: new URL(origin).hostname,
      referrer: `${origin}/`
    }
  };
  baseTarget.window = baseTarget;
  baseTarget.self = baseTarget;
  baseTarget.globalThis = baseTarget;

  const ctx = vm.createContext(baseTarget);
  const mod = vm.runInContext(`(function(){${transformed}})()`, ctx);
  const reqHooks = [];
  const resHooks = [];
  const fakeAxios = {
    defaults: { baseURL: `${origin}/api/v1` },
    interceptors: {
      request: { use(fn) { reqHooks.push(fn); } },
      response: { use(fn) { resHooks.push(fn); } }
    }
  };
  mod.r(fakeAxios, () => {});
  return { origin, reqHooks, resHooks, exportRaw: exportMatch?.[1] || '', createdAt: Date.now() };
}

async function initComixSession(force = false, startOriginIdx = 0) {
  if (!force && cachedSession && (Date.now() - cachedSession.createdAt) < SESSION_TTL_MS) {
    return cachedSession;
  }
  if (sessionPromise) return sessionPromise;

  const orderedOrigins = [
    ...COMIX_ORIGINS.slice(startOriginIdx),
    ...COMIX_ORIGINS.slice(0, startOriginIdx)
  ];

  sessionPromise = (async () => {
    let lastErr = null;
    for (const origin of orderedOrigins) {
      try {
        const homeRes = await fetch(`${origin}/`, { headers: browserPageHeaders() });
        if (!homeRes.ok) throw new Error(`Comix homepage returned HTTP ${homeRes.status}`);
        const homeHtml = await homeRes.text();
        const mainSrc = homeHtml.match(/src="([^"]*main-[^"]+\.js)"/i)?.[1];
        if (!mainSrc) throw new Error('Comix main bundle not found');
        const mainUrl = mainSrc.startsWith('http') ? mainSrc : `${origin}${mainSrc.startsWith('/') ? '' : '/'}${mainSrc}`;
        const distBase = mainUrl.replace(/[^/]+$/, '');

        const mainJsRes = await fetch(mainUrl, {
          headers: {
            'User-Agent': COMIX_UA,
            'Accept': '*/*',
            'Accept-Language': 'en-US,en;q=0.9',
            'Referer': `${origin}/`
          }
        });
        if (!mainJsRes.ok) throw new Error(`Main JS HTTP ${mainJsRes.status}`);
        const mainJs = await mainJsRes.text();
        const secFile = mainJs.match(/["'`](\.\/)?(secure-[^"'`]+\.js)["'`]/)?.[2];
        if (!secFile) throw new Error('Comix security module not found');

        const secRes = await fetch(`${distBase}${secFile}`, {
          headers: {
            'User-Agent': COMIX_UA,
            'Accept': '*/*',
            'Accept-Language': 'en-US,en;q=0.9',
            'Referer': `${origin}/`
          }
        });
        if (!secRes.ok) throw new Error(`Security module HTTP ${secRes.status}`);
        const secJs = await secRes.text();
        latestSecureCode = secJs;

        const session = buildSecureVmSession(secJs, origin);
        cachedSession = session;
        return session;
      } catch (err) {
        lastErr = err;
      }
    }
    if (bundledSecureCode) {
      const fallbackOrigin = orderedOrigins[0] || COMIX_ORIGINS[0];
      const session = buildSecureVmSession(bundledSecureCode, fallbackOrigin);
      session.usedFallbackBundle = true;
      cachedSession = session;
      return session;
    }
    throw lastErr || new Error('Could not initialize Comix API client');
  })().finally(() => {
    sessionPromise = null;
  });

  return sessionPromise;
}

function classify403Error(status, errText, origin) {
  const txt = String(errText || '');
  if (txt.includes('captcha_required')) {
    const e = new Error('Comix temporarily rate-limited requests from this server IP (captcha required).');
    e.statusCode = 403;
    e.isCaptcha = true;
    e.fallbackToBrowser = true;
    return e;
  }
  if (/cf-browser-verification|just a moment|attention required|cloudflare/i.test(txt)) {
    const e = new Error(`Comix (${origin}) blocked this server IP with Cloudflare HTTP 403.`);
    e.statusCode = 403;
    e.isCloudflare = true;
    e.fallbackToBrowser = true;
    return e;
  }
  const e = new Error(`Comix API returned HTTP 403 (${origin})`);
  e.statusCode = 403;
  e.fallbackToBrowser = true;
  return e;
}

async function performComixRequest(apiPath, params = {}, attempt = 0) {
  const originIdx = attempt % COMIX_ORIGINS.length;
  const session = await initComixSession(attempt > 0, originIdx);
  let cfg = {
    url: apiPath.startsWith('/') ? apiPath : `/${apiPath}`,
    method: 'get',
    baseURL: `${session.origin}/api/v1`,
    params: { ...params },
    headers: {}
  };
  for (const h of session.reqHooks) {
    cfg = await h(cfg);
  }
  const u = new URL(`${cfg.baseURL || ''}${cfg.url}`);
  for (const [k, v] of Object.entries(cfg.params || {})) {
    if (Array.isArray(v)) {
      v.forEach(x => u.searchParams.append(`${k}[]`, String(x)));
    } else if (v !== undefined && v !== null) {
      u.searchParams.set(k, String(v));
    }
  }

  const res = await fetch(u.toString(), {
    headers: {
      ...cfg.headers,
      'User-Agent': COMIX_UA,
      'Origin': session.origin,
      'Referer': `${session.origin}/`,
      'X-Requested-With': 'XMLHttpRequest',
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9',
      'Sec-Fetch-Dest': 'empty',
      'Sec-Fetch-Mode': 'cors',
      'Sec-Fetch-Site': 'same-origin'
    }
  });

  if (res.status === 403 || res.status === 429) {
    const errText = await res.text().catch(() => '');
    if (attempt + 1 < COMIX_ORIGINS.length) {
      cachedSession = null;
      await sleep(250 * (attempt + 1));
      return performComixRequest(apiPath, params, attempt + 1);
    }
    if (res.status === 429) {
      const e = new Error('Comix rate-limited requests (HTTP 429). Please wait a moment and try again.');
      e.statusCode = 429;
      e.fallbackToBrowser = true;
      throw e;
    }
    throw classify403Error(res.status, errText, session.origin);
  }
  if (!res.ok) {
    throw new Error(`Comix API returned HTTP ${res.status}`);
  }

  const ab = await res.arrayBuffer();
  let parsedData;
  if (cfg.responseType === 'arraybuffer') {
    let resp = {
      status: res.status,
      headers: Object.fromEntries(res.headers.entries()),
      config: cfg,
      data: ab,
      request: {}
    };
    for (const h of session.resHooks) {
      resp = await h(resp);
    }
    parsedData = resp.data;
    if (parsedData instanceof ArrayBuffer || ArrayBuffer.isView(parsedData)) {
      const buf = ArrayBuffer.isView(parsedData)
        ? Buffer.from(parsedData.buffer, parsedData.byteOffset, parsedData.byteLength)
        : Buffer.from(parsedData);
      parsedData = JSON.parse(buf.toString('utf8'));
    }
  } else {
    parsedData = JSON.parse(Buffer.from(ab).toString('utf8'));
  }

  if (parsedData && typeof parsedData === 'object' && 'result' in parsedData) {
    return parsedData.result;
  }
  return parsedData;
}

function callComixApi(apiPath, params = {}) {
  return enqueueComixTask(() => performComixRequest(apiPath, params, 0));
}

module.exports = {
  COMIX_ORIGINS,
  callComixApi,
  buildSecureVmSession,
  classify403Error,
  getLatestSecureCode: () => latestSecureCode || bundledSecureCode
};
