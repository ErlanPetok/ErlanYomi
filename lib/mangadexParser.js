(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ErlanMangaDexParser = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  function pickBestTitle(titleObj, altTitles) {
    if (titleObj && typeof titleObj === 'object') {
      if (titleObj.en) return String(titleObj.en);
      if (titleObj['ja-ro']) return String(titleObj['ja-ro']);
      if (titleObj['ko-ro']) return String(titleObj['ko-ro']);
      const vals = Object.values(titleObj).filter(Boolean);
      if (vals.length) return String(vals[0]);
    }
    if (Array.isArray(altTitles)) {
      for (const item of altTitles) {
        if (item && item.en) return String(item.en);
      }
      for (const item of altTitles) {
        const vals = item ? Object.values(item).filter(Boolean) : [];
        if (vals.length) return String(vals[0]);
      }
    }
    return 'Untitled Manga';
  }

  function pickCoverUrl(mangaObj, size) {
    if (!mangaObj || !mangaObj.id || !Array.isArray(mangaObj.relationships)) return null;
    const cov = mangaObj.relationships.find(r => r && r.type === 'cover_art' && r.attributes && r.attributes.fileName);
    if (!cov) return null;
    const fileName = cov.attributes.fileName;
    const suffix = size === '256' ? '.256.jpg' : (size === '512' ? '.512.jpg' : '');
    return `https://uploads.mangadex.org/covers/${encodeURIComponent(mangaObj.id)}/${encodeURIComponent(fileName)}${suffix}`;
  }

  function extractAuthorName(mangaObj) {
    if (!mangaObj || !Array.isArray(mangaObj.relationships)) return '';
    const author = mangaObj.relationships.find(r => (r.type === 'author' || r.type === 'artist') && r.attributes && r.attributes.name);
    return author ? String(author.attributes.name) : '';
  }

  function pickDescription(descObj) {
    if (!descObj || typeof descObj !== 'object') return '';
    let raw = '';
    if (descObj.en) raw = String(descObj.en);
    else {
      const vals = Object.values(descObj).filter(Boolean);
      if (vals.length) raw = String(vals[0]);
    }
    return raw
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\r\n/g, '\n')
      .trim();
  }

  function extractTags(mangaObj) {
    const rawTags = mangaObj && mangaObj.attributes && Array.isArray(mangaObj.attributes.tags)
      ? mangaObj.attributes.tags
      : [];
    const order = { genre: 0, theme: 1, format: 2, content: 3 };
    return rawTags
      .map(t => {
        const nameObj = t && t.attributes && t.attributes.name;
        const name = nameObj ? (nameObj.en || Object.values(nameObj).find(Boolean) || '') : '';
        const group = (t && t.attributes && t.attributes.group) ? String(t.attributes.group) : 'tag';
        return { id: t && t.id ? String(t.id) : '', name: String(name).trim(), group };
      })
      .filter(t => t.id && t.name)
      .sort((a, b) => (order[a.group] ?? 9) - (order[b.group] ?? 9));
  }

  function normalizeNum(raw, fallback) {
    if (raw === null || raw === undefined || raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  }

  function buildMangaDexVolumes(feedItems) {
    const dedup = new Map();
    for (const item of feedItems || []) {
      const attr = item && item.attributes;
      if (!attr) continue;
      if (attr.externalUrl) continue;
      const pages = Number(attr.pages || 0);
      if (!Number.isFinite(pages) || pages <= 0) continue;

      const volNum = normalizeNum(attr.volume, 1);
      const chNum = normalizeNum(attr.chapter, 0);
      const key = `${volNum}:${chNum}`;
      const existing = dedup.get(key);
      const score = pages + (attr.title ? 0.5 : 0);
      const prevScore = existing ? (existing.pageCount + (existing.name ? 0.5 : 0)) : -1;

      if (!existing || score > prevScore) {
        dedup.set(key, {
          volNum,
          num: chNum,
          name: attr.title ? String(attr.title).trim() : null,
          mdChapterId: item.id,
          pageCount: pages,
          keys: []
        });
      }
    }

    const volMap = new Map();
    for (const entry of dedup.values()) {
      if (!volMap.has(entry.volNum)) volMap.set(entry.volNum, []);
      volMap.get(entry.volNum).push({
        num: entry.num,
        name: entry.name,
        mdChapterId: entry.mdChapterId,
        pageCount: entry.pageCount,
        keys: []
      });
    }

    const volumes = [...volMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([num, chapters]) => ({
        num,
        chapters: chapters.sort((a, b) => a.num - b.num)
      }));

    const totalChapters = volumes.reduce((s, v) => s + v.chapters.length, 0);
    const totalPages = volumes.reduce((s, v) => s + v.chapters.reduce((cs, c) => cs + (c.pageCount || 0), 0), 0);
    return { volumes, totalChapters, totalPages };
  }

  function buildAtHomePageUrls(atHomeJson, dataSaver) {
    if (!atHomeJson || !atHomeJson.baseUrl || !atHomeJson.chapter) return [];
    const base = String(atHomeJson.baseUrl).replace(/\/+$/, '');
    const hash = atHomeJson.chapter.hash;
    if (!hash) return [];
    const saver = Array.isArray(atHomeJson.chapter.dataSaver) ? atHomeJson.chapter.dataSaver : [];
    const full = Array.isArray(atHomeJson.chapter.data) ? atHomeJson.chapter.data : [];
    const useSaver = dataSaver !== false;
    const files = (useSaver && saver.length) ? saver : (full.length ? full : saver);
    const mode = (useSaver && saver.length) ? 'data-saver' : (full.length ? 'data' : 'data-saver');
    return files.map(f => `${base}/${mode}/${encodeURIComponent(hash)}/${encodeURIComponent(f)}`);
  }

  function expandMangaDexLangFilter(lang) {
    const clean = String(lang || 'en').trim().toLowerCase();
    if (!/^[a-z]{2}(?:-[a-z]{2,4})?$/.test(clean)) return ['en'];
    if (clean === 'es') return ['es', 'es-la'];
    return [clean];
  }

  function summarizeFeedLanguages(feedItems) {
    const map = new Map();
    let maxAny = null;
    for (const item of feedItems || []) {
      const attr = item && item.attributes;
      if (!attr || !attr.translatedLanguage) continue;
      const lang = String(attr.translatedLanguage).toLowerCase();
      if (!map.has(lang)) {
        map.set(lang, {
          lang,
          chapters: 0,
          externalChapters: 0,
          latestNum: null,
          latestLabel: null,
          latestAnyNum: null,
          latestAnyLabel: null
        });
      }
      const entry = map.get(lang);
      const rawCh = attr.chapter !== null && attr.chapter !== undefined ? String(attr.chapter).trim() : '';
      const chNum = rawCh !== '' ? Number(rawCh) : NaN;
      if (Number.isFinite(chNum)) {
        if (entry.latestAnyNum === null || chNum > entry.latestAnyNum) {
          entry.latestAnyNum = chNum;
          entry.latestAnyLabel = rawCh;
        }
        if (maxAny === null || chNum > maxAny) maxAny = chNum;
      }
      const pages = Number(attr.pages || 0);
      if (!attr.externalUrl && Number.isFinite(pages) && pages > 0) {
        entry.chapters += 1;
        if (Number.isFinite(chNum) && (entry.latestNum === null || chNum > entry.latestNum)) {
          entry.latestNum = chNum;
          entry.latestLabel = rawCh;
        }
      } else {
        entry.externalChapters += 1;
      }
    }
    const langs = [...map.values()]
      .filter(x => x.chapters > 0)
      .sort((a, b) => (b.chapters - a.chapters) || ((b.latestNum || 0) - (a.latestNum || 0)));
    return {
      langs,
      latestOverall: maxAny !== null ? String(maxAny) : null
    };
  }

  function isAllowedAtHomeUrl(rawUrl) {
    try {
      const u = new URL(String(rawUrl || '').trim());
      if (u.protocol !== 'https:') return false;
      const host = u.hostname.toLowerCase();
      if (!(host === 'uploads.mangadex.org' || host.endsWith('.mangadex.network'))) return false;
      return u.pathname.startsWith('/data/') || u.pathname.startsWith('/data-saver/');
    } catch (_) {
      return false;
    }
  }

  return {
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
  };
});
