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
const {
  WEEBCENTRAL_TAGS,
  DYNASTY_TAGS,
  MANGAKATANA_TAGS,
  LILYMANGA_TAGS,
  COMIX_TAGS,
  parseWeebCentralSearchHtml,
  parseWeebCentralSeriesHtml,
  parseWeebCentralChaptersHtml,
  parseWeebCentralPageUrls,
  parseDynastySearchHtml,
  parseDynastySeriesJson,
  parseDynastyChapterPages,
  parseMangaKatanaListHtml,
  parseMangaKatanaSeriesHtml,
  parseMangaKatanaPageUrls,
  parseLilyMangaListHtml,
  parseLilyMangaSeriesHtml,
  parseLilyMangaPageUrls,
  parseComixListItems,
  parseComixSeriesData,
  parseComixPageUrls,
  rankMultiSourceResults,
  isAllowedAltImageUrl
} = require('./lib/altSourcesParser');
const { COMIX_ORIGINS, callComixApi, getLatestSecureCode } = require('./lib/comixClient');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const DRIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const MD_LIST_TTL_MS = 5 * 60 * 1000;
const MD_AT_HOME_TTL_MS = 8 * 60 * 1000;
const MD_TAGS_TTL_MS = 12 * 60 * 60 * 1000;
const ALT_LIST_TTL_MS = 5 * 60 * 1000;
const ALT_MANGA_TTL_MS = 10 * 60 * 1000;
const ALT_CHAPTER_TTL_MS = 10 * 60 * 1000;

const driveFolderCache = new Map();
const mdListCache = new Map();
const mdMangaCache = new Map();
const mdChapterCache = new Map();
const altListCache = new Map();
const altMangaCache = new Map();
const altChapterCache = new Map();
let mdTagsCache = null;

app.use('/api', (req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

async function fetchJson(url, extraHeaders = {}) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'ErlanYomi/1.0 (+https://github.com/ErlanPetok/ErlanYomi)',
      'Accept': 'application/json',
      ...extraHeaders
    }
  });
  if (!res.ok) {
    throw new Error(`Upstream API returned HTTP ${res.status}`);
  }
  return res.json();
}

async function fetchText(url, extraHeaders = {}) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      ...extraHeaders
    }
  });
  if (!res.ok) {
    throw new Error(`Upstream page returned HTTP ${res.status}`);
  }
  return res.text();
}

async function fetchTextWithMeta(url, extraHeaders = {}) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      ...extraHeaders
    }
  });
  if (!res.ok) {
    throw new Error(`Upstream page returned HTTP ${res.status}`);
  }
  return { url: res.url || url, html: await res.text() };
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

