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

  const MANGAKATANA_TAGS = [
    { id: 'yuri', name: 'Yuri' },
    { id: 'shoujo-ai', name: 'Shoujo Ai' },
    { id: 'romance', name: 'Romance' },
    { id: 'comedy', name: 'Comedy' },
    { id: 'drama', name: 'Drama' },
    { id: 'fantasy', name: 'Fantasy' },
    { id: 'isekai', name: 'Isekai' },
    { id: 'school-life', name: 'School Life' },
    { id: 'slice-of-life', name: 'Slice of Life' },
    { id: 'action', name: 'Action' },
    { id: 'adventure', name: 'Adventure' },
    { id: 'shoujo', name: 'Shoujo' },
    { id: 'seinen', name: 'Seinen' },
    { id: 'shounen', name: 'Shounen' },
    { id: 'josei', name: 'Josei' },
    { id: 'supernatural', name: 'Supernatural' },
    { id: 'psychological', name: 'Psychological' },
    { id: 'mystery', name: 'Mystery' },
    { id: 'horror', name: 'Horror' },
    { id: 'reincarnation', name: 'Reincarnation' },
    { id: 'historical', name: 'Historical' },
    { id: 'ecchi', name: 'Ecchi' },
    { id: 'webtoon', name: 'Webtoon' },
    { id: 'manhwa', name: 'Manhwa' }
  ];

  const LILYMANGA_TAGS = [
    { id: 'yuri', name: 'Yuri' },
    { id: 'shoujo-ai', name: 'Shoujo Ai' },
    { id: 'romance', name: 'Romance' },
    { id: 'comedy', name: 'Comedy' },
    { id: 'drama', name: 'Drama' },
    { id: 'fantasy', name: 'Fantasy' },
    { id: 'school-life', name: 'School Life' },
    { id: 'slice-of-life', name: 'Slice of Life' },
    { id: 'isekai', name: 'Isekai' },
    { id: 'historical', name: 'Historical' },
    { id: 'supernatural', name: 'Supernatural' },
    { id: 'psychological', name: 'Psychological' },
    { id: 'sci-fi', name: 'Sci-Fi' },
    { id: 'action', name: 'Action' },
    { id: 'oneshot', name: 'Oneshot' },
    { id: 'webtoon', name: 'Webtoon' },
    { id: 'smut', name: 'Smut' },
    { id: 'adult', name: 'Adult' }
  ];

  const MANGAKAKALOT_TAGS = [
    { id: 'yuri', name: 'Yuri' },
    { id: 'shoujo-ai', name: 'Shoujo Ai' },
    { id: 'romance', name: 'Romance' },
    { id: 'comedy', name: 'Comedy' },
    { id: 'drama', name: 'Drama' },
    { id: 'fantasy', name: 'Fantasy' },
    { id: 'isekai', name: 'Isekai' },
    { id: 'school-life', name: 'School Life' },
    { id: 'slice-of-life', name: 'Slice of Life' },
    { id: 'action', name: 'Action' },
    { id: 'adventure', name: 'Adventure' },
    { id: 'shoujo', name: 'Shoujo' },
    { id: 'seinen', name: 'Seinen' },
    { id: 'shounen', name: 'Shounen' },
    { id: 'josei', name: 'Josei' },
    { id: 'supernatural', name: 'Supernatural' },
    { id: 'psychological', name: 'Psychological' },
    { id: 'mystery', name: 'Mystery' },
    { id: 'horror', name: 'Horror' },
    { id: 'historical', name: 'Historical' },
    { id: 'full-color', name: 'Full Color' },
    { id: 'webtoons', name: 'Webtoons' }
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

  function parseMangaKatanaListHtml(html) {
    const raw = String(html || '');
    const listIdx = raw.indexOf('id="book_list"');
    if (listIdx < 0) return [];
    const slice = raw.slice(listIdx);
    const blocks = slice.split(/<div class="item"[^>]*>/i).slice(1);
    const items = [];
    const seen = new Set();

    for (const block of blocks) {
      const titleMatch = block.match(/<h3 class="title">\s*<a[^>]+href="(?:https:\/\/mangakatana\.com)?\/manga\/([a-z0-9._-]+)"[^>]*>([\s\S]*?)<\/a>(?:<span>([\s\S]*?)<\/span>)?/i);
      if (!titleMatch) continue;
      const id = titleMatch[1].trim();
      if (seen.has(id)) continue;
      seen.add(id);

      const title = decodeHtmlEntities(titleMatch[2]).trim();
      const chBadgeRaw = decodeHtmlEntities(titleMatch[3] || '').trim();
      const chMatch = chBadgeRaw.match(/(?:chapter|ch\.?)\s*(\d+(?:\.\d+)?)/i) || chBadgeRaw.match(/(\d+(?:\.\d+)?)\s*chapter/i);
      const latestChapter = chMatch ? chMatch[1] : null;
      const hostedMatch = chBadgeRaw.match(/(\d+)\s*chapter\(s\)/i);

      const coverUrl = block.match(/<img[^>]+src="(https?:\/\/[^"]+)"/i)?.[1]
        || block.match(/srcset="(https?:\/\/[^"\s]+\.webp)/i)?.[1]
        || null;
      const status = decodeHtmlEntities(block.match(/<div class="status[^"]*">[\s\S]*?<\/i>\s*([^<]+)<\/div>/i)?.[1] || '').trim();
      const genresBlock = block.match(/<div class="genres[^"]*">([\s\S]*?)<\/div>/i)?.[1] || '';
      const genreMatches = [...genresBlock.matchAll(/href="(?:https:\/\/mangakatana\.com)?\/genre\/([^"/]+)"[^>]*>([^<]+)<\/a>/gi)];
      const tags = genreMatches.map(g => ({ id: g[1].trim(), name: decodeHtmlEntities(g[2]).trim(), group: 'genre' })).filter(t => t.name);
      const summaryRaw = block.match(/<div class="summary[^"]*">([\s\S]*?)<\/div>/i)?.[1] || '';
      const description = stripHtml(summaryRaw);

      items.push({
        id,
        source: 'mangakatana',
        title,
        author: '',
        description,
        genres: tags.map(t => t.name),
        tags,
        status,
        year: null,
        hostedChapters: hostedMatch ? Number(hostedMatch[1]) : 0,
        latestChapter,
        coverUrl,
        coverLargeUrl: coverUrl
      });
    }
    return items;
  }

  function parseMangaKatanaSeriesHtml(html, seriesId) {
    const raw = String(html || '');
    if (!raw || !raw.includes('class="chapters"')) return null;

    const title = decodeHtmlEntities(raw.match(/<h1 class="heading"[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '').trim();
    if (!title) return null;

    const coverUrl = raw.match(/<div class="cover">[\s\S]{0,400}?<img[^>]+src="([^"]+)"/i)?.[1]
      || raw.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i)?.[1]
      || null;
    const authorBlock = raw.match(/<div class="d-cell-small value authors">([\s\S]*?)<\/div>/i)?.[1] || '';
    const author = [...authorBlock.matchAll(/<a[^>]*>([^<]+)<\/a>/gi)]
      .map(m => decodeHtmlEntities(m[1]).trim())
      .filter(Boolean)
      .join(', ');
    const genresBlock = raw.match(/<div class="genres">([\s\S]*?)<\/div>/i)?.[1] || '';
    const tags = [...genresBlock.matchAll(/href="(?:https:\/\/mangakatana\.com)?\/genre\/([^"/]+)"[^>]*>([^<]+)<\/a>/gi)]
      .map(m => ({ id: m[1].trim(), name: decodeHtmlEntities(m[2]).trim(), group: 'genre' }))
      .filter(t => t.name);
    const status = decodeHtmlEntities(raw.match(/<div class="d-cell-small value status[^"]*">([^<]+)<\/div>/i)?.[1] || '').trim();
    const summaryRaw = raw.match(/<div class="summary">[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '';
    const description = stripHtml(summaryRaw).replace(/\n*Links:\s*[\s\S]*$/i, '').trim();

    const chSection = raw.match(/<div class="chapters">([\s\S]*?)<\/table>/i)?.[1] || '';
    const chMatches = [...chSection.matchAll(/<a[^>]+href="(?:https:\/\/mangakatana\.com)?\/manga\/([a-z0-9._-]+)\/([^"?#\s]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
    const entries = [];
    const seen = new Set();
    for (const m of chMatches) {
      const fullSlug = `${m[1]}/${m[2]}`;
      if (seen.has(fullSlug)) continue;
      seen.add(fullSlug);
      entries.push({ chId: fullSlug, label: decodeHtmlEntities(stripHtml(m[3])).trim() });
    }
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
      .map(([num, chapters]) => ({ num, chapters: chapters.sort((a, b) => a.num - b.num) }));
    const totalChapters = volumes.reduce((s, v) => s + v.chapters.length, 0);

    return {
      manga: {
        id: seriesId,
        source: 'mangakatana',
        title,
        author,
        description,
        genres: tags.map(t => t.name),
        tags,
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

  function parseMangaKatanaPageUrls(html) {
    const raw = String(html || '');
    const arrMatch = raw.match(/var\s+thzq\s*=\s*(\[[\s\S]*?\])/i)
      || raw.match(/var\s+ytaw\s*=\s*(\[[\s\S]*?\])/i)
      || raw.match(/var\s+htnc\s*=\s*(\[[\s\S]*?\])/i);
    if (!arrMatch) return [];
    const urls = [...arrMatch[1].matchAll(/['"](https?:\/\/[^'"]+)['"]/gi)].map(m => decodeHtmlEntities(m[1]).trim());
    return [...new Set(urls)];
  }

  function parseLilyMangaListHtml(html) {
    const raw = String(html || '');
    const items = [];
    const seen = new Set();
    const blocks = raw.split(/class="page-item-detail\b/i).slice(1);

    for (const block of blocks) {
      const titleMatch = block.match(/<div class="post-title[^"]*"[^>]*>[\s\S]*?<a[^>]+href="(?:https:\/\/lilymanga\.net)?\/comic\/([a-z0-9._-]+)\/?(?:"|[^"]*")[^>]*>([\s\S]*?)<\/a>/i);
      const thumbHref = block.match(/href="(?:https:\/\/lilymanga\.net)?\/comic\/([a-z0-9._-]+)\//i)?.[1];
      const slug = (titleMatch?.[1] || thumbHref || '').trim();
      if (!slug || slug === 'feed' || seen.has(slug)) continue;
      seen.add(slug);

      const title = decodeHtmlEntities(
        titleMatch?.[2]
        || block.match(/title="([^"]+)"/i)?.[1]
        || slug.replace(/-/g, ' ')
      ).trim();
      const coverUrl = block.match(/<img[^>]+(?:data-src|src)="\s*(https?:\/\/[^"]+)"/i)?.[1]?.trim() || null;
      const author = [...block.matchAll(/href="[^"]*\/comic-author\/[^"]+"[^>]*>([^<]+)<\/a>/gi)]
        .map(m => decodeHtmlEntities(m[1]).trim())
        .filter(Boolean)
        .join(', ');
      const status = decodeHtmlEntities(
        block.match(/class="manga-title-badges[^"]*"[^>]*>(?:<span[^>]*>)?([^<]+)/i)?.[1]
        || block.match(/<div class="mg_status"[\s\S]*?<div class="summary-content">([^<]+)/i)?.[1]
        || ''
      ).trim();
      const chMatch = block.match(/class="quick-chapter-link"[^>]*>\s*(\d+)\s*chapter/i);
      const genres = [...block.matchAll(/href="[^"]*\/comic-genre\/([^"/]+)\/?"[^>]*>([^<]+)<\/a>/gi)]
        .map(m => ({ id: m[1].trim(), name: decodeHtmlEntities(m[2]).trim(), group: 'genre' }))
        .filter(t => t.name);

      items.push({
        id: slug,
        source: 'lilymanga',
        title,
        author,
        description: '',
        genres: genres.map(g => g.name),
        tags: genres,
        status,
        year: null,
        hostedChapters: chMatch ? Number(chMatch[1]) : 0,
        latestChapter: null,
        coverUrl,
        coverLargeUrl: coverUrl
      });
    }
    return items;
  }

  function parseLilyMangaSeriesHtml(seriesHtml, chaptersHtml, slug) {
    const raw = String(seriesHtml || '');
    const title = decodeHtmlEntities(
      raw.match(/<div class="post-title">\s*<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
      || raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
      || ''
    ).trim() || slug.replace(/-/g, ' ');
    const coverUrl = raw.match(/<div class="summary_image">[\s\S]{0,400}?<img[^>]+(?:data-src|src)="\s*(https?:\/\/[^"]+)"/i)?.[1]?.trim() || null;
    const author = [...raw.matchAll(/<div class="author-content">([\s\S]*?)<\/div>/gi)]
      .flatMap(b => [...b[1].matchAll(/<a[^>]*>([^<]+)<\/a>/gi)].map(a => decodeHtmlEntities(a[1]).trim()))
      .filter(Boolean)
      .join(', ');
    const tags = [...raw.matchAll(/href="[^"]*\/comic-genre\/([^"/]+)\/?"[^>]*>([^<]+)<\/a>/gi)]
      .map(m => ({ id: m[1].trim(), name: decodeHtmlEntities(m[2]).trim(), group: 'genre' }))
      .filter((t, i, arr) => t.name && arr.findIndex(x => x.id === t.id) === i);
    const status = decodeHtmlEntities(
      raw.match(/<h5>\s*Status\s*<\/h5>[\s\S]{0,120}?<div class="summary-content">\s*([^<]+)/i)?.[1] || ''
    ).trim();
    const descMatch = raw.match(/<div class="description-summary">[\s\S]*?<div class="summary__content[^"]*">([\s\S]*?)<\/div>/i)?.[1] || '';
    const descParagraphs = [...descMatch.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)]
      .map(p => stripHtml(p[1]))
      .filter(txt => txt && !/amzn\.to|affiliate/i.test(txt));
    const description = descParagraphs.join('\n\n') || stripHtml(descMatch);

    const chSource = String(chaptersHtml || seriesHtml || '');
    const chMatches = [...chSource.matchAll(/<li[^>]*class="[^"]*wp-manga-chapter[^"]*"[^>]*>[\s\S]*?<a[^>]+href="(?:https:\/\/lilymanga\.net)?\/comic\/([^"?#]+?)\/?"[^>]*>([\s\S]*?)<\/a>/gi)];
    const entries = [];
    const seen = new Set();
    for (const m of chMatches) {
      const chPath = m[1].replace(/^\/+|\/+$/g, '');
      if (!chPath || seen.has(chPath)) continue;
      seen.add(chPath);
      const label = decodeHtmlEntities(stripHtml(m[2])).trim();
      entries.push({ chId: chPath, label });
    }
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
      .map(([num, chapters]) => ({ num, chapters: chapters.sort((a, b) => a.num - b.num) }));
    const totalChapters = volumes.reduce((s, v) => s + v.chapters.length, 0);

    return {
      manga: {
        id: slug,
        source: 'lilymanga',
        title,
        author,
        description,
        genres: tags.map(t => t.name),
        tags,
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

  function parseLilyMangaPageUrls(html) {
    const raw = String(html || '');
    const rcIdx = raw.indexOf('<div class="reading-content');
    const slice = rcIdx >= 0 ? raw.slice(rcIdx, rcIdx + 120000) : raw;
    const imgs = [];
    const seen = new Set();
    for (const m of slice.matchAll(/<img\b([^>]+)>/gi)) {
      const attrs = m[1];
      if (!/wp-manga-chapter-img/i.test(attrs)) continue;
      const srcMatch = attrs.match(/(?:data-src|data-lazy-src|src)=["']\s*(https?:\/\/[^"']+)["']/i);
      if (!srcMatch) continue;
      const u = decodeHtmlEntities(srcMatch[1]).trim();
      if (!u || /Lily-Manga-2\.png|cropped-lily-logo/i.test(u) || seen.has(u)) continue;
      seen.add(u);
      imgs.push(u);
    }
    return imgs;
  }

  function parseMangaKakalotListHtml(html) {
    const raw = String(html || '');
    const items = [];
    const seen = new Set();

    // 1. Genre / Top view list (.list-comic-item-wrap)
    const genreBlocks = raw.split(/<div class="list-comic-item-wrap">/i).slice(1);
    for (const block of genreBlocks) {
      const hrefMatch = block.match(/href="(?:https:\/\/www\.mangakakalot\.gg)?\/manga\/([a-z0-9._-]+)"/i);
      if (!hrefMatch) continue;
      const slug = hrefMatch[1].trim();
      if (seen.has(slug)) continue;
      seen.add(slug);
      const title = decodeHtmlEntities(
        block.match(/<h3[^>]*>[\s\S]*?<a[^>]+title="([^"]+)"/i)?.[1]
        || block.match(/<h3[^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i)?.[1]
        || slug.replace(/-/g, ' ')
      ).trim();
      const coverUrl = block.match(/<img[^>]+(?:data-src|src)="(https?:\/\/[^"]+)"/i)?.[1] || null;
      const chTxt = block.match(/Chapter\s*(\d+(?:\.\d+)?)/i)?.[1] || null;
      items.push({
        id: slug,
        source: 'mangakakalot',
        title,
        author: '',
        description: '',
        genres: [],
        tags: [],
        status: '',
        year: null,
        hostedChapters: 0,
        latestChapter: chTxt,
        coverUrl,
        coverLargeUrl: coverUrl
      });
    }

    // 2. Search results (.story_item)
    const searchBlocks = raw.split(/<div class="story_item"[^>]*>/i).slice(1);
    for (const block of searchBlocks) {
      const nameMatch = block.match(/<h3 class="story_name">\s*<a[^>]+href="(?:https:\/\/www\.mangakakalot\.gg)?\/manga\/([a-z0-9._-]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!nameMatch) continue;
      const slug = nameMatch[1].trim();
      if (seen.has(slug)) continue;
      seen.add(slug);
      const title = decodeHtmlEntities(nameMatch[2]).trim();
      const coverUrl = block.match(/<img[^>]+src="(https?:\/\/[^"]+)"/i)?.[1] || null;
      const author = decodeHtmlEntities(block.match(/Author\(s\)\s*:\s*([^<\n]+)/i)?.[1] || '').trim();
      const chTxt = block.match(/Chapter\s*(\d+(?:\.\d+)?)/i)?.[1] || null;
      items.push({
        id: slug,
        source: 'mangakakalot',
        title,
        author,
        description: '',
        genres: [],
        tags: [],
        status: '',
        year: null,
        hostedChapters: 0,
        latestChapter: chTxt,
        coverUrl,
        coverLargeUrl: coverUrl
      });
    }

    return items;
  }

  function parseMangaKakalotSeriesHtml(seriesHtml, chaptersJson, slug) {
    const raw = String(seriesHtml || '');
    const title = decodeHtmlEntities(
      raw.match(/<ul class="manga-info-text">[\s\S]{0,300}?<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
      || raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1]
      || ''
    ).trim() || slug.replace(/-/g, ' ');
    const coverUrl = raw.match(/<div class="manga-info-pic">[\s\S]{0,300}?<img[^>]+src="(https?:\/\/[^"]+)"/i)?.[1] || null;
    const authorRaw = decodeHtmlEntities(raw.match(/<li>\s*Author\(s\)\s*:\s*([\s\S]*?)<\/li>/i)?.[1] || '');
    const author = stripHtml(authorRaw).replace(/^Updating,?\s*/i, '').replace(/,\s*Updating$/i, '').trim();
    const status = decodeHtmlEntities(raw.match(/<li>\s*Status\s*:\s*([^<]+)/i)?.[1] || '').trim();
    const genresLine = raw.match(/Genres\s*:([\s\S]*?)<\/li>/i)?.[1] || '';
    const tags = [...genresLine.matchAll(/href="[^"]*\/genre\/([^"/]+)"[^>]*>([^<]+)<\/a>/gi)]
      .map(m => ({ id: m[1].trim(), name: decodeHtmlEntities(m[2]).trim(), group: 'genre' }))
      .filter(t => t.name);
    const boxRaw = raw.match(/<div id="contentBox"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || '';
    const description = stripHtml(boxRaw).replace(/^[^\n]*summary:\s*/i, '').trim();

    const rawChs = Array.isArray(chaptersJson?.data?.chapters) ? chaptersJson.data.chapters
      : (Array.isArray(chaptersJson?.chapters) ? chaptersJson.chapters : []);
    const entries = rawChs.slice().reverse().map((c, idx) => ({
      chId: `${slug}/${String(c.chapter_slug || '').trim()}`,
      label: String(c.chapter_name || `Chapter ${c.chapter_num ?? idx + 1}`).trim(),
      num: Number.isFinite(Number(c.chapter_num)) ? Number(c.chapter_num) : null
    })).filter(e => e.chId && !e.chId.endsWith('/'));

    const volMap = new Map();
    const usedKeys = new Set();
    entries.forEach((item, idx) => {
      const parsed = parseChapterAndVolumeLabel(item.label, idx + 1);
      let chNum = item.num !== null ? item.num : parsed.chNum;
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
      .map(([num, chapters]) => ({ num, chapters: chapters.sort((a, b) => a.num - b.num) }));
    const totalChapters = volumes.reduce((s, v) => s + v.chapters.length, 0);

    return {
      manga: {
        id: slug,
        source: 'mangakakalot',
        title,
        author,
        description,
        genres: tags.map(t => t.name),
        tags,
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

  function parseMangaKakalotPageUrls(html) {
    const raw = String(html || '');
    const crIdx = raw.indexOf('container-chapter-reader');
    const slice = crIdx >= 0 ? raw.slice(crIdx, crIdx + 120000) : raw;
    const imgs = [...slice.matchAll(/<img[^>]+src=['"](https?:\/\/[^'"]+)['"]/gi)]
      .map(m => decodeHtmlEntities(m[1]).trim())
      .filter(u => u && !/\/images\/404|logo|avatar/i.test(u));
    return [...new Set(imgs)];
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
      if (source === 'mangakatana') {
        return host === 'mangakatana.com' || host.endsWith('.mangakatana.com');
      }
      if (source === 'lilymanga') {
        return host === 'lilymanga.net' || host.endsWith('.lilymanga.net');
      }
      if (source === 'mangakakalot') {
        return host === 'mangakakalot.gg'
          || host.endsWith('.mangakakalot.gg')
          || host.endsWith('.2xstorage.com')
          || host === 'waitst.com'
          || host.endsWith('.waitst.com')
          || host.endsWith('.mkklcdnv6temp.com')
          || host.endsWith('.mangagoku.com');
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  return {
    WEEBCENTRAL_TAGS,
    DYNASTY_TAGS,
    MANGAKATANA_TAGS,
    LILYMANGA_TAGS,
    MANGAKAKALOT_TAGS,
    stripHtml,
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
    parseMangaKakalotListHtml,
    parseMangaKakalotSeriesHtml,
    parseMangaKakalotPageUrls,
    isAllowedAltImageUrl
  };
});
