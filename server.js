const express = require('express');
const path = require('path');
const { extractDriveFolderId } = require('./lib/driveParser');
const { DEFAULT_DRIVE_FOLDER_ID, crawlDriveRoot } = require('./lib/driveCrawler');
const {
  pickBestTitle,
  pickCoverUrl,
  extractAuthorName,
  buildMangaDexVolumes,
  buildAtHomePageUrls
} = require('./lib/mangadexParser');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const DRIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const MD_LIST_TTL_MS = 5 * 60 * 1000;
const MD_AT_HOME_TTL_MS = 8 * 60 * 1000;

const driveFolderCache = new Map();
const mdListCache = new Map();
const mdMangaCache = new Map();
const mdChapterCache = new Map();

app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'ErlanYomi/1.0 (+https://github.com/ErlanPetok/ErlanYomi)',
      'Accept': 'application/json'
    }
  });
  if (!res.ok) {
    throw new Error(`Upstream API returned HTTP ${res.status}`);
  }
  return res.json();
}

async function getDriveManifest(folderId, forceRefresh) {
  const existing = driveFolderCache.get(folderId);
  if (!forceRefresh && existing && (Date.now() - existing.fetchedAt) < DRIVE_CACHE_TTL_MS) {
    return existing;
  }
  const data = await crawlDriveRoot(folderId);
  driveFolderCache.set(folderId, data);
  return data;
}

app.get('/api/drive-manga', async (req, res) => {
  try {
    const raw = req.query.folderId ? String(req.query.folderId) : DEFAULT_DRIVE_FOLDER_ID;
    const folderId = extractDriveFolderId(raw) || DEFAULT_DRIVE_FOLDER_ID;
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const data = await getDriveManifest(folderId, refresh);
    res.json(data);
  } catch (err) {
    console.error('Drive manga fetch error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Failed to read Google Drive folder' });
  }
});

app.get('/api/drive-image/:fileId', async (req, res) => {
  const fileId = String(req.params.fileId || '').trim();
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(fileId)) {
    return res.status(400).json({ error: 'Invalid file ID' });
  }
  const candidates = [
    `https://lh3.googleusercontent.com/d/${encodeURIComponent(fileId)}=w2400`,
    `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`
  ];
  for (const target of candidates) {
    try {
      const upstream = await fetch(target, {
        headers: { 'User-Agent': 'Mozilla/5.0 ErlanYomi/1.0' }
      });
      if (!upstream.ok) continue;
      const ctype = upstream.headers.get('content-type') || 'image/jpeg';
      if (!ctype.startsWith('image/') && !ctype.includes('octet-stream')) continue;
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.setHeader('Content-Type', ctype.startsWith('image/') ? ctype : 'image/jpeg');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(buf);
    } catch (_) {}
  }
  return res.status(502).json({ error: 'Could not load Google Drive image' });
});