async function fetchMangaDexList(query = {}) {
  const q = String(query.q || '').trim();
  const rawLang = String(query.lang || 'en').trim();
  const lang = /^[a-z]{2}(?:-[a-z]{2,4})?$/i.test(rawLang) ? rawLang.toLowerCase() : 'en';
  const langFilters = expandMangaDexLangFilter(lang);
  const rawTag = String(query.tag || '').trim();
  const tagIds = rawTag
    .split(',')
    .map(s => s.trim())
    .filter(s => /^[0-9a-f-]{20,40}$/i.test(s))
    .slice(0, 5);
  const limit = Math.min(24, Math.max(1, parseInt(query.limit, 10) || 18));
  const cacheKey = `v3|${lang}|${limit}|${tagIds.join(',')}|${q.toLowerCase()}`;
  const hit = mdListCache.get(cacheKey);
  if (hit && (Date.now() - hit.fetchedAt) < MD_LIST_TTL_MS) {
    return hit;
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
        source: 'mangadex',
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
        source: 'mangadex',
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

  const payload = { ok: true, source: 'mangadex', lang, q, tag: tagIds.join(','), fetchedAt: Date.now(), mangas, unavailableMatches };
  if (mdListCache.size > 60) mdListCache.delete(mdListCache.keys().next().value);
  mdListCache.set(cacheKey, payload);
  return payload;
}

app.get('/api/mangadex/list', async (req, res) => {
  try {
    res.json(await fetchMangaDexList(req.query));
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

app.get('/api/mangadex/all-groups/:mangaId', async (req, res) => {
  try {
    const mangaId = String(req.params.mangaId || '').trim();
    if (!/^[0-9a-f-]{20,40}$/i.test(mangaId)) {
      return res.status(400).json({ ok: false, error: 'Invalid MangaDex manga ID' });
    }
    const allFeed = [];
    for (let offset = 0; offset < 1500; offset += 500) {
      const params = new URLSearchParams();
      params.set('limit', '500');
      params.set('offset', String(offset));
      params.set('includeExternalUrl', '1');
      params.append('contentRating[]', 'safe');
      params.append('contentRating[]', 'suggestive');
      params.append('contentRating[]', 'erotica');
      params.set('order[volume]', 'asc');
      params.set('order[chapter]', 'asc');
      const feedJson = await fetchJson(
        `https://api.mangadex.org/manga/${encodeURIComponent(mangaId)}/feed?${params.toString()}`
      );
      const batch = feedJson.data || [];
      allFeed.push(...batch);
      if (batch.length < 500 || allFeed.length >= (feedJson.total || 0)) break;
    }

    const langMap = new Map();
    for (const item of allFeed) {
      const attr = item?.attributes;
      if (!attr) continue;
      const lang = String(attr.translatedLanguage || 'unknown').toLowerCase();
      if (!langMap.has(lang)) langMap.set(lang, { lang, count: 0, chapters: [], external: 0 });
      const entry = langMap.get(lang);
      entry.count++;
      if (attr.externalUrl) entry.external++;
      const chNum = attr.chapter !== null && attr.chapter !== undefined ? String(attr.chapter) : '?';
      if (entry.chapters.length < 35) entry.chapters.push(chNum);
    }

    res.json({
      ok: true,
      mangaId,
      totalChaptersFetched: allFeed.length,
      languages: [...langMap.values()]
    });
  } catch (err) {
    console.error('MangaDex all-groups error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not fetch all groups feed' });
  }
});

async function loadWeebCentralSeries(seriesId, slug = 'series', forceRefresh = false) {
  const cleanId = String(seriesId || '').trim();
  const cleanSlug = String(slug || 'series').trim() || 'series';
  if (!/^[A-Z0-9]{10,40}$/i.test(cleanId)) {
    throw new Error('Invalid WeebCentral series ID');
  }
  if (!/^[a-zA-Z0-9._-]+$/.test(cleanSlug)) {
    throw new Error('Invalid WeebCentral series slug');
  }
  const cacheKey = `wc|${cleanId}`;
  const hit = altMangaCache.get(cacheKey);
  if (!forceRefresh && hit && (Date.now() - hit.fetchedAt) < ALT_MANGA_TTL_MS) {
    return hit;
  }
  const wcHeaders = { 'Referer': 'https://weebcentral.com/' };
  const [seriesHtml, chaptersHtml] = await Promise.all([
    fetchText(`https://weebcentral.com/series/${encodeURIComponent(cleanId)}/${encodeURIComponent(cleanSlug)}`, wcHeaders),
    fetchText(`https://weebcentral.com/series/${encodeURIComponent(cleanId)}/full-chapter-list`, wcHeaders)
  ]);
  const meta = parseWeebCentralSeriesHtml(seriesHtml);
  const built = parseWeebCentralChaptersHtml(chaptersHtml);
  const genres = meta.genres || [];
  const fullId = `${cleanId}/${cleanSlug}`;
  const coverUrl = meta.coverUrl || `https://temp.compsci88.com/cover/normal/${cleanId}.webp`;
  const payload = {
    ok: true,
    source: 'weebcentral',
    fetchedAt: Date.now(),
    manga: {
      id: fullId,
      seriesId: cleanId,
      slug: cleanSlug,
      source: 'weebcentral',
      title: meta.title || cleanSlug.replace(/-/g, ' '),
      author: meta.author || '',
      description: meta.description || '',
      genres,
      tags: genres.map(g => ({ id: g, name: g, group: 'genre' })),
      status: meta.status || '',
      year: meta.year || null,
      coverUrl,
      coverLargeUrl: coverUrl
    },
    ...built
  };
  if (altMangaCache.size > 100) altMangaCache.delete(altMangaCache.keys().next().value);
  altMangaCache.set(cacheKey, payload);
  return payload;
}

async function loadDynastySeries(permalink, forceRefresh = false) {
  const clean = String(permalink || '').trim();
  if (!/^[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new Error('Invalid Dynasty Scans series permalink');
  }
  const cacheKey = `dyn|${clean}`;
  const hit = altMangaCache.get(cacheKey);
  if (!forceRefresh && hit && (Date.now() - hit.fetchedAt) < ALT_MANGA_TTL_MS) {
    return hit;
  }
  const json = await fetchJson(`https://dynasty-scans.com/series/${encodeURIComponent(clean)}.json`, {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    'Referer': 'https://dynasty-scans.com/'
  });
  const parsed = parseDynastySeriesJson(json, clean);
  if (!parsed) throw new Error('Dynasty Scans series not found');
  const payload = {
    ok: true,
    source: 'dynasty',
    fetchedAt: Date.now(),
    ...parsed
  };
  if (altMangaCache.size > 100) altMangaCache.delete(altMangaCache.keys().next().value);
  altMangaCache.set(cacheKey, payload);
  return payload;
}

app.get('/api/weebcentral/tags', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.json({
    ok: true,
    tags: WEEBCENTRAL_TAGS.map(name => ({ id: name, name, group: 'genre' }))
  });
});

async function fetchWeebCentralList(query = {}) {
  const q = String(query.q || '').trim();
  const rawTag = String(query.tag || '').trim();
  const tagList = rawTag.split(',').map(s => s.trim()).filter(s => WEEBCENTRAL_TAGS.includes(s)).slice(0, 4);
  const cacheKey = `wc|${tagList.join(',')}|${q.toLowerCase()}`;
  const hit = altListCache.get(cacheKey);
  if (hit && (Date.now() - hit.fetchedAt) < ALT_LIST_TTL_MS) {
    return hit;
  }

  const params = new URLSearchParams();
  params.set('sort', 'Popularity');
  params.set('order', 'Descending');
  params.set('display_mode', 'Full Display');
  params.set('limit', '18');
  if (q) params.set('text', q);
  for (const t of tagList) params.append('included_tag', t);

  const html = await fetchText(`https://weebcentral.com/search/data?${params.toString()}`, {
    'Referer': 'https://weebcentral.com/'
  });
  const parsed = parseWeebCentralSearchHtml(html).slice(0, 18);

  await Promise.all(parsed.slice(0, 8).map(async item => {
    try {
      const detail = await loadWeebCentralSeries(item.seriesId, item.slug, false);
      if (detail?.manga?.description) item.description = detail.manga.description;
      if (detail?.totalChapters) item.hostedChapters = detail.totalChapters;
      const lastVol = detail?.volumes?.[detail.volumes.length - 1];
      const lastCh = lastVol?.chapters?.[lastVol.chapters.length - 1];
      if (lastCh && lastCh.num !== undefined) item.latestChapter = String(lastCh.num);
    } catch (_) {}
  }));

  const payload = { ok: true, source: 'weebcentral', q, tag: tagList.join(','), fetchedAt: Date.now(), mangas: parsed };
  if (altListCache.size > 60) altListCache.delete(altListCache.keys().next().value);
  altListCache.set(cacheKey, payload);
  return payload;
}

app.get('/api/weebcentral/list', async (req, res) => {
  try {
    res.json(await fetchWeebCentralList(req.query));
  } catch (err) {
    console.error('WeebCentral list error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not reach WeebCentral' });
  }
});

app.get('/api/weebcentral/manga', async (req, res) => {
  try {
    const rawId = String(req.query.id || '').trim();
    const parts = rawId.split('/');
    const seriesId = parts[0] || '';
    const slug = parts.slice(1).join('-') || String(req.query.slug || 'series').trim();
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await loadWeebCentralSeries(seriesId, slug, refresh);
    res.json(payload);
  } catch (err) {
    console.error('WeebCentral manga error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not load WeebCentral series' });
  }
});

app.get('/api/weebcentral/manga/:seriesId/:slug?', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await loadWeebCentralSeries(req.params.seriesId, req.params.slug || 'series', refresh);
    res.json(payload);
  } catch (err) {
    console.error('WeebCentral manga error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not load WeebCentral series' });
  }
});

