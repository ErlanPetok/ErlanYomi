const express = require('express');
const path = require('path');
const { Readable } = require('stream');
const { extractDriveFolderId } = require('./lib/driveParser');
const { DEFAULT_DRIVE_FOLDER_ID, crawlDriveRoot } = require('./lib/driveCrawler');
const {
  pickBestTitle,
  pickCoverUrl,
  extractAuthorName,
  pickDescription,
  extractTags,
  buildMangaDexVolumes,
  buildAtHomePageUrls,
  expandMangaDexLangFilter,
  summarizeFeedLanguages,
  isAllowedAtHomeUrl
} = require('./lib/mangadexParser');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const DRIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const MD_LIST_TTL_MS = 5 * 60 * 1000;
const MD_AT_HOME_TTL_MS = 8 * 60 * 1000;
const MD_TAGS_TTL_MS = 12 * 60 * 60 * 1000;

const driveFolderCache = new Map();
const mdListCache = new Map();
const mdMangaCache = new Map();
const mdChapterCache = new Map();
let mdTagsCache = null;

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

async function getHostedSummaryForLangs(mangaId, langFilters) {
  const params = new URLSearchParams();
  params.set('limit', '1');
  for (const l of langFilters) params.append('translatedLanguage[]', l);
  params.set('includeExternalUrl', '0');
  params.append('contentRating[]', 'safe');
  params.append('contentRating[]', 'suggestive');
  params.set('order[chapter]', 'desc');
  const j = await fetchJson(`https://api.mangadex.org/manga/${encodeURIComponent(mangaId)}/feed?${params.toString()}`);
  const first = (j.data || [])[0];
  const pages = Number(first?.attributes?.pages || 0);
  const total = Number(j.total || 0);
  return {
    hostedChapters: pages > 0 ? total : 0,
    latestChapter: first?.attributes?.chapter ? String(first.attributes.chapter) : null
  };
}

async function getAllLangBreakdown(mangaId, metaAttrs) {
  const params = new URLSearchParams();
  params.set('limit', '500');
  params.append('contentRating[]', 'safe');
  params.append('contentRating[]', 'suggestive');
  params.set('order[chapter]', 'desc');
  const feedJson = await fetchJson(`https://api.mangadex.org/manga/${encodeURIComponent(mangaId)}/feed?${params.toString()}`);
  const summary = summarizeFeedLanguages(feedJson.data || []);
  const metaLast = metaAttrs?.lastChapter ? String(metaAttrs.lastChapter).trim() : null;
  let latestOverall = summary.latestOverall;
  if (metaLast && (!latestOverall || Number(metaLast) > Number(latestOverall))) {
    latestOverall = metaLast;
  }
  return {
    originalLanguage: metaAttrs?.originalLanguage || null,
    latestOverall,
    langStats: summary.langs
  };
}

app.get('/api/mangadex/tags', async (req, res) => {
  try {
    if (mdTagsCache && (Date.now() - mdTagsCache.fetchedAt) < MD_TAGS_TTL_MS) {
      return res.json(mdTagsCache);
    }
    const json = await fetchJson('https://api.mangadex.org/manga/tag');
    const order = { genre: 0, theme: 1, format: 2, content: 3 };
    const tags = (json.data || [])
      .map(t => {
        const nameObj = t?.attributes?.name;
        const name = nameObj ? (nameObj.en || Object.values(nameObj).find(Boolean) || '') : '';
        const group = t?.attributes?.group ? String(t.attributes.group) : 'tag';
        return { id: String(t.id || ''), name: String(name).trim(), group };
      })
      .filter(t => t.id && t.name && (t.group === 'genre' || t.group === 'theme' || t.group === 'format'))
      .sort((a, b) => ((order[a.group] ?? 9) - (order[b.group] ?? 9)) || a.name.localeCompare(b.name));
    mdTagsCache = { ok: true, fetchedAt: Date.now(), tags };
    res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
    res.json(mdTagsCache);
  } catch (err) {
    console.error('MangaDex tags error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not load MangaDex tags' });
  }
});