app.get('/api/mangadex/list', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const rawLang = String(req.query.lang || 'en').trim();
    const lang = /^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(rawLang) ? rawLang.toLowerCase() : 'en';
    const limit = Math.min(24, Math.max(1, parseInt(req.query.limit, 10) || 18));
    const cacheKey = `${lang}|${limit}|${q.toLowerCase()}`;
    const hit = mdListCache.get(cacheKey);
    if (hit && (Date.now() - hit.fetchedAt) < MD_LIST_TTL_MS) {
      return res.json(hit);
    }

    const fetchLimit = Math.min(40, Math.max(limit * 2, 24));
    const params = new URLSearchParams();
    params.set('limit', String(fetchLimit));
    params.append('includes[]', 'cover_art');
    params.append('includes[]', 'author');
    params.append('availableTranslatedLanguage[]', lang);
    params.set('hasAvailableChapters', 'true');
    params.append('contentRating[]', 'safe');
    params.append('contentRating[]', 'suggestive');
    if (q) {
      params.set('title', q);
    }
    params.set('order[followedCount]', 'desc');

    const json = await fetchJson(`https://api.mangadex.org/manga?${params.toString()}`);
    const candidates = json.data || [];
    const mangas = [];
    for (let i = 0; i < candidates.length && mangas.length < limit; i += 6) {
      const batch = candidates.slice(i, i + 6);
      const checked = await Promise.all(batch.map(async (item) => {
        let hostedChapters = null;
        let hasPages = true;
        try {
          const fp = new URLSearchParams();
          fp.set('limit', '3');
          fp.append('translatedLanguage[]', lang);
          fp.set('includeExternalUrl', '0');
          fp.append('contentRating[]', 'safe');
          fp.append('contentRating[]', 'suggestive');
          const feed = await fetchJson(`https://api.mangadex.org/manga/${encodeURIComponent(item.id)}/feed?${fp.toString()}`);
          const rows = feed.data || [];
          hostedChapters = Number(feed.total || rows.length || 0);
          hasPages = hostedChapters > 0 && rows.some(c => Number(c?.attributes?.pages || 0) > 0);
        } catch (_) {
          hasPages = false;
        }
        return { item, hostedChapters, hasPages };
      }));
      for (const { item, hostedChapters, hasPages } of checked) {
        if (!hasPages) continue;
        mangas.push({
          id: item.id,
          title: pickBestTitle(item.attributes?.title, item.attributes?.altTitles),
          author: extractAuthorName(item),
          status: item.attributes?.status || '',
          year: item.attributes?.year || null,
          hostedChapters,
          coverUrl: pickCoverUrl(item, '256'),
          coverLargeUrl: pickCoverUrl(item, '512')
        });
        if (mangas.length >= limit) break;
      }
    }

    const payload = { ok: true, lang, q, fetchedAt: Date.now(), mangas };
    if (mdListCache.size > 60) mdListCache.delete(mdListCache.keys().next().value);
    mdListCache.set(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error('MangaDex list error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not reach MangaDex' });
  }
});

app.get('/api/mangadex/manga/:mangaId', async (req, res) => {
  try {
    const mangaId = String(req.params.mangaId || '').trim();
    if (!/^[0-9a-f-]{20,40}$/i.test(mangaId)) {
      return res.status(400).json({ ok: false, error: 'Invalid MangaDex manga ID' });
    }
    const rawLang = String(req.query.lang || 'en').trim();
    const lang = /^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(rawLang) ? rawLang.toLowerCase() : 'en';
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = `${mangaId}|${lang}`;
    const hit = mdMangaCache.get(cacheKey);
    if (!refresh && hit && (Date.now() - hit.fetchedAt) < MD_LIST_TTL_MS) {
      return res.json(hit);
    }

    const metaJson = await fetchJson(
      `https://api.mangadex.org/manga/${encodeURIComponent(mangaId)}?includes[]=cover_art&includes[]=author`
    );
    const meta = metaJson.data;
    if (!meta) throw new Error('Manga not found on MangaDex');

    const allFeed = [];
    for (let offset = 0; offset < 1500; offset += 500) {
      const params = new URLSearchParams();
      params.set('limit', '500');
      params.set('offset', String(offset));
      params.append('translatedLanguage[]', lang);
      params.set('includeExternalUrl', '0');
      params.append('contentRating[]', 'safe');
      params.append('contentRating[]', 'suggestive');
      params.set('order[volume]', 'asc');
      params.set('order[chapter]', 'asc');
      const feedJson = await fetchJson(
        `https://api.mangadex.org/manga/${encodeURIComponent(mangaId)}/feed?${params.toString()}`
      );
      const batch = feedJson.data || [];
      allFeed.push(...batch);
      if (batch.length < 500 || allFeed.length >= (feedJson.total || 0)) break;
    }

    const built = buildMangaDexVolumes(allFeed);
    const payload = {
      ok: true,
      lang,
      fetchedAt: Date.now(),
      manga: {
        id: meta.id,
        title: pickBestTitle(meta.attributes?.title, meta.attributes?.altTitles),
        author: extractAuthorName(meta),
        status: meta.attributes?.status || '',
        year: meta.attributes?.year || null,
        coverUrl: pickCoverUrl(meta, '512') || pickCoverUrl(meta, '256')
      },
      ...built
    };

    if (mdMangaCache.size > 80) mdMangaCache.delete(mdMangaCache.keys().next().value);
    mdMangaCache.set(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error('MangaDex manga feed error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not load MangaDex chapters' });
  }
});