app.get('/api/weebcentral/chapter/:chapterId', async (req, res) => {
  try {
    const chapterId = String(req.params.chapterId || '').trim();
    if (!/^[A-Z0-9]{10,40}$/i.test(chapterId)) {
      return res.status(400).json({ ok: false, error: 'Invalid WeebCentral chapter ID' });
    }
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = `wc|${chapterId}`;
    const hit = altChapterCache.get(cacheKey);
    if (!refresh && hit && (Date.now() - hit.fetchedAt) < ALT_CHAPTER_TTL_MS) {
      return res.json(hit);
    }
    const html = await fetchText(
      `https://weebcentral.com/chapters/${encodeURIComponent(chapterId)}/images?is_prev=False&current_page=1&reading_style=long_strip`,
      { 'Referer': `https://weebcentral.com/chapters/${encodeURIComponent(chapterId)}` }
    );
    const urls = parseWeebCentralPageUrls(html);
    if (!urls.length) throw new Error('No page images returned by WeebCentral');
    const payload = { ok: true, source: 'weebcentral', chapterId, fetchedAt: Date.now(), dataUrls: urls, dataSaverUrls: urls };
    if (altChapterCache.size > 150) altChapterCache.delete(altChapterCache.keys().next().value);
    altChapterCache.set(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error('WeebCentral chapter error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not resolve WeebCentral chapter' });
  }
});

app.get('/api/dynasty/tags', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.json({
    ok: true,
    tags: DYNASTY_TAGS.map(name => ({ id: name.toLowerCase().replace(/\s+/g, '_'), name, group: 'genre' }))
  });
});

async function fetchDynastyList(query = {}) {
  const q = String(query.q || '').trim();
  const rawTag = String(query.tag || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const cacheKey = `dyn|${rawTag}|${q.toLowerCase()}`;
  const hit = altListCache.get(cacheKey);
  if (hit && (Date.now() - hit.fetchedAt) < ALT_LIST_TTL_MS) {
    return hit;
  }

  let seedItems = [];
  if (!q && rawTag) {
    const tagJson = await fetchJson(`https://dynasty-scans.com/tags/${encodeURIComponent(rawTag)}.json`, {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Referer': 'https://dynasty-scans.com/'
    });
    const seen = new Set();
    for (const t of (tagJson.taggings || [])) {
      const sTag = (t.tags || []).find(x => String(x.type || '').toLowerCase() === 'series');
      if (!sTag || !sTag.permalink || seen.has(sTag.permalink)) continue;
      seen.add(sTag.permalink);
      seedItems.push({
        id: sTag.permalink,
        source: 'dynasty',
        title: sTag.name || sTag.permalink,
        author: '',
        description: '',
        genres: [],
        tags: [],
        status: '',
        year: null,
        coverUrl: null,
        coverLargeUrl: null
      });
      if (seedItems.length >= 14) break;
    }
  } else {
    const html = await fetchText(
      `https://dynasty-scans.com/search?q=${encodeURIComponent(q)}&classes%5B%5D=Series&sort=chapters_count`,
      { 'Referer': 'https://dynasty-scans.com/' }
    );
    seedItems = parseDynastySearchHtml(html);
    if (rawTag) {
      const normTag = rawTag.replace(/_/g, ' ');
      seedItems = seedItems.filter(it => (it.genres || []).some(g => g.toLowerCase().replace(/\s+/g, ' ') === normTag));
    }
    seedItems = seedItems.slice(0, 14);
  }

  const enriched = await Promise.all(seedItems.map(async item => {
    try {
      const detail = await loadDynastySeries(item.id, false);
      const m = detail.manga;
      const lastVol = detail.volumes?.[detail.volumes.length - 1];
      const lastCh = lastVol?.chapters?.[lastVol.chapters.length - 1];
      return {
        ...item,
        title: m.title || item.title,
        author: m.author || item.author,
        description: m.description || '',
        genres: m.genres?.length ? m.genres : item.genres,
        tags: m.tags?.length ? m.tags : item.tags,
        status: m.status || item.status,
        coverUrl: m.coverUrl || item.coverUrl,
        coverLargeUrl: m.coverLargeUrl || m.coverUrl || item.coverLargeUrl,
        hostedChapters: detail.totalChapters || 0,
        latestChapter: lastCh && lastCh.num !== undefined ? String(lastCh.num) : null
      };
    } catch (_) {
      return item;
    }
  }));

  const payload = { ok: true, source: 'dynasty', q, tag: rawTag, fetchedAt: Date.now(), mangas: enriched };
  if (altListCache.size > 60) altListCache.delete(altListCache.keys().next().value);
  altListCache.set(cacheKey, payload);
  return payload;
}

app.get('/api/dynasty/list', async (req, res) => {
  try {
    res.json(await fetchDynastyList(req.query));
  } catch (err) {
    console.error('Dynasty Scans list error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not reach Dynasty Scans' });
  }
});