app.get('/api/mangadex/list', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const rawLang = String(req.query.lang || 'en').trim();
    const lang = /^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(rawLang) ? rawLang.toLowerCase() : 'en';
    const langFilters = expandMangaDexLangFilter(lang);
    const rawTag = String(req.query.tag || '').trim();
    const tagIds = rawTag
      .split(',')
      .map(s => s.trim())
      .filter(s => /^[0-9a-f-]{20,40}$/i.test(s))
      .slice(0, 5);
    const limit = Math.min(24, Math.max(1, parseInt(req.query.limit, 10) || 18));
    const cacheKey = `v3|${lang}|${limit}|${tagIds.join(',')}|${q.toLowerCase()}`;
    const hit = mdListCache.get(cacheKey);
    if (hit && (Date.now() - hit.fetchedAt) < MD_LIST_TTL_MS) {
      return res.json(hit);
    }

    const params = new URLSearchParams();
    params.set('limit', q ? '12' : '24');
    params.append('includes[]', 'cover_art');
    params.append('includes[]', 'author');
    if (!q) {
      for (const l of langFilters) params.append('availableTranslatedLanguage[]', l);
      params.set('hasAvailableChapters', 'true');
    }
    for (const tid of tagIds) params.append('includedTags[]', tid);
    params.append('contentRating[]', 'safe');
    params.append('contentRating[]', 'suggestive');
    if (q) {
      params.set('title', q);
    }
    params.set('order[followedCount]', 'desc');

    const json = await fetchJson(`https://api.mangadex.org/manga?${params.toString()}`);
    const rawItems = json.data || [];

    const checked = await Promise.all(rawItems.map(async item => {
      let summary = { hostedChapters: 0, latestChapter: null };
      try {
        summary = await getHostedSummaryForLangs(item.id, langFilters);
      } catch (_) {}
      return {
        item,
        hostedChapters: summary.hostedChapters,
        latestChapter: summary.latestChapter
      };
    }));

    const mangas = checked
      .filter(x => x.hostedChapters > 0)
      .slice(0, limit)
      .map(({ item, hostedChapters, latestChapter }) => {
        const tags = extractTags(item);
        return {
          id: item.id,
          title: pickBestTitle(item.attributes?.title, item.attributes?.altTitles),
          author: extractAuthorName(item),
          description: pickDescription(item.attributes?.description),
          genres: tags.map(t => t.name),
          tags,
          status: item.attributes?.status || '',
          year: item.attributes?.year || null,
          originalLanguage: item.attributes?.originalLanguage || null,
          lastChapter: item.attributes?.lastChapter || null,
          hostedChapters,
          latestChapter,
          coverUrl: pickCoverUrl(item, '256'),
          coverLargeUrl: pickCoverUrl(item, '512')
        };
      });

    let unavailableMatches = [];
    if (q || tagIds.length) {
      const noHosted = checked.filter(x => x.hostedChapters === 0).slice(0, 5);
      unavailableMatches = await Promise.all(noHosted.map(async ({ item }) => {
        let breakdown = { originalLanguage: item.attributes?.originalLanguage || null, latestOverall: item.attributes?.lastChapter || null, langStats: [] };
        try {
          breakdown = await getAllLangBreakdown(item.id, item.attributes);
        } catch (_) {}
        const tags = extractTags(item);
        return {
          id: item.id,
          title: pickBestTitle(item.attributes?.title, item.attributes?.altTitles),
          author: extractAuthorName(item),
          description: pickDescription(item.attributes?.description),
          genres: tags.map(t => t.name),
          tags,
          status: item.attributes?.status || '',
          year: item.attributes?.year || null,
          coverUrl: pickCoverUrl(item, '256'),
          coverLargeUrl: pickCoverUrl(item, '512'),
          originalLanguage: breakdown.originalLanguage,
          latestOverall: breakdown.latestOverall,
          langStats: breakdown.langStats
        };
      }));
      unavailableMatches = unavailableMatches.filter(x => x.langStats.length > 0 || x.latestOverall);
    }

    const payload = { ok: true, lang, q, tag: tagIds.join(','), fetchedAt: Date.now(), mangas, unavailableMatches };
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
    const langFilters = expandMangaDexLangFilter(lang);
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = `v2|${mangaId}|${lang}`;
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
      for (const l of langFilters) params.append('translatedLanguage[]', l);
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
    let breakdown = null;
    if (!built.volumes.length) {
      try {
        breakdown = await getAllLangBreakdown(mangaId, meta.attributes);
      } catch (_) {}
    }
    const metaTags = extractTags(meta);
    const payload = {
      ok: true,
      lang,
      fetchedAt: Date.now(),
      manga: {
        id: meta.id,
        title: pickBestTitle(meta.attributes?.title, meta.attributes?.altTitles),
        author: extractAuthorName(meta),
        description: pickDescription(meta.attributes?.description),
        genres: metaTags.map(t => t.name),
        tags: metaTags,
        status: meta.attributes?.status || '',
        year: meta.attributes?.year || null,
        originalLanguage: meta.attributes?.originalLanguage || null,
        lastChapter: meta.attributes?.lastChapter || null,
        coverUrl: pickCoverUrl(meta, '512') || pickCoverUrl(meta, '256')
      },
      ...built,
      ...(breakdown ? { langStats: breakdown.langStats, latestOverall: breakdown.latestOverall } : {})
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
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const hit = mdChapterCache.get(chapterId);
    if (!refresh && hit && (Date.now() - hit.fetchedAt) < MD_AT_HOME_TTL_MS) {
      return res.json(hit);
    }

    const atHome = await fetchJson(`https://api.mangadex.org/at-home/server/${encodeURIComponent(chapterId)}?forcePort443=true`);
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

app.get('/api/mangadex/page', async (req, res) => {
  const target = String(req.query.url || '').trim();
  if (!isAllowedAtHomeUrl(target)) {
    return res.status(400).json({ error: 'Invalid MangaDex page URL' });
  }
  try {
    const upstream = await fetch(target, {
      headers: {
        'User-Agent': 'ErlanYomi/1.0 (+https://github.com/ErlanPetok/ErlanYomi)',
        'Referer': 'https://mangadex.org/'
      }
    });
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream page returned ${upstream.status}` });
    }
    const ctype = upstream.headers.get('content-type') || 'image/jpeg';
    const clen = upstream.headers.get('content-length');
    res.setHeader('Content-Type', ctype.startsWith('image/') ? ctype : 'image/jpeg');
    if (clen) res.setHeader('Content-Length', clen);
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    if (upstream.body && typeof Readable.fromWeb === 'function') {
      const nodeStream = Readable.fromWeb(upstream.body);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      return nodeStream.pipe(res);
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.send(buf);
  } catch (err) {
    console.error('MangaDex page proxy error:', err);
    if (!res.headersSent) {
      return res.status(502).json({ error: 'Could not stream MangaDex page' });
    }
    return res.end();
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
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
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