app.get('/api/mangadex/chapter/:chapterId', async (req, res) => {
  try {
    const chapterId = String(req.params.chapterId || '').trim();
    if (!/^[0-9a-f-]{20,40}$/i.test(chapterId)) {
      return res.status(400).json({ ok: false, error: 'Invalid MangaDex chapter ID' });
    }
    const hit = mdChapterCache.get(chapterId);
    if (hit && (Date.now() - hit.fetchedAt) < MD_AT_HOME_TTL_MS) {
      return res.json(hit);
    }

    const atHome = await fetchJson(`https://api.mangadex.org/at-home/server/${encodeURIComponent(chapterId)}`);
    const dataSaverUrls = buildAtHomePageUrls(atHome, true);
    const dataUrls = buildAtHomePageUrls(atHome, false);
    if (!dataSaverUrls.length && !dataUrls.length) {
      throw new Error('No hosted page images found for this chapter');
    }

    const payload = {
      ok: true,
      chapterId,
      fetchedAt: Date.now(),
      dataSaverUrls,
      dataUrls
    };
    if (mdChapterCache.size > 120) mdChapterCache.delete(mdChapterCache.keys().next().value);
    mdChapterCache.set(chapterId, payload);
    res.json(payload);
  } catch (err) {
    console.error('MangaDex chapter error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not resolve chapter pages' });
  }
});

app.get('/api/mangadex/cover/:mangaId/:fileName', async (req, res) => {
  const mangaId = String(req.params.mangaId || '').trim();
  const fileName = String(req.params.fileName || '').trim();
  if (!/^[0-9a-f-]{20,40}$/i.test(mangaId) || !/^[a-zA-Z0-9._-]+$/.test(fileName)) {
    return res.status(400).json({ error: 'Invalid cover parameters' });
  }
  const target = `https://uploads.mangadex.org/covers/${encodeURIComponent(mangaId)}/${encodeURIComponent(fileName)}`;
  try {
    const upstream = await fetch(target, {
      headers: {
        'User-Agent': 'ErlanYomi/1.0 (+https://github.com/ErlanPetok/ErlanYomi)',
        'Referer': 'https://mangadex.org/'
      }
    });
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream cover returned ${upstream.status}` });
    }
    const ctype = upstream.headers.get('content-type') || 'image/jpeg';
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', ctype.startsWith('image/') ? ctype : 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(buf);
  } catch (err) {
    console.error('MangaDex cover error:', err);
    return res.status(502).json({ error: 'Could not load MangaDex cover' });
  }
});

const STATIC_ASSETS = [
  ['/lib/analytics.js', path.join(__dirname, 'lib', 'analytics.js'), 'application/javascript; charset=utf-8'],
  ['/lib/driveParser.js', path.join(__dirname, 'lib', 'driveParser.js'), 'application/javascript; charset=utf-8'],
  ['/lib/mangadexParser.js', path.join(__dirname, 'lib', 'mangadexParser.js'), 'application/javascript; charset=utf-8'],
  ['/lib/default-drive-catalog.json', path.join(__dirname, 'lib', 'default-drive-catalog.json'), 'application/json; charset=utf-8'],
  ['/sw.js', path.join(__dirname, 'sw.js'), 'application/javascript; charset=utf-8'],
  ['/manifest.webmanifest', path.join(__dirname, 'manifest.webmanifest'), 'application/manifest+json; charset=utf-8'],
  ['/icon-192.png', path.join(__dirname, 'icon-192.png'), 'image/png'],
  ['/icon-512.png', path.join(__dirname, 'icon-512.png'), 'image/png']
];

for (const [routePath, filePath, contentType] of STATIC_ASSETS) {
  app.get(routePath, (req, res) => {
    res.setHeader('Content-Type', contentType);
    res.sendFile(filePath);
  });
}

app.use(express.static(__dirname, {
  setHeaders(res, filePath) {
    if (filePath.endsWith('.webmanifest')) {
      res.setHeader('Content-Type', 'application/manifest+json');
    }
  }
}));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

if (require.main === module) {
  app.listen(PORT, HOST, () => {
    console.log(`ErlanYomi listening on http://${HOST}:${PORT}`);
    getDriveManifest(DEFAULT_DRIVE_FOLDER_ID, false).catch(err => {
      console.warn('Background Drive prewarm skipped:', err.message);
    });
  });
}

module.exports = app;
