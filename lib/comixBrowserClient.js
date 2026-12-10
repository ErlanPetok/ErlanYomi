(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./altSourcesParser'),
      require('./comixSecureFallback')
    );
  } else {
    root.ErlanComixBrowser = factory(
      root.ErlanAltSourcesParser,
      root.ErlanComixSecureCode
    );
  }
})(typeof self !== 'undefined' ? self : this, function (altParser, defaultSecureCode) {
  const COMIX_ORIGINS = ['https://comix.li', 'https://comix.st', 'https://comix.ws'];
  const SESSION_TTL_MS = 45 * 60 * 1000;
  const MIN_REQUEST_GAP_MS = 180;

  const UNIFIED_TO_COMIX_TAG = {
    yuri: '13',
    romance: '23',
    comedy: '9',
    drama: '11',
    fantasy: '12',
    isekai: '16',
    slice_of_life: '25',
    school_life: '',
    action: '6',
    supernatural: '',
    psychological: '22'
  };

  let cachedBrowserSession = null;
  let cachedSecureCode = typeof defaultSecureCode === 'string' ? defaultSecureCode : '';
  let requestChain = Promise.resolve();
  let lastRequestAt = 0;

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function enqueueTask(fn) {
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

  async function resolveSecureCode() {
    if (cachedSecureCode) return cachedSecureCode;
    if (typeof globalThis !== 'undefined' && typeof globalThis.ErlanComixSecureCode === 'string' && globalThis.ErlanComixSecureCode) {
      cachedSecureCode = globalThis.ErlanComixSecureCode;
      return cachedSecureCode;
    }
    if (typeof fetch === 'function') {
      try {
        const res = await fetch('./api/comix/secure-module');
        if (res.ok) {
          const data = await res.json();
          if (data && data.ok && typeof data.code === 'string' && data.code) {
            cachedSecureCode = data.code;
            return cachedSecureCode;
          }
        }
      } catch (_) {}
    }
    throw new Error('Comix browser security module unavailable');
  }

  function buildBrowserSession(secJs, origin) {
    const transformed = String(secJs || '').replace(/export\{[^}]+\};?\s*$/, buildReturnExprFromExport(secJs));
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

    const realNav = typeof navigator !== 'undefined' ? navigator : null;
    const realScreen = typeof screen !== 'undefined' ? screen : null;
    const realPerf = typeof performance !== 'undefined' ? performance : null;
    const realCrypto = typeof crypto !== 'undefined' ? crypto : null;

    const sandboxLocation = new URL(`${origin}/browse`);
    const sandboxLocalStorage = {
      _d: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const sandboxSessionStorage = {
      _d: {},
      getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
      setItem(k, v) { this._d[k] = String(v); },
      removeItem(k) { delete this._d[k]; }
    };
    const sandboxDocument = {
      addEventListener: noop,
      removeEventListener: noop,
      createElement: mkEl,
      querySelector: () => null,
      querySelectorAll: () => [],
      head: mkEl('head'),
      body: mkEl('body'),
      documentElement: mkEl('html'),
      cookie: '',
      domain: sandboxLocation.hostname,
      referrer: `${origin}/`
    };
    const sandboxNavigator = {
      appCodeName: realNav?.appCodeName || 'Mozilla',
      appName: realNav?.appName || 'Netscape',
      appVersion: realNav?.appVersion || '5.0',
      userAgent: realNav?.userAgent || 'Mozilla/5.0',
      language: realNav?.language || 'en-US',
      languages: Array.isArray(realNav?.languages) ? realNav.languages.slice() : ['en-US', 'en'],
      platform: realNav?.platform || 'Win32',
      product: realNav?.product || 'Gecko',
      vendor: realNav?.vendor || 'Google Inc.',
      hardwareConcurrency: realNav?.hardwareConcurrency || 4,
      deviceMemory: realNav?.deviceMemory || 8,
      webdriver: false
    };
    const sandboxScreen = {
      width: realScreen?.width || 1920,
      height: realScreen?.height || 1080,
      colorDepth: realScreen?.colorDepth || 24
    };

    const g = typeof globalThis !== 'undefined' ? globalThis : {};
    const sandbox = {
      console: g.console,
      setTimeout: noop,
      clearTimeout: noop,
      setInterval: noop,
      clearInterval: noop,
      Array, Object, String, Number, Boolean, RegExp, Date, Math, JSON,
      Error, TypeError, RangeError, ReferenceError, SyntaxError,
      Map, Set, WeakMap, WeakSet, Promise,
      Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array,
      ArrayBuffer, DataView, Function, Symbol, Reflect, Proxy, BigInt, Intl,
      Blob: g.Blob,
      File: g.File,
      Response: g.Response,
      Request: g.Request,
      Headers: g.Headers,
      ReadableStream: g.ReadableStream,
      WritableStream: g.WritableStream,
      TransformStream: g.TransformStream,
      DecompressionStream: g.DecompressionStream,
      CompressionStream: g.CompressionStream,
      parseInt, parseFloat, isNaN, isFinite,
      encodeURIComponent, decodeURIComponent, encodeURI, decodeURI, escape, unescape,
      atob: g.atob ? (s) => g.atob(s) : undefined,
      btoa: g.btoa ? (s) => g.btoa(s) : undefined,
      TextEncoder: g.TextEncoder,
      TextDecoder: g.TextDecoder,
      URL,
      URLSearchParams,
      crypto: realCrypto,
      performance: realPerf || { now: () => Date.now() },
      navigator: sandboxNavigator,
      location: sandboxLocation,
      screen: sandboxScreen,
      localStorage: sandboxLocalStorage,
      sessionStorage: sandboxSessionStorage,
      document: sandboxDocument
    };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    sandbox.globalThis = sandbox;

    const factoryFn = new Function(
      'window',
      'globalThis',
      'self',
      'document',
      'location',
      'localStorage',
      'sessionStorage',
      'navigator',
      'screen',
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      transformed
    );
    const mod = factoryFn.call(
      sandbox,
      sandbox,
      sandbox,
      sandbox,
      sandboxDocument,
      sandboxLocation,
      sandboxLocalStorage,
      sandboxSessionStorage,
      sandboxNavigator,
      sandboxScreen,
      noop,
      noop,
      noop,
      noop
    );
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
    return { origin, reqHooks, resHooks, createdAt: Date.now() };
  }

  async function getBrowserSession(originIdx = 0, force = false) {
    const origin = COMIX_ORIGINS[originIdx % COMIX_ORIGINS.length] || COMIX_ORIGINS[0];
    if (
      !force
      && cachedBrowserSession
      && cachedBrowserSession.origin === origin
      && (Date.now() - cachedBrowserSession.createdAt) < SESSION_TTL_MS
    ) {
      return cachedBrowserSession;
    }
    const secJs = await resolveSecureCode();
    const session = buildBrowserSession(secJs, origin);
    cachedBrowserSession = session;
    return session;
  }

  async function performBrowserRequest(apiPath, params = {}, attempt = 0) {
    const originIdx = attempt % COMIX_ORIGINS.length;
    const session = await getBrowserSession(originIdx, attempt > 0);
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

    // Simple CORS GET (no custom headers) so browser passes Access-Control-Allow-Origin: * cleanly
    const res = await fetch(u.toString(), {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    });

    if (res.status === 403 || res.status === 429) {
      if (attempt + 1 < COMIX_ORIGINS.length) {
        cachedBrowserSession = null;
        await sleep(220 * (attempt + 1));
        return performBrowserRequest(apiPath, params, attempt + 1);
      }
      throw new Error(`Comix API returned HTTP ${res.status}`);
    }
    if (!res.ok) {
      throw new Error(`Comix API returned HTTP ${res.status}`);
    }

    const ab = await res.arrayBuffer();
    const headersObj = {};
    res.headers.forEach((val, key) => { headersObj[key.toLowerCase()] = val; });

    function tryDecodeArrayBuffer(buf) {
      const bytes = ArrayBuffer.isView(buf)
        ? new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
        : new Uint8Array(buf);
      const txt = new TextDecoder('utf-8').decode(bytes).trim();
      if (!txt || (txt[0] !== '{' && txt[0] !== '[')) return null;
      return JSON.parse(txt);
    }

    async function runResHooksWithHeaders(hdrs) {
      let resp = {
        status: res.status,
        headers: hdrs,
        config: cfg,
        data: ab.slice(0),
        request: {}
      };
      for (const h of session.resHooks) {
        resp = await h(resp);
      }
      if (resp.data instanceof ArrayBuffer || ArrayBuffer.isView(resp.data)) {
        const json = tryDecodeArrayBuffer(resp.data);
        if (json !== null) return json;
        throw new Error('Encrypted payload was not decoded');
      }
      return resp.data;
    }

    let parsedData = null;
    if (cfg.responseType === 'arraybuffer') {
      const plainJson = !headersObj['x-enc'] && !/octet-stream/i.test(headersObj['content-type'] || '')
        ? (() => { try { return tryDecodeArrayBuffer(ab); } catch (_) { return null; } })()
        : null;
      if (plainJson !== null) {
        parsedData = plainJson;
      } else {
        const candidateHeaders = headersObj['x-enc']
          ? [headersObj]
          : ['3', '2', '1'].map(enc => ({ ...headersObj, 'x-enc': enc }));
        let lastDecodeErr = null;
        for (const hdrs of candidateHeaders) {
          try {
            parsedData = await runResHooksWithHeaders(hdrs);
            break;
          } catch (err) {
            lastDecodeErr = err;
          }
        }
        if (parsedData === null) {
          const fallbackJson = (() => { try { return tryDecodeArrayBuffer(ab); } catch (_) { return null; } })();
          if (fallbackJson !== null) parsedData = fallbackJson;
          else throw lastDecodeErr || new Error('Could not decode Comix response');
        }
      }
    } else {
      parsedData = JSON.parse(new TextDecoder('utf-8').decode(new Uint8Array(ab)));
    }

    const unwrapped = (parsedData && typeof parsedData === 'object' && 'result' in parsedData)
      ? parsedData.result
      : parsedData;
    return { data: unwrapped, origin: session.origin };
  }

  function callBrowserApi(apiPath, params = {}) {
    return enqueueTask(() => performBrowserRequest(apiPath, params, 0));
  }

  function getParser() {
    const p = altParser || (typeof globalThis !== 'undefined' ? globalThis.ErlanAltSourcesParser : null);
    if (!p) throw new Error('Alt sources parser unavailable');
    return p;
  }

  function normalizeComixTag(rawTag, fromUnified = false) {
    const s = String(rawTag || '').trim();
    if (!s) return '';
    if (/^\d+$/.test(s)) return s;
    const key = s.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(UNIFIED_TO_COMIX_TAG, key)) {
      return UNIFIED_TO_COMIX_TAG[key];
    }
    if (fromUnified) return '';
    return s.replace(/[^0-9]/g, '');
  }

  async function fetchComixListDirect(query = {}, opts = {}) {
    const parser = getParser();
    const q = String(query.q || '').trim();
    const rawTag = normalizeComixTag(query.tag, !!opts.fromUnified);
    const params = {
      limit: 18,
      content_rating: ['safe', 'suggestive']
    };
    if (q) {
      params.keyword = q;
    } else {
      params['order[follows_total]'] = 'desc';
    }
    if (rawTag) {
      params.genres_in = [rawTag];
      params.genres_mode = 'and';
    }
    const { data, origin } = await callBrowserApi('/manga', params);
    const items = parser.parseComixListItems(data, origin).slice(0, 18);
    return {
      ok: true,
      source: 'comix',
      q,
      tag: rawTag,
      fetchedAt: Date.now(),
      mangas: items,
      directBrowser: true
    };
  }

  async function fetchComixSeriesDirect(hid) {
    const parser = getParser();
    const clean = String(hid || '').trim().replace(/^\/+|\/+$/g, '');
    if (!/^[a-z0-9_-]{2,24}$/i.test(clean)) {
      throw new Error('Invalid Comix series ID');
    }
    const [detailRes, page1Res] = await Promise.all([
      callBrowserApi(`/manga/${encodeURIComponent(clean)}`),
      callBrowserApi(`/manga/${encodeURIComponent(clean)}/chapters`, {
        page: 1,
        limit: 100,
        'order[number]': 'asc'
      })
    ]);
    const origin = detailRes.origin || page1Res.origin || COMIX_ORIGINS[0];
    const page1 = page1Res.data;
    const allChapters = [...(page1?.items || [])];
    const lastPage = Math.min(Number(page1?.meta?.lastPage || 1), 8);
    for (let p = 2; p <= lastPage; p++) {
      try {
        await sleep(120);
        const r = await callBrowserApi(`/manga/${encodeURIComponent(clean)}/chapters`, {
          page: p,
          limit: 100,
          'order[number]': 'asc'
        });
        if (r?.data?.items?.length) allChapters.push(...r.data.items);
      } catch (_) {
        break;
      }
    }
    const parsed = parser.parseComixSeriesData(detailRes.data, allChapters, clean, origin);
    if (!parsed || !parsed.totalChapters) {
      throw new Error('No chapters found on Comix');
    }
    return {
      ok: true,
      source: 'comix',
      fetchedAt: Date.now(),
      ...parsed,
      directBrowser: true
    };
  }

  async function fetchComixChapterDirect(chIdRaw) {
    const parser = getParser();
    const chId = String(chIdRaw || '').trim();
    if (!/^\d{1,15}$/.test(chId)) {
      throw new Error('Invalid Comix chapter ID');
    }
    const { data } = await callBrowserApi(`/chapters/${chId}`);
    const urls = parser.parseComixPageUrls(data);
    if (!urls.length) throw new Error('No pages found for Comix chapter');
    return {
      ok: true,
      source: 'comix',
      chapterId: chId,
      fetchedAt: Date.now(),
      dataUrls: urls,
      dataSaverUrls: urls,
      directBrowser: true
    };
  }

  return {
    COMIX_ORIGINS,
    UNIFIED_TO_COMIX_TAG,
    normalizeComixTag,
    buildBrowserSession,
    fetchComixListDirect,
    fetchComixSeriesDirect,
    fetchComixChapterDirect,
    setSecureCodeForTest(code) { cachedSecureCode = String(code || ''); cachedBrowserSession = null; }
  };
});
