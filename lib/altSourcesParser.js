(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ErlanAltSourcesParser = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  function decodeHtmlEntities(str) {
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&#x27;/gi, "'")
      .replace(/&#x2F;/gi, '/')
      .replace(/&nbsp;/g, ' ');
  }

  function stripHtml(html) {
    return decodeHtmlEntities(
      String(html || '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n')
        .replace(/<[^>]+>/g, '')
    )
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  const WEEBCENTRAL_TAGS = [
    'Yuri', 'Shoujo Ai', 'Romance', 'Comedy', 'Drama', 'Slice of Life',
    'School Life', 'Fantasy', 'Action', 'Adventure', 'Isekai',
    'Psychological', 'Horror', 'Mystery', 'Sci-fi', 'Supernatural',
    'Historical', 'Seinen', 'Shoujo', 'Shounen', 'Josei', 'Sports',
    'Martial Arts', 'Mecha', 'Tragedy'
  ];

  const DYNASTY_TAGS = [
    'Yuri', 'Romance', 'Comedy', 'Drama', 'School life', 'Slice of life',
    'Fantasy', 'Sci-fi', 'Supernatural', 'Mystery', 'Psychological',
    'Childhood friends', 'Completed', '4-koma', 'Age gap', 'Gyaru',
    'Monster girl', 'Office lady', 'Historical', 'Action'
  ];

  function parseWeebCentralSearchHtml(html) {
    const raw = String(html || '');
    if (!raw.trim()) return [];
    const blocks = raw.split(/<article\s+class="bg-base-300/i).slice(1);
    const items = [];
    const seen = new Set();

    for (const block of blocks) {
      const linkMatch = block.match(/href="https:\/\/weebcentral\.com\/series\/([A-Z0-9]+)\/([^"?#\s]+)"/i);
      if (!linkMatch) continue;
      const id = linkMatch[1];
      if (seen.has(id)) continue;
      seen.add(id);

      const slug = linkMatch[2];
      const titleMatch = block.match(/class="line-clamp-1 link link-hover"[^>]*>([\s\S]*?)<\/a>/i)
        || block.match(/alt="([^"]+?)\s+cover"/i);
      const title = decodeHtmlEntities(titleMatch ? titleMatch[1] : slug.replace(/-/g, ' ')).trim();

      const coverSmall = block.match(/srcset="(https:\/\/[^"]+\/cover\/small\/[^"]+)"/i)?.[1]
        || block.match(/src="(https:\/\/[^"]+\/cover\/[^"]+)"/i)?.[1]
        || `https://temp.compsci88.com/cover/small/${id}.webp`;
      const coverLarge = block.match(/srcset="(https:\/\/[^"]+\/cover\/normal\/[^"]+)"/i)?.[1]
        || `https://temp.compsci88.com/cover/normal/${id}.webp`;

      const year = block.match(/<strong>Year:<\/strong>\s*<span>(\d{4})<\/span>/i)?.[1] || null;
      const status = decodeHtmlEntities(block.match(/<strong>Status:<\/strong>\s*<span>([^<]+)<\/span>/i)?.[1] || '').trim();
      const authorMatches = [...block.matchAll(/href="https:\/\/weebcentral\.com\/search\?author=[^"]*"[^>]*>([^<]+)<\/a>/gi)]
        .map(m => decodeHtmlEntities(m[1]).trim())
        .filter(Boolean);
      const author = [...new Set(authorMatches)].join(', ');

      const tagBlock = block.match(/<strong>Tag\(s\):\s*<\/strong>([\s\S]*?)<\/div>/i)?.[1] || '';
      const genres = [...tagBlock.matchAll(/<span>([^<]+)<\/span>/gi)]
        .map(m => decodeHtmlEntities(m[1]).replace(/,+$/, '').trim())
        .filter(Boolean);

      items.push({
        id: `${id}/${slug}`,
        seriesId: id,
        slug,
        source: 'weebcentral',
        title,
        author,
        description: '',
        genres,
        tags: genres.map(g => ({ id: g, name: g, group: 'genre' })),
        status,
        year: year ? Number(year) : null,
        coverUrl: coverSmall,
        coverLargeUrl: coverLarge
      });
    }
    return items;
  }

  function parseWeebCentralSeriesHtml(html) {
    const raw = String(html || '');
    const descRaw = raw.match(/<strong>Description<\/strong>\s*<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '';
    const description = stripHtml(descRaw);

    const authorMatches = [...raw.matchAll(/href="https:\/\/weebcentral\.com\/search\?author=[^"]*"[^>]*>([^<]+)<\/a>/gi)]
      .map(m => decodeHtmlEntities(m[1]).trim())
      .filter(Boolean);
    const author = [...new Set(authorMatches)].join(', ');

    const status = decodeHtmlEntities(
      raw.match(/<strong>Status:\s*<\/strong>[\s\S]*?<a[^>]*>([^<]+)<\/a>/i)?.[1]
      || raw.match(/<strong>Status:<\/strong>\s*<span>([^<]+)<\/span>/i)?.[1]
      || ''
    ).trim();

    const yearMatch = raw.match(/<strong>Released:\s*<\/strong>\s*<span>(\d{4})<\/span>/i)?.[1];
    const tagsSection = raw.match(/<strong>Tags?\(s\):\s*<\/strong>([\s\S]*?)<\/li>/i)?.[1] || '';
    const genres = [...tagsSection.matchAll(/<a[^>]*>([^<]+)<\/a>/gi)]
      .map(m => decodeHtmlEntities(m[1]).replace(/,+$/, '').trim())
      .filter(Boolean);

    const coverUrl = raw.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i)?.[1] || null;
    const title = decodeHtmlEntities(
      raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
      || raw.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i)?.[1]
      || ''
    ).replace(/\s*\|\s*Weeb Central.*$/i, '').trim();

    return { title, description, author, status, year: yearMatch ? Number(yearMatch) : null, genres, coverUrl };
  }

  function parseChapterAndVolumeLabel(label, fallbackIndex) {
    const clean = String(label || '').replace(/\s+/g, ' ').trim();
    let volNum = 1;
    const volMatch = clean.match(/\bVol(?:ume|\.)?\s*(\d+)/i);
    if (volMatch) volNum = Number(volMatch[1]) || 1;

    let chNum = null;
    const chMatch = clean.match(/\b(?:Chapter|Ch\.?|Episode|Ep\.?|#)\s*(\d+(?:\.\d+)?)/i)
      || clean.match(/^(\d+(?:\.\d+)?)\b/);
    if (chMatch) chNum = Number(chMatch[1]);
    if (!Number.isFinite(chNum)) chNum = fallbackIndex;

    let chName = clean
      .replace(/^\s*(?:Vol(?:ume|\.)?\s*\d+\s*[-:·]?\s*)?(?:Chapter|Ch\.?|Episode|Ep\.?)\s*\d+(?:\.\d+)?\s*[-:·]?\s*/i, '')
      .trim();
    if (!chName || chName === clean && /^\d/.test(clean)) chName = clean || null;
    if (chName === clean && /^(?:Chapter|Ch\.?|Episode|Ep\.?)\s*\d/i.test(clean)) chName = null;

    return { volNum, chNum, chName };
  }

  function parseWeebCentralChaptersHtml(html) {
    const raw = String(html || '');
    const anchorMatches = [...raw.matchAll(/<a[^>]+href="(?:https:\/\/weebcentral\.com)?\/chapters\/([A-Z0-9]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
    const entries = [];
    const seenIds = new Set();

    for (const m of anchorMatches) {
      const chId = m[1];
      if (seenIds.has(chId)) continue;
      seenIds.add(chId);

      const inner = m[2];
      const spans = [...inner.matchAll(/<span[^>]*>([^<]+)<\/span>/gi)]
        .map(s => decodeHtmlEntities(s[1]).trim())
        .filter(s => s && !/^(New|Last Read)$/i.test(s) && !/^\d{4}-\d{2}-\d{2}/.test(s));
      const label = spans.find(s => /(?:Chapter|Ch\.|Vol|Episode|Ep\.|Prologue|Epilogue|Extra|Special|#|\d)/i.test(s))
        || spans[0]
        || `Chapter ${entries.length + 1}`;
      entries.push({ chId, label });
    }

    // WeebCentral returns newest first; reverse so oldest chapter is first
    entries.reverse();

    const volMap = new Map();
    const usedKeys = new Set();
    entries.forEach((item, idx) => {
      const parsed = parseChapterAndVolumeLabel(item.label, idx + 1);
      let chNum = parsed.chNum;
      while (usedKeys.has(`${parsed.volNum}:${chNum}`)) {
        chNum = Math.round((chNum + 0.01) * 100) / 100;
      }
      usedKeys.add(`${parsed.volNum}:${chNum}`);
      if (!volMap.has(parsed.volNum)) volMap.set(parsed.volNum, []);
      volMap.get(parsed.volNum).push({
        num: chNum,
        name: parsed.chName,
        mdChapterId: item.chId,
        pageCount: 0,
        keys: []
      });
    });

    const volumes = [...volMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([num, chapters]) => ({
        num,
        chapters: chapters.sort((a, b) => a.num - b.num)
      }));

    const totalChapters = volumes.reduce((s, v) => s + v.chapters.length, 0);
    return { volumes, totalChapters, totalPages: 0 };
  }

  function parseWeebCentralPageUrls(html) {
    const raw = String(html || '');
    const imgs = [...raw.matchAll(/<img[^>]+src="(https?:\/\/[^"]+)"/gi)]
      .map(m => decodeHtmlEntities(m[1]).trim())
      .filter(u => !/\/static\/|brand|logo|icon/i.test(u));
    return [...new Set(imgs)];
  }

  function parseDynastySearchHtml(html) {
    const raw = String(html || '');
    const items = [];
    const seen = new Set();
    const dds = [...raw.matchAll(/<dd>([\s\S]*?)<\/dd>/gi)];

    for (const m of dds) {
      const block = m[1];
      const link = block.match(/<a[^>]+href="\/series\/([^"?#]+)"[^>]*class="name"[^>]*>([\s\S]*?)<\/a>/i)
        || block.match(/<a[^>]+class="name"[^>]+href="\/series\/([^"?#]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!link) continue;
      const permalink = link[1].trim();
      if (seen.has(permalink)) continue;
      seen.add(permalink);

      const title = decodeHtmlEntities(link[2]).trim();
      const author = [...block.matchAll(/href="\/authors\/[^"]+"[^>]*>([^<]+)<\/a>/gi)]
        .map(a => decodeHtmlEntities(a[1]).trim())
        .filter(Boolean)
        .join(', ');
      const genres = [...block.matchAll(/href="\/tags\/[^"]+"[^>]*class="label"[^>]*>([^<]+)<\/a>/gi)]
        .map(t => decodeHtmlEntities(t[1]).trim())
        .filter(Boolean);

      items.push({
        id: permalink,
        source: 'dynasty',
        title,
        author,
        description: '',
        genres,
        tags: genres.map(g => ({ id: g.toLowerCase().replace(/\s+/g, '_'), name: g, group: 'genre' })),
        status: '',
        year: null,
        coverUrl: null,
        coverLargeUrl: null
      });
    }
    return items;
  }

  function dynastyAbsoluteUrl(pathOrUrl) {
    const raw = String(pathOrUrl || '').trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return raw;
    return `https://dynasty-scans.com${raw.startsWith('/') ? '' : '/'}${raw}`;
  }

  function parseDynastySeriesJson(json, permalink) {
    if (!json || typeof json !== 'object') return null;
    const title = String(json.name || permalink || 'Untitled Series').trim();
    const description = stripHtml(json.description || '');
    const coverUrl = dynastyAbsoluteUrl(json.cover);

    const rawTags = Array.isArray(json.tags) ? json.tags : [];
    const tagNames = rawTags.map(t => (typeof t === 'string' ? t : t?.name || '')).filter(Boolean);
    const authorTag = rawTags.find(t => typeof t === 'object' && String(t.type || '').toLowerCase() === 'author');
    const author = authorTag ? String(authorTag.name || '') : '';
    const status = tagNames.find(t => /^(Completed|Ongoing|Licensed|Axed|Hiatus)$/i.test(t)) || '';
    const genres = tagNames.filter(t => t !== author && t !== status);

    let currentVol = 1;
    const volMap = new Map();
    const usedKeys = new Set();
    let fallbackCh = 1;

    for (const entry of (json.taggings || [])) {
      if (entry && entry.header && !entry.permalink) {
        const vm = String(entry.header).match(/\bVol(?:ume|\.)?\s*(\d+)/i);
        if (vm) currentVol = Number(vm[1]) || currentVol;
        continue;
      }
      if (!entry || !entry.permalink) continue;
      const parsed = parseChapterAndVolumeLabel(entry.title, fallbackCh);
      const volNum = entry.title && /\bVol(?:ume|\.)?\s*\d+/i.test(entry.title) ? parsed.volNum : currentVol;
      let chNum = parsed.chNum;
      while (usedKeys.has(`${volNum}:${chNum}`)) {
        chNum = Math.round((chNum + 0.01) * 100) / 100;
      }
      usedKeys.add(`${volNum}:${chNum}`);
      fallbackCh = Math.floor(chNum) + 1;

      if (!volMap.has(volNum)) volMap.set(volNum, []);
      volMap.get(volNum).push({
        num: chNum,
        name: parsed.chName || entry.title || null,
        mdChapterId: String(entry.permalink),
        pageCount: 0,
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

    return {
      manga: {
        id: permalink || json.permalink || title,
        source: 'dynasty',
        title,
        author,
        description,
        genres,
        tags: genres.map(g => ({ id: g.toLowerCase().replace(/\s+/g, '_'), name: g, group: 'genre' })),
        status,
        year: null,
        coverUrl,
        coverLargeUrl: coverUrl
      },
      volumes,
      totalChapters,
      totalPages: 0
    };
  }

  function parseDynastyChapterPages(json) {
    const pages = Array.isArray(json?.pages) ? json.pages : [];
    return pages
      .map(p => dynastyAbsoluteUrl(typeof p === 'string' ? p : p?.url))
      .filter(Boolean);
  }

  function isPrivateHost(host) {
    return host === 'localhost'
      || host === '127.0.0.1'
      || host === '::1'
      || host.startsWith('10.')
      || host.startsWith('192.168.')
      || /^172\.(1[6-9]|2\d|3[01])\./.test(host)
      || host.endsWith('.local');
  }

  function isAllowedAltImageUrl(rawUrl, source) {
    try {
      const u = new URL(String(rawUrl || '').trim());
      if (u.protocol !== 'https:') return false;
      const host = u.hostname.toLowerCase();
      if (isPrivateHost(host)) return false;
      if (source === 'dynasty') {
        return host === 'dynasty-scans.com' || host.endsWith('.dynasty-scans.com');
      }
      if (source === 'weebcentral') {
        return host === 'weebcentral.com'
          || host.endsWith('.weebcentral.com')
          || host.endsWith('.compsci88.com')
          || host.endsWith('.lowee.us')
          || host.endsWith('.leanbox.us')
          || host.endsWith('.mgcdn.xyz')
          || host.endsWith('.planeptune.us')
          || host.endsWith('.lastation.us')
          || /^scans[\w-]*\.[a-z0-9.-]+$/i.test(host)
          || /^official\.[a-z0-9.-]+$/i.test(host)
          || /^hot\.[a-z0-9.-]+$/i.test(host);
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  return {
    WEEBCENTRAL_TAGS,
    DYNASTY_TAGS,
    stripHtml,
    parseWeebCentralSearchHtml,
    parseWeebCentralSeriesHtml,
    parseWeebCentralChaptersHtml,
    parseWeebCentralPageUrls,
    parseDynastySearchHtml,
    parseDynastySeriesJson,
    parseDynastyChapterPages,
    isAllowedAltImageUrl
  };
});
