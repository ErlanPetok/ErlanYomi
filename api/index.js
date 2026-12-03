const app = require('../server');

function restoreVercelApiUrl(rawUrl) {
  const url = new URL(rawUrl || '/', 'http://localhost');
  if (url.searchParams.has('__vpath')) {
    const rawParts = url.searchParams.getAll('__vpath');
    url.searchParams.delete('__vpath');
    const joined = rawParts
      .map(s => String(s || '').replace(/^\/+|\/+$/g, ''))
      .filter(Boolean)
      .join('/');
    const cleanPath = joined ? `/api/${joined}` : '/api';
    const qs = url.searchParams.toString();
    return qs ? `${cleanPath}?${qs}` : cleanPath;
  }
  return rawUrl;
}

function handler(req, res) {
  req.url = restoreVercelApiUrl(req.url);
  return app(req, res);
}

handler.restoreVercelApiUrl = restoreVercelApiUrl;
module.exports = handler;