app.get('/api/dynasty/manga/:permalink', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await loadDynastySeries(req.params.permalink, refresh);
    res.json(payload);
  } catch (err) {
    console.error('Dynasty Scans manga error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not load Dynasty Scans series' });
  }
});

app.get('/api/dynasty/chapter/:permalink', async (req, res) => {
  try {
    const permalink = String(req.params.permalink || '').trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(permalink)) {
      return res.status(400).json({ ok: false, error: 'Invalid Dynasty Scans chapter ID' });
    }
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = `dyn|${permalink}`;
    const hit = altChapterCache.get(cacheKey);
    if (!refresh && hit && (Date.now() - hit.fetchedAt) < ALT_CHAPTER_TTL_MS) {
      return res.json(hit);
    }
    const json = await fetchJson(`https://dynasty-scans.com/chapters/${encodeURIComponent(permalink)}.json`, {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      'Referer': 'https://dynasty-scans.com/'
    });
    const urls = parseDynastyChapterPages(json);
    if (!urls.length) throw new Error('No pages found for Dynasty Scans chapter');
    const payload = { ok: true, source: 'dynasty', chapterId: permalink, fetchedAt: Date.now(), dataUrls: urls, dataSaverUrls: urls };
    if (altChapterCache.size > 150) altChapterCache.delete(altChapterCache.keys().next().value);
    altChapterCache.set(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error('Dynasty Scans chapter error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not resolve Dynasty Scans chapter' });
  }
});

async function loadMangaKatanaSeries(seriesId, forceRefresh = false) {
  const cleanId = String(seriesId || '').trim().replace(/^\/+|\/+$/g, '');
  if (!/^[a-z0-9._-]+$/i.test(cleanId)) {
    throw new Error('Invalid MangaKatana series ID');
  }
  const cacheKey = `mk|${cleanId}`;
  const hit = altMangaCache.get(cacheKey);
  if (!forceRefresh && hit && (Date.now() - hit.fetchedAt) < ALT_MANGA_TTL_MS) {
    return hit;
  }
  const html = await fetchText(`https://mangakatana.com/manga/${encodeURIComponent(cleanId)}`, {
    'Referer': 'https://mangakatana.com/'
  });
  const parsed = parseMangaKatanaSeriesHtml(html, cleanId);
  if (!parsed) throw new Error('MangaKatana series not found');
  const payload = { ok: true, source: 'mangakatana', fetchedAt: Date.now(), ...parsed };
  if (altMangaCache.size > 100) altMangaCache.delete(altMangaCache.keys().next().value);
  altMangaCache.set(cacheKey, payload);
  return payload;
}

app.get('/api/mangakatana/tags', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.json({
    ok: true,
    tags: MANGAKATANA_TAGS.map(t => ({ id: t.id, name: t.name, group: 'genre' }))
  });
});

async function fetchMangaKatanaList(query = {}) {
  const q = String(query.q || '').trim();
  const rawTag = String(query.tag || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const cacheKey = `mk|${rawTag}|${q.toLowerCase()}`;
  const hit = altListCache.get(cacheKey);
  if (hit && (Date.now() - hit.fetchedAt) < ALT_LIST_TTL_MS) {
    return hit;
  }

  let items = [];
  if (q) {
    const { url: finalUrl, html } = await fetchTextWithMeta(
      `https://mangakatana.com/?search=${encodeURIComponent(q)}&search_by=book_name`,
      { 'Referer': 'https://mangakatana.com/' }
    );
    const directMatch = finalUrl.match(/\/manga\/([a-z0-9._-]+)\/?$/i);
    if (directMatch) {
      const seriesId = directMatch[1];
      const detail = parseMangaKatanaSeriesHtml(html, seriesId);
      if (detail) {
        const detailPayload = { ok: true, source: 'mangakatana', fetchedAt: Date.now(), ...detail };
        altMangaCache.set(`mk|${seriesId}`, detailPayload);
        const lastVol = detail.volumes?.[detail.volumes.length - 1];
        const lastCh = lastVol?.chapters?.[lastVol.chapters.length - 1];
        items = [{
          ...detail.manga,
          hostedChapters: detail.totalChapters || 0,
          latestChapter: lastCh && lastCh.num !== undefined ? String(lastCh.num) : null
        }];
      }
    } else {
      items = parseMangaKatanaListHtml(html);
    }
    if (rawTag) {
      items = items.filter(it => (it.tags || []).some(t => t.id === rawTag));
    }
  } else if (rawTag) {
    const html = await fetchText(`https://mangakatana.com/genre/${encodeURIComponent(rawTag)}`, {
      'Referer': 'https://mangakatana.com/'
    });
    items = parseMangaKatanaListHtml(html);
  } else {
    const html = await fetchText('https://mangakatana.com/manga', {
      'Referer': 'https://mangakatana.com/'
    });
    items = parseMangaKatanaListHtml(html);
  }

  items = items.slice(0, 18);
  const payload = { ok: true, source: 'mangakatana', q, tag: rawTag, fetchedAt: Date.now(), mangas: items };
  if (altListCache.size > 60) altListCache.delete(altListCache.keys().next().value);
  altListCache.set(cacheKey, payload);
  return payload;
}

app.get('/api/mangakatana/list', async (req, res) => {
  try {
    res.json(await fetchMangaKatanaList(req.query));
  } catch (err) {
    console.error('MangaKatana list error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not reach MangaKatana' });
  }
});

