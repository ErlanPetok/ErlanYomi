(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ErlanAltSourcesParser = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  function decodeHtmlEntities(str) {
    return String(str || '')
      .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
      .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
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

  const COMIX_TAGS = [
    { id: '13', name: 'Girls Love (Yuri)' },
    { id: '23', name: 'Romance' },
    { id: '9', name: 'Comedy' },
    { id: '11', name: 'Drama' },
    { id: '12', name: 'Fantasy' },
    { id: '16', name: 'Isekai' },
    { id: '25', name: 'Slice of Life' },
    { id: '6', name: 'Action' },
    { id: '7', name: 'Adventure' },
    { id: '14', name: 'Historical' },
    { id: '15', name: 'Horror' },
    { id: '17', name: 'Magical Girls' },
    { id: '18', name: 'Mecha' },
    { id: '20', name: 'Mystery' },
    { id: '22', name: 'Psychological' },
    { id: '24', name: 'Sci-Fi' },
    { id: '26', name: 'Sports' },
    { id: '27', name: 'Superhero' },
    { id: '28', name: 'Thriller' },
    { id: '29', name: 'Tragedy' },
    { id: '30', name: 'Wuxia' },
    { id: '8', name: 'Boys Love' },
    { id: '10', name: 'Crime' },
    { id: '40', name: 'Harem' },
    { id: '93164', name: '4-Koma' },
    { id: '93170', name: 'Long Strip' },
    { id: '93169', name: 'Oneshot' },
    { id: '93171', name: 'Web Comic' }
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

  function comixAbsoluteUrl(pathOrUrl, origin = 'https://comix.li') {
    const raw = String(pathOrUrl || '').trim();
    if (!raw) return null;
    if (/^https?:\/\//i.test(raw)) return raw;
    const base = String(origin || 'https://comix.li').replace(/\/+$/, '');
    return `${base}${raw.startsWith('/') ? '' : '/'}${raw}`;
  }

  function cleanComixDescription(item) {
    let text = '';
    if (item?.synopsisHtml) {
      text = stripHtml(item.synopsisHtml);
    } else if (item?.synopsis) {
      text = String(item.synopsis)
        .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1');
    }
    return String(text || '')
      .replace(/\n*(?:Original (?:Webtoon|Novel)|Official Translations?)\s*:[\s\S]*$/i, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function formatComixStatus(status) {
    const s = String(status || '').trim().toLowerCase();
    if (s === 'releasing') return 'Ongoing';
    if (s === 'finished') return 'Completed';
    if (s === 'hiatus') return 'Hiatus';
    if (s === 'cancelled' || s === 'canceled') return 'Cancelled';
    return status ? String(status).trim() : '';
  }

  function parseComixListItems(data, origin = 'https://comix.li') {
    const rawItems = Array.isArray(data?.items)
      ? data.items
      : (Array.isArray(data?.result?.items) ? data.result.items : []);
    const seen = new Set();
    const out = [];

    for (const m of rawItems) {
      const hid = String(m?.hid || '').trim();
      if (!hid || seen.has(hid)) continue;
      seen.add(hid);

      const authorList = [...(m.authors || []), ...(m.artists || [])]
        .map(a => String(a?.title || a?.name || '').trim())
        .filter(Boolean);
      const author = [...new Set(authorList)].join(', ');

      const rawTags = [...(m.genres || []), ...(m.formats || [])];
      const tags = rawTags
        .map(t => ({
          id: t?.id !== undefined ? String(t.id) : '',
          name: String(t?.title || t?.name || '').trim(),
          group: 'genre'
        }))
        .filter((t, idx, arr) => t.name && arr.findIndex(x => x.name === t.name) === idx);

      const latest = m.latestChapter !== undefined && m.latestChapter !== null && Number(m.latestChapter) > 0
        ? String(m.latestChapter)
        : null;

      out.push({
        id: hid,
        source: 'comix',
        title: String(m.title || hid).trim(),
        author,
        description: cleanComixDescription(m),
        genres: tags.map(t => t.name),
        tags,
        status: formatComixStatus(m.status),
        year: m.year ? Number(m.year) : null,
        hostedChapters: latest ? Math.floor(Number(latest)) || 0 : 0,
        latestChapter: latest,
        coverUrl: comixAbsoluteUrl(m.poster?.medium || m.poster?.large, origin),
        coverLargeUrl: comixAbsoluteUrl(m.poster?.large || m.poster?.medium, origin)
      });
    }
    return out;
  }

  function cleanComixChapterTitle(rawName, chNum) {
    const clean = String(rawName || '').replace(/\s+/g, ' ').trim();
    if (!clean) return null;
    if (/^\([^)]{1,24}\)$/.test(clean)) return null;
    const stripped = clean
      .replace(/^(?:Chapter|Ch\.?)\s*\d+(?:\.\d+)?(?:\s*[-:·]\s*Volume\s*\d+)?\s*(?:\([^)]+\))?\s*/i, '')
      .replace(/\s*\(1r0n\)\s*$/i, '')
      .trim();
    if (!stripped || stripped === String(chNum)) return null;
    return stripped;
  }

  function scoreComixChapterRelease(c) {
    let score = 0;
    const vol = Number(c?.volume || 0);
    if (vol > 0) score += 1000;
    if (c?.isOfficial) score += 400;
    const gName = String(c?.group?.name || '').trim();
    if (gName && !/^official$/i.test(gName)) score += 120;
    else if (gName) score += 80;
    const title = cleanComixChapterTitle(c?.name, c?.number);
    if (title) score += 40;
    score += Math.min(Number(c?.votes || 0), 200) * 5;
    return score;
  }

  function parseComixSeriesData(detailRaw, rawChapters, hid, origin = 'https://comix.li') {
    const detail = detailRaw?.result || detailRaw;
    if (!detail || !detail.title) return null;

    const seriesHid = String(detail.hid || hid || '').trim();
    const authorList = [...(detail.authors || []), ...(detail.artists || [])]
      .map(a => String(a?.title || a?.name || '').trim())
      .filter(Boolean);
    const author = [...new Set(authorList)].join(', ');
    const rawTags = [...(detail.genres || []), ...(detail.formats || [])];
    const tags = rawTags
      .map(t => ({
        id: t?.id !== undefined ? String(t.id) : '',
        name: String(t?.title || t?.name || '').trim(),
        group: 'genre'
      }))
      .filter((t, idx, arr) => t.name && arr.findIndex(x => x.name === t.name) === idx);

    const allChs = Array.isArray(rawChapters) ? rawChapters : [];
    const enChs = allChs.filter(c => String(c?.language || 'en').toLowerCase() === 'en');
    const langPool = enChs.length ? enChs : allChs;

    const regularPool = langPool.filter(c => !(c?.isVolumeRelease && Number(c?.number || 0) === 0));
    const pool = regularPool.length ? regularPool : langPool;

    // Group by chapter number and pick the highest-quality release (official/volume-tagged/voted),
    // while inheriting a readable chapter title from sibling releases if the official release lacks one.
    const byNumber = new Map();
    for (const c of pool) {
      const chNum = Number(c?.number);
      if (!Number.isFinite(chNum)) continue;
      if (!byNumber.has(chNum)) byNumber.set(chNum, []);
      byNumber.get(chNum).push(c);
    }

    // Filter out ripper split duplicates like 45.1 / 45.2 labeled "(1r0n)" when full Chapter 45 exists
    const selectedEntries = [];
    for (const [chNum, group] of [...byNumber.entries()].sort((a, b) => a[0] - b[0])) {
      const frac = Math.round((chNum % 1) * 100) / 100;
      const baseInt = Math.floor(chNum);
      const isRipSplit = frac > 0 && frac < 0.5 && byNumber.has(baseInt)
        && group.every(c => /^\([^)]+\)$/.test(String(c?.name || '').trim()) || !String(c?.name || '').trim());
      if (isRipSplit) continue;

      group.sort((a, b) => scoreComixChapterRelease(b) - scoreComixChapterRelease(a));
      const best = group[0];
      const fallbackTitle = group
        .map(c => cleanComixChapterTitle(c?.name, chNum))
        .find(Boolean) || null;
      const explicitVol = group
        .map(c => Number(c?.volume || 0))
        .find(v => v > 0) || 0;

      selectedEntries.push({
        id: String(best.id),
        num: chNum,
        volume: explicitVol,
        name: cleanComixChapterTitle(best.name, chNum) || fallbackTitle
      });
    }

    let lastKnownVol = 1;
    const volMap = new Map();
    const usedKeys = new Set();

    for (const entry of selectedEntries) {
      const volNum = entry.volume > 0 ? entry.volume : lastKnownVol;
      if (entry.volume > 0) lastKnownVol = entry.volume;

      let chNum = entry.num;
      while (usedKeys.has(`${volNum}:${chNum}`)) {
        chNum = Math.round((chNum + 0.01) * 100) / 100;
      }
      usedKeys.add(`${volNum}:${chNum}`);

      if (!volMap.has(volNum)) volMap.set(volNum, []);
      volMap.get(volNum).push({
        num: chNum,
        name: entry.name,
        mdChapterId: entry.id,
        pageCount: 0,
        keys: []
      });
    }

    const volumes = [...volMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([num, chapters]) => ({ num, chapters: chapters.sort((a, b) => a.num - b.num) }));
    const totalChapters = volumes.reduce((s, v) => s + v.chapters.length, 0);

    return {
      manga: {
        id: seriesHid,
        source: 'comix',
        title: String(detail.title || seriesHid).trim(),
        author,
        description: cleanComixDescription(detail),
        genres: tags.map(t => t.name),
        tags,
        status: formatComixStatus(detail.status),
        year: detail.year ? Number(detail.year) : null,
        coverUrl: comixAbsoluteUrl(detail.poster?.medium || detail.poster?.large, origin),
        coverLargeUrl: comixAbsoluteUrl(detail.poster?.large || detail.poster?.medium, origin)
      },
      volumes,
      totalChapters,
      totalPages: 0
    };
  }

  function parseComixPageUrls(chapterJson) {
    const items = chapterJson?.pages?.items
      || chapterJson?.result?.pages?.items
      || chapterJson?.images
      || [];
    const urls = [];
    const seen = new Set();
    for (const item of items) {
      const u = typeof item === 'string' ? item.trim() : String(item?.url || '').trim();
      if (!/^https:\/\//i.test(u) || seen.has(u)) continue;
      seen.add(u);
      urls.push(u);
    }
    return urls;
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
      if (source === 'comix') {
        if (u.port && u.port !== '443') return false;
        if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) return false;
        return host === 'comix.li'
          || host === 'comix.st'
          || host === 'comix.ws'
          || host.endsWith('.comix.li')
          || host.endsWith('.comix.st')
          || host.endsWith('.comix.ws')
          || u.pathname.startsWith('/hi/')
          || u.pathname.startsWith('/images/covers/');
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  function normalizeTitleForMatch(str) {
    return decodeHtmlEntities(String(str || ''))
      .toLowerCase()
      .replace(/['’`]/g, '')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function scoreTitleSimilarity(query, candidate) {
    const q = normalizeTitleForMatch(query);
    const c = normalizeTitleForMatch(candidate);
    if (!q || !c) return 0;
    if (q === c) return 100;
    if (c.startsWith(q) || q.startsWith(c)) return 88;
    const stop = new Set(['the', 'a', 'an', 'of', 'in', 'to', 'no', 'wo', 'wa', 'ga', 'and', 'with']);
    const qTokens = q.split(' ').filter(t => t.length > 1 && !stop.has(t));
    const cTokens = c.split(' ').filter(t => t.length > 1 && !stop.has(t));
    const qUse = qTokens.length ? qTokens : q.split(' ').filter(Boolean);
    const cSet = new Set(cTokens.length ? cTokens : c.split(' ').filter(Boolean));
    if (!qUse.length || !cSet.size) return 0;
    let hits = 0;
    for (const tok of qUse) {
      if (cSet.has(tok)) hits++;
      else if ([...cSet].some(ct => ct.includes(tok) || tok.includes(ct))) hits += 0.6;
    }
    const overlap = hits / Math.max(qUse.length, cSet.size);
    const queryCoverage = hits / qUse.length;
    return Math.round((queryCoverage * 0.65 + overlap * 0.35) * 85);
  }

  function detectChapterGaps(volumes) {
    const allOrdered = [];
    const sortedVols = (volumes || []).slice().sort((a, b) => Number(a.num) - Number(b.num));
    for (const v of sortedVols) {
      const chs = (v.chapters || []).slice().sort((a, b) => Number(a.num) - Number(b.num));
      for (const c of chs) {
        const n = Number(c?.num);
        if (Number.isFinite(n)) allOrdered.push({ vol: Number(v.num), ch: n });
      }
    }
    const gaps = [];
    for (let i = 0; i < allOrdered.length - 1; i++) {
      const a = allOrdered[i];
      const b = allOrdered[i + 1];
      if (b.ch - a.ch > 1.5) {
        gaps.push({
          vol: a.vol,
          nextVol: b.vol,
          fromCh: a.ch,
          toCh: b.ch,
          label: a.vol === b.vol
            ? `Vol ${a.vol}: Ch ${a.ch} → Ch ${b.ch}`
            : `Vol ${a.vol} Ch ${a.ch} → Vol ${b.vol} Ch ${b.ch}`
        });
      }
    }
    return gaps;
  }

  function fillMangaChapterGaps(baseVolumes, altPayloads) {
    const clonedVols = (baseVolumes || []).map(v => ({
      ...v,
      num: Number(v.num) || 1,
      chapters: (v.chapters || []).map(c => ({
        ...c,
        keys: Array.isArray(c.keys) ? c.keys.slice() : []
      }))
    }));
    const gaps = detectChapterGaps(clonedVols);
    if (!gaps.length || !Array.isArray(altPayloads) || !altPayloads.length) {
      return { volumes: clonedVols, addedCount: 0, filledFromSources: [], gapsRemaining: gaps.length };
    }

    const ownedNums = new Set();
    for (const v of clonedVols) {
      for (const c of v.chapters) {
        const n = Number(c.num);
        if (Number.isFinite(n)) ownedNums.add(Math.round(n * 100) / 100);
      }
    }

    const isInsideGap = (chNum) => gaps.some(g => chNum > g.fromCh + 0.05 && chNum < g.toCh - 0.05);

    const resolveTargetVolumeNum = (chNum, preferredAltVolNum) => {
      // 1. Match existing volume whose chapter span brackets chNum
      for (const v of clonedVols) {
        if (!v.chapters.length) continue;
        const nums = v.chapters.map(c => Number(c.num)).filter(Number.isFinite);
        if (!nums.length) continue;
        const minV = Math.min(...nums);
        const maxV = Math.max(...nums);
        if (chNum >= minV && chNum <= maxV) return v.num;
      }
      const gap = gaps.find(g => chNum > g.fromCh && chNum < g.toCh);
      // 2. Only accept alt volume number if it fits chronologically between gap.vol and gap.nextVol
      const altV = Number(preferredAltVolNum) || 0;
      if (altV > 0) {
        if (!gap || (altV >= gap.vol && altV <= gap.nextVol)) {
          return altV;
        }
      }
      // 3. Fallback: append cleanly to the volume where the gap starts
      return gap ? gap.vol : (clonedVols[0]?.num || 1);
    };

    const filledFromSources = new Set();
    let addedCount = 0;

    for (const alt of altPayloads) {
      const altSource = String(alt?.source || '').trim();
      const altLabel = String(alt?.sourceLabel || altSource || '').trim();
      if (!altSource || !Array.isArray(alt?.volumes)) continue;

      for (const altVol of alt.volumes) {
        for (const altCh of altVol.chapters || []) {
          const chNum = Math.round(Number(altCh?.num) * 100) / 100;
          if (!Number.isFinite(chNum) || !altCh?.mdChapterId) continue;
          if (ownedNums.has(chNum)) continue;
          if (!isInsideGap(chNum)) continue;

          const targetVolNum = resolveTargetVolumeNum(chNum, altVol.num);
          let targetVol = clonedVols.find(v => v.num === targetVolNum);
          if (!targetVol) {
            targetVol = { num: targetVolNum, chapters: [] };
            clonedVols.push(targetVol);
          }

          targetVol.chapters.push({
            num: chNum,
            name: altCh.name || null,
            mdChapterId: altCh.mdChapterId,
            chSourceType: altSource,
            chSourceLabel: altLabel,
            pageCount: altCh.pageCount || 0,
            keys: Array.isArray(altCh.keys) ? altCh.keys.slice() : [],
            _keysFetchedAt: 0
          });
          ownedNums.add(chNum);
          filledFromSources.add(altLabel || altSource);
          addedCount++;
        }
      }
    }

    clonedVols.sort((a, b) => a.num - b.num);
    for (const v of clonedVols) {
      v.chapters.sort((a, b) => Number(a.num) - Number(b.num));
    }

    const remaining = detectChapterGaps(clonedVols);
    return {
      volumes: clonedVols,
      addedCount,
      filledFromSources: [...filledFromSources],
      gapsRemaining: remaining.length
    };
  }

  function rankMultiSourceResults(items, query) {
    const q = String(query || '').trim();
    const list = Array.isArray(items) ? items.slice() : [];
    const scored = list.map((item, idx) => {
      const sim = q ? scoreTitleSimilarity(q, item?.title || '') : 50;
      const chCount = Number(item?.hostedChapters || Number(item?.latestChapter) || 0);
      const chBonus = chCount > 0 ? Math.min(20, Math.log2(chCount + 1) * 2.5) : -8;
      const metaBonus = (item?.coverUrl ? 4 : 0) + (item?.description ? 3 : 0) + (item?.author ? 2 : 0);
      const score = sim + chBonus + metaBonus - (idx * 0.01);
      return { item, score, sim };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored.map(x => x.item);
  }

  return {
    WEEBCENTRAL_TAGS,
    DYNASTY_TAGS,
    MANGAKATANA_TAGS,
    LILYMANGA_TAGS,
    COMIX_TAGS,
    stripHtml,
    normalizeTitleForMatch,
    scoreTitleSimilarity,
    detectChapterGaps,
    fillMangaChapterGaps,
    rankMultiSourceResults,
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
    comixAbsoluteUrl,
    parseComixListItems,
    parseComixSeriesData,
    parseComixPageUrls,
    isAllowedAltImageUrl
  };
});
