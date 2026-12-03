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
    const files = (dataSaver && saver.length) ? saver : full;
    const mode = (dataSaver && saver.length) ? 'data-saver' : 'data';
    return files.map(f => `${base}/${mode}/${encodeURIComponent(hash)}/${encodeURIComponent(f)}`);
  }

  return {
    pickBestTitle,
    pickCoverUrl,
    extractAuthorName,
    buildMangaDexVolumes,
    buildAtHomePageUrls
  };
});