app.get('/api/mangakatana/manga', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await loadMangaKatanaSeries(req.query.id || '', refresh);
    res.json(payload);
  } catch (err) {
    console.error('MangaKatana manga error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not load MangaKatana series' });
  }
});

app.get('/api/mangakatana/manga/:seriesId', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await loadMangaKatanaSeries(req.params.seriesId, refresh);
    res.json(payload);
  } catch (err) {
    console.error('MangaKatana manga error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not load MangaKatana series' });
  }
});

app.get('/api/mangakatana/chapter', async (req, res) => {
  try {
    const rawId = String(req.query.id || '').trim().replace(/^\/+|\/+$/g, '');
    if (!/^[a-z0-9._-]+\/[a-z0-9._-]+$/i.test(rawId)) {
      return res.status(400).json({ ok: false, error: 'Invalid MangaKatana chapter ID' });
    }
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = `mk|${rawId}`;
    const hit = altChapterCache.get(cacheKey);
    if (!refresh && hit && (Date.now() - hit.fetchedAt) < ALT_CHAPTER_TTL_MS) {
      return res.json(hit);
    }
    const html = await fetchText(`https://mangakatana.com/manga/${rawId}`, {
      'Referer': 'https://mangakatana.com/'
    });
    const urls = parseMangaKatanaPageUrls(html);
    if (!urls.length) throw new Error('No pages found for MangaKatana chapter');
    const payload = { ok: true, source: 'mangakatana', chapterId: rawId, fetchedAt: Date.now(), dataUrls: urls, dataSaverUrls: urls };
    if (altChapterCache.size > 150) altChapterCache.delete(altChapterCache.keys().next().value);
    altChapterCache.set(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error('MangaKatana chapter error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not resolve MangaKatana chapter' });
  }
});

async function loadLilyMangaSeries(slug, forceRefresh = false) {
  const clean = String(slug || '').trim().replace(/^\/+|\/+$/g, '');
  if (!/^[a-z0-9._-]+$/i.test(clean)) {
    throw new Error('Invalid LilyManga series slug');
  }
  const cacheKey = `lily|${clean}`;
  const hit = altMangaCache.get(cacheKey);
  if (!forceRefresh && hit && (Date.now() - hit.fetchedAt) < ALT_MANGA_TTL_MS) {
    return hit;
  }
  const seriesUrl = `https://lilymanga.net/comic/${encodeURIComponent(clean)}/`;
  const [seriesHtml, chRes] = await Promise.all([
    fetchText(seriesUrl, { 'Referer': 'https://lilymanga.net/' }),
    fetch(`${seriesUrl}ajax/chapters/`, {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Referer': seriesUrl
      }
    }).then(r => (r.ok ? r.text() : '')).catch(() => '')
  ]);
  const parsed = parseLilyMangaSeriesHtml(seriesHtml, chRes, clean);
  if (!parsed || !parsed.totalChapters) throw new Error('No chapters found on LilyManga');
  const payload = { ok: true, source: 'lilymanga', fetchedAt: Date.now(), ...parsed };
  if (altMangaCache.size > 100) altMangaCache.delete(altMangaCache.keys().next().value);
  altMangaCache.set(cacheKey, payload);
  return payload;
}

app.get('/api/lilymanga/tags', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.json({
    ok: true,
    tags: LILYMANGA_TAGS.map(t => ({ id: t.id, name: t.name, group: 'genre' }))
  });
});

async function fetchLilyMangaList(query = {}) {
  const q = String(query.q || '').trim();
  const rawTag = String(query.tag || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const cacheKey = `lily|${rawTag}|${q.toLowerCase()}`;
  const hit = altListCache.get(cacheKey);
  if (hit && (Date.now() - hit.fetchedAt) < ALT_LIST_TTL_MS) {
    return hit;
  }

  let url = 'https://lilymanga.net/ys/';
  if (q) {
    url = `https://lilymanga.net/?s=${encodeURIComponent(q)}&post_type=wp-manga`;
  } else if (rawTag) {
    url = `https://lilymanga.net/comic-genre/${encodeURIComponent(rawTag)}/`;
  }
  const html = await fetchText(url, { 'Referer': 'https://lilymanga.net/' });
  let items = parseLilyMangaListHtml(html);
  if (q && rawTag) {
    items = items.filter(it => !it.tags?.length || it.tags.some(t => t.id === rawTag));
  }
  items = items.slice(0, 14);

  await Promise.all(items.slice(0, 6).map(async item => {
    try {
      const detail = await loadLilyMangaSeries(item.id, false);
      const m = detail.manga;
      if (m?.description) item.description = m.description;
      if (m?.author && !item.author) item.author = m.author;
      if (m?.tags?.length && !item.tags?.length) {
        item.tags = m.tags;
        item.genres = m.genres;
      }
      if (detail.totalChapters) item.hostedChapters = detail.totalChapters;
      const lastVol = detail.volumes?.[detail.volumes.length - 1];
      const lastCh = lastVol?.chapters?.[lastVol.chapters.length - 1];
      if (lastCh && lastCh.num !== undefined) item.latestChapter = String(lastCh.num);
    } catch (_) {}
  }));

  const payload = { ok: true, source: 'lilymanga', q, tag: rawTag, fetchedAt: Date.now(), mangas: items };
  if (altListCache.size > 60) altListCache.delete(altListCache.keys().next().value);
  altListCache.set(cacheKey, payload);
  return payload;
}

app.get('/api/lilymanga/list', async (req, res) => {
  try {
    res.json(await fetchLilyMangaList(req.query));
  } catch (err) {
    console.error('LilyManga list error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not reach LilyManga' });
  }
});

app.get('/api/lilymanga/manga', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await loadLilyMangaSeries(req.query.id || '', refresh);
    res.json(payload);
  } catch (err) {
    console.error('LilyManga manga error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not load LilyManga series' });
  }
});

app.get('/api/lilymanga/chapter', async (req, res) => {
  try {
    const rawId = String(req.query.id || '').trim().replace(/^\/+|\/+$/g, '');
    if (!/^[a-z0-9._-]+\/[a-z0-9._/-]+$/i.test(rawId) || rawId.includes('..')) {
      return res.status(400).json({ ok: false, error: 'Invalid LilyManga chapter ID' });
    }
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = `lily|${rawId}`;
    const hit = altChapterCache.get(cacheKey);
    if (!refresh && hit && (Date.now() - hit.fetchedAt) < ALT_CHAPTER_TTL_MS) {
      return res.json(hit);
    }
    const html = await fetchText(`https://lilymanga.net/comic/${rawId}/`, {
      'Referer': 'https://lilymanga.net/'
    });
    const urls = parseLilyMangaPageUrls(html);
    if (!urls.length) throw new Error('No pages found for LilyManga chapter');
    const payload = { ok: true, source: 'lilymanga', chapterId: rawId, fetchedAt: Date.now(), dataUrls: urls, dataSaverUrls: urls };
    if (altChapterCache.size > 150) altChapterCache.delete(altChapterCache.keys().next().value);
    altChapterCache.set(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error('LilyManga chapter error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not resolve LilyManga chapter' });
  }
});

async function loadComixSeries(hid, forceRefresh = false) {
  const clean = String(hid || '').trim().replace(/^\/+|\/+$/g, '');
  if (!/^[a-z0-9_-]{2,24}$/i.test(clean)) {
    throw new Error('Invalid Comix series ID');
  }
  const cacheKey = `cmx|${clean}`;
  const hit = altMangaCache.get(cacheKey);
  if (!forceRefresh && hit && (Date.now() - hit.fetchedAt) < ALT_MANGA_TTL_MS) {
    return hit;
  }

  const [detail, page1] = await Promise.all([
    callComixApi(`/manga/${encodeURIComponent(clean)}`),
    callComixApi(`/manga/${encodeURIComponent(clean)}/chapters`, {
      page: 1,
      limit: 100,
      'order[number]': 'asc'
    })
  ]);

  const allChapters = [...(page1?.items || [])];
  const lastPage = Math.min(Number(page1?.meta?.lastPage || 1), 8);
  for (let p = 2; p <= lastPage; p++) {
    try {
      await new Promise(r => setTimeout(r, 120));
      const r = await callComixApi(`/manga/${encodeURIComponent(clean)}/chapters`, {
        page: p,
        limit: 100,
        'order[number]': 'asc'
      });
      if (r?.items?.length) allChapters.push(...r.items);
    } catch (_) {
      break;
    }
  }

  const parsed = parseComixSeriesData(detail, allChapters, clean, COMIX_ORIGINS[0]);
  if (!parsed || !parsed.totalChapters) throw new Error('No chapters found on Comix');
  const payload = { ok: true, source: 'comix', fetchedAt: Date.now(), ...parsed };
  if (altMangaCache.size > 100) altMangaCache.delete(altMangaCache.keys().next().value);
  altMangaCache.set(cacheKey, payload);
  return payload;
}

app.get('/api/comix/tags', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.json({
    ok: true,
    tags: COMIX_TAGS.map(t => ({ id: t.id, name: t.name, group: 'genre' }))
  });
});

async function fetchComixList(query = {}) {
  const q = String(query.q || '').trim();
  const rawTag = String(query.tag || '').trim().replace(/[^0-9]/g, '');
  const cacheKey = `cmx|${rawTag}|${q.toLowerCase()}`;
  const hit = altListCache.get(cacheKey);
  if (hit && (Date.now() - hit.fetchedAt) < ALT_LIST_TTL_MS) {
    return hit;
  }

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

  let data;
  try {
    data = await callComixApi('/manga', params);
  } catch (err) {
    if (hit) {
      return { ...hit, stale: true };
    }
    throw err;
  }
  const items = parseComixListItems(data, COMIX_ORIGINS[0]).slice(0, 18);

  // Enrich from already-cached series details only (never burst /manga/:hid calls during browse)
  for (const item of items) {
    const cached = altMangaCache.get(`cmx|${item.id}`);
    const m = cached?.manga;
    if (!m) continue;
    if (m.description && !item.description) item.description = m.description;
    if (m.author && !item.author) item.author = m.author;
    if (m.status && !item.status) item.status = m.status;
    if (m.tags?.length && !item.tags?.length) {
      item.tags = m.tags;
      item.genres = m.genres;
    }
  }

  const payload = { ok: true, source: 'comix', q, tag: rawTag, fetchedAt: Date.now(), mangas: items };
  if (altListCache.size > 60) altListCache.delete(altListCache.keys().next().value);
  altListCache.set(cacheKey, payload);
  return payload;
}

function sendComixError(res, err, fallbackMsg) {
  const statusCode = err?.statusCode === 403 || err?.statusCode === 429 ? err.statusCode : 502;
  const fallbackToBrowser = Boolean(
    err?.fallbackToBrowser
    || err?.statusCode === 403
    || err?.statusCode === 429
    || /HTTP 403|HTTP 429|captcha|cloudflare/i.test(err?.message || '')
  );
  res.status(statusCode).json({
    ok: false,
    fallbackToBrowser,
    error: err?.message || fallbackMsg
  });
}

app.get('/api/comix/secure-module', (req, res) => {
  const code = getLatestSecureCode();
  if (!code) {
    return res.status(404).json({ ok: false, error: 'Security module unavailable' });
  }
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({ ok: true, code });
});

app.get('/api/comix/list', async (req, res) => {
  try {
    const payload = await fetchComixList(req.query);
    res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120');
    res.json(payload);
  } catch (err) {
    console.error('Comix list error:', err);
    sendComixError(res, err, 'Could not reach Comix');
  }
});

app.get('/api/comix/manga', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await loadComixSeries(req.query.id || '', refresh);
    res.json(payload);
  } catch (err) {
    console.error('Comix manga error:', err);
    sendComixError(res, err, 'Could not load Comix series');
  }
});

app.get('/api/comix/manga/:hid', async (req, res) => {
  try {
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const payload = await loadComixSeries(req.params.hid || '', refresh);
    res.json(payload);
  } catch (err) {
    console.error('Comix manga error:', err);
    sendComixError(res, err, 'Could not load Comix series');
  }
});

app.get('/api/comix/chapter', async (req, res) => {
  try {
    const chId = String(req.query.id || '').trim();
    if (!/^\d{1,15}$/.test(chId)) {
      return res.status(400).json({ ok: false, error: 'Invalid Comix chapter ID' });
    }
    const refresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const cacheKey = `cmx|${chId}`;
    const hit = altChapterCache.get(cacheKey);
    if (!refresh && hit && (Date.now() - hit.fetchedAt) < ALT_CHAPTER_TTL_MS) {
      return res.json(hit);
    }
    const chData = await callComixApi(`/chapters/${chId}`);
    const urls = parseComixPageUrls(chData);
    if (!urls.length) throw new Error('No pages found for Comix chapter');
    const payload = { ok: true, source: 'comix', chapterId: chId, fetchedAt: Date.now(), dataUrls: urls, dataSaverUrls: urls };
    if (altChapterCache.size > 150) altChapterCache.delete(altChapterCache.keys().next().value);
    altChapterCache.set(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error('Comix chapter error:', err);
    sendComixError(res, err, 'Could not resolve Comix chapter');
  }
});

const UNIFIED_GENRE_TAGS = [
  { id: 'yuri', name: 'Girls Love (Yuri)', comix: '13', mangakatana: 'yuri', lilymanga: 'yuri', weebcentral: 'Yuri', dynasty: 'yuri', mdName: 'Yuri' },
  { id: 'romance', name: 'Romance', comix: '23', mangakatana: 'romance', lilymanga: 'romance', weebcentral: 'Romance', dynasty: 'romance', mdName: 'Romance' },
  { id: 'comedy', name: 'Comedy', comix: '9', mangakatana: 'comedy', lilymanga: 'comedy', weebcentral: 'Comedy', dynasty: 'comedy', mdName: 'Comedy' },
  { id: 'drama', name: 'Drama', comix: '11', mangakatana: 'drama', lilymanga: 'drama', weebcentral: 'Drama', dynasty: 'drama', mdName: 'Drama' },
  { id: 'fantasy', name: 'Fantasy', comix: '12', mangakatana: 'fantasy', lilymanga: 'fantasy', weebcentral: 'Fantasy', dynasty: 'fantasy', mdName: 'Fantasy' },
  { id: 'isekai', name: 'Isekai', comix: '16', mangakatana: 'isekai', lilymanga: 'isekai', weebcentral: 'Isekai', dynasty: '', mdName: 'Isekai' },
  { id: 'slice_of_life', name: 'Slice of Life', comix: '25', mangakatana: 'slice-of-life', lilymanga: 'slice-of-life', weebcentral: 'Slice of Life', dynasty: 'slice_of_life', mdName: 'Slice of Life' },
  { id: 'school_life', name: 'School Life', comix: '', mangakatana: 'school-life', lilymanga: 'school-life', weebcentral: 'School Life', dynasty: 'school_life', mdName: 'School Life' },
  { id: 'action', name: 'Action', comix: '6', mangakatana: 'action', lilymanga: 'action', weebcentral: 'Action', dynasty: 'action', mdName: 'Action' },
  { id: 'supernatural', name: 'Supernatural', comix: '', mangakatana: 'supernatural', lilymanga: 'supernatural', weebcentral: 'Supernatural', dynasty: 'supernatural', mdName: 'Supernatural' },
  { id: 'psychological', name: 'Psychological', comix: '22', mangakatana: 'psychological', lilymanga: 'psychological', weebcentral: 'Psychological', dynasty: 'psychological', mdName: 'Psychological' }
];

app.get('/api/online/tags', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.json({
    ok: true,
    tags: UNIFIED_GENRE_TAGS.map(t => ({ id: t.id, name: t.name, group: 'genre' }))
  });
});

function withTimeout(promise, ms = 7500) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    })
  ]).finally(() => clearTimeout(timer));
}

app.get('/api/online/search-all', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const rawLang = String(req.query.lang || 'en').trim().toLowerCase() || 'en';
    const rawTag = String(req.query.tag || '').trim().toLowerCase();
    const cacheKey = `all|${rawLang}|${rawTag}|${q.toLowerCase()}`;
    const hit = altListCache.get(cacheKey);
    if (hit && (Date.now() - hit.fetchedAt) < ALT_LIST_TTL_MS) {
      return res.json(hit);
    }

    const tagEntry = UNIFIED_GENRE_TAGS.find(t => t.id === rawTag || t.name.toLowerCase() === rawTag) || null;
    let mdTagId = '';
    if (tagEntry && mdTagsCache?.tags?.length) {
      mdTagId = mdTagsCache.tags.find(t => t.name.toLowerCase() === tagEntry.mdName.toLowerCase())?.id || '';
    }

    const sources = [
      { key: 'mangadex', label: 'MangaDex', run: () => fetchMangaDexList({ q, lang: rawLang, tag: mdTagId, limit: 8 }) },
      { key: 'comix', label: 'Comix', run: () => fetchComixList({ q, tag: tagEntry ? tagEntry.comix : '' }) },
      { key: 'mangakatana', label: 'MangaKatana', run: () => fetchMangaKatanaList({ q, tag: tagEntry ? tagEntry.mangakatana : '' }) },
      { key: 'lilymanga', label: 'LilyManga', run: () => fetchLilyMangaList({ q, tag: tagEntry ? tagEntry.lilymanga : '' }) },
      { key: 'weebcentral', label: 'WeebCentral', run: () => fetchWeebCentralList({ q, tag: tagEntry ? tagEntry.weebcentral : '' }) },
      { key: 'dynasty', label: 'Dynasty Scans', run: () => fetchDynastyList({ q, tag: tagEntry ? tagEntry.dynasty : '' }) }
    ];

    const settled = await Promise.allSettled(sources.map(s => withTimeout(s.run(), 8000)));
    const combined = [];
    const sourceStats = [];

    settled.forEach((result, i) => {
      const s = sources[i];
      if (result.status === 'fulfilled' && result.value?.mangas) {
        const list = result.value.mangas.slice(0, 6).map(item => ({
          ...item,
          source: item.source || s.key
        }));
        combined.push(...list);
        sourceStats.push({ source: s.key, label: s.label, ok: true, count: list.length });
      } else {
        const reason = result.status === 'rejected' ? result.reason : null;
        sourceStats.push({
          source: s.key,
          label: s.label,
          ok: false,
          count: 0,
          fallbackToBrowser: Boolean(
            reason?.fallbackToBrowser
            || reason?.statusCode === 403
            || reason?.statusCode === 429
            || /HTTP 403|HTTP 429|captcha|cloudflare/i.test(reason?.message || '')
          )
        });
      }
    });

    const ranked = rankMultiSourceResults(combined, q).slice(0, 30);
    const payload = {
      ok: true,
      source: 'all',
      q,
      tag: rawTag,
      lang: rawLang,
      fetchedAt: Date.now(),
      mangas: ranked,
      sourceStats
    };
    if (altListCache.size > 60) altListCache.delete(altListCache.keys().next().value);
    altListCache.set(cacheKey, payload);
    res.json(payload);
  } catch (err) {
    console.error('Unified search-all error:', err);
    res.status(502).json({ ok: false, error: err.message || 'Could not search sources' });
  }
});

app.get('/api/alt/page', async (req, res) => {
  const source = String(req.query.source || '').trim().toLowerCase();
  const target = String(req.query.url || '').trim();
  if (!isAllowedAltImageUrl(target, source)) {
    return res.status(400).json({ error: 'Invalid image URL or source' });
  }
  const refererMap = {
    dynasty: 'https://dynasty-scans.com/',
    weebcentral: 'https://weebcentral.com/',
    mangakatana: 'https://mangakatana.com/',
    lilymanga: 'https://lilymanga.net/'
  };
  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
  };
  // Comix CDNs reject requests containing a Referer header with HTTP 403
  if (source !== 'comix') {
    headers['Referer'] = refererMap[source] || 'https://weebcentral.com/';
  }
  try {
    const upstream = await fetch(target, { headers });
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream page returned ${upstream.status}` });
    }
    const ctype = upstream.headers.get('content-type') || '';
    const extMime = /\.webp(\?|$)/i.test(target)
      ? 'image/webp'
      : (/\.png(\?|$)/i.test(target) ? 'image/png' : 'image/jpeg');
    const clen = upstream.headers.get('content-length');
    res.setHeader('Content-Type', ctype.startsWith('image/') ? ctype : extMime);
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
    console.error('Alt image proxy error:', err);
    if (!res.headersSent) {
      return res.status(502).json({ error: 'Could not stream image' });
    }
    return res.end();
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
  ['/lib/altSourcesParser.js', path.join(__dirname, 'lib', 'altSourcesParser.js'), 'application/javascript; charset=utf-8'],
  ['/lib/spreadAlignment.js', path.join(__dirname, 'lib', 'spreadAlignment.js'), 'application/javascript; charset=utf-8'],
  ['/lib/comixSecureFallback.js', path.join(__dirname, 'lib', 'comixSecureFallback.js'), 'application/javascript; charset=utf-8'],
  ['/lib/comixBrowserClient.js', path.join(__dirname, 'lib', 'comixBrowserClient.js'), 'application/javascript; charset=utf-8'],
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
