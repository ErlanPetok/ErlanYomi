(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ErlanDriveParser = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function decodeHtmlEntities(str) {
    return String(str || '')
      .replace(/&amp;/g, '&')
      .replace(/&#39;|&apos;|&#x27;/gi, "'")
      .replace(/&quot;|&#34;/gi, '"')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
  }

  function extractDriveFolderId(input) {
    const s = String(input || '').trim();
    if (!s) return null;
    const folderMatch = s.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
    if (folderMatch) return folderMatch[1];
    const idParam = s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
    if (idParam) return idParam[1];
    if (/^[a-zA-Z0-9_-]{15,}$/.test(s)) return s;
    return null;
  }

  function isImageFilename(name) {
    return /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(String(name || ''));
  }

  function parseVolNum(name) {
    if (!name) return null;
    const s = String(name);
    let m = s.match(/\b(?:vol(?:ume)?|v)\s*[.\-_]?\s*0*(\d+)/i);
    if (m) return parseInt(m[1], 10);
    m = s.match(/^\s*0*(\d+)\s*$/);
    if (m) return parseInt(m[1], 10);
    return null;
  }

  function parseChNum(name) {
    if (!name) return null;
    const s = String(name);
    let m = s.match(/\bch(?:apter)?\s*[.\-_]?\s*0*(\d+(?:\.\d+)?)/i);
    if (m) return parseFloat(m[1]);
    m = s.match(/^\s*0*(\d+(?:\.\d+)?)\s*$/);
    if (m) return parseFloat(m[1]);
    return null;
  }

  function parsePageNum(filename) {
    const s = String(filename || '');
    const m = s.match(/\bpage\s*[.\-_]?\s*0*(\d+)/i);
    if (m) return parseInt(m[1], 10);
    const nums = [...s.matchAll(/(\d+)/g)];
    if (nums.length) return parseInt(nums[nums.length - 1][1], 10);
    return 0;
  }

  function stripFileExt(s) {
    return String(s || '').replace(/\.(cbz|zip|cbr|rar|7z|pdf|jpe?g|png|webp|gif|bmp|avif)$/i, '');
  }

  function cleanChapterName(s) {
    s = String(s || '');
    s = s.replace(/\s*[\[\(]\s*(?:digital|web|official|raw|[^\]\)]*(?:scans?|scanlations?|group|team|fansub|translations?)[^\]\)]*)\s*[\]\)]\s*/gi, ' ');
    s = s.replace(/\s+/g, ' ').trim();
    s = s.replace(/^[\s\-–—_:.,]+/, '').replace(/[\s\-–—_:,]+$/, '').trim();
    if (s && !/\s/.test(s) && s.includes('_')) s = s.replace(/_+/g, ' ').trim();
    return s;
  }

  function parseChapterFolder(name) {
    const s = stripFileExt(String(name || '')).trim();
    const volMatches = [...s.matchAll(/\bvol(?:ume)?\.?\s*[-_]?\s*0*(\d+)/gi)];
    const volM = volMatches.length ? volMatches[volMatches.length - 1] : null;
    const vol = volM ? parseInt(volM[1], 10) : null;
    const volEnd = volM ? volM.index + volM[0].length : 0;
    const chMatches = [...s.matchAll(/\bch(?:apter)?\.?\s*[-_]?\s*0*(\d+(?:\.\d+)?)/gi)];
    let pick = null;
    if (chMatches.length) {
      const after = chMatches.filter(x => x.index >= volEnd);
      pick = (volM && after.length) ? after[0] : chMatches[chMatches.length - 1];
    }
    let ch = null;
    let chName = '';
    if (pick) {
      ch = parseFloat(pick[1]);
      chName = cleanChapterName(s.slice(pick.index + pick[0].length));
    }
    return { vol, ch, name: chName };
  }

  function parseEmbeddedFolderHtml(html) {
    const entries = [];
    const text = String(html || '');
    const re = /id="entry-([a-zA-Z0-9_-]+)"[\s\S]*?<a href="([^"]+)"[\s\S]*?<div class="flip-entry-title">([^<]+)<\/div>/g;
    let m;
    while ((m = re.exec(text))) {
      const href = m[2];
      const title = decodeHtmlEntities(m[3]).trim();
      const isFolder = href.includes('/folders/');
      let id = m[1];
      if (isFolder) {
        const fm = href.match(/\/folders\/([a-zA-Z0-9_-]+)/);
        if (fm) id = fm[1];
      } else {
        const fileM = href.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
        if (fileM) id = fileM[1];
      }
      entries.push({ id, title, isFolder, href });
    }
    return entries;
  }

  function sortImageEntries(files) {
    return files.slice().sort((a, b) => {
      const pa = parsePageNum(a.title || a.name);
      const pb = parsePageNum(b.title || b.name);
      if (pa !== pb) return pa - pb;
      return String(a.title || a.name).localeCompare(String(b.title || b.name), undefined, { numeric: true });
    });
  }

  /**
   * Build structured volumes array from flattened folder items.
   * Each item: { volFolderName?: string, chFolderName?: string, files: [{ id, title }] }
   */
  function buildDriveVolumes(items) {
    const volumesMap = new Map();
    let fallbackVol = 1;
    let fallbackCh = 1;

    for (const item of items) {
      const files = sortImageEntries((item.files || []).filter(f => isImageFilename(f.title || f.name)));
      if (!files.length) continue;

      const chMeta = parseChapterFolder(item.chFolderName || '');
      let volNum = chMeta.vol;
      let chNum = chMeta.ch;
      let chName = chMeta.name || '';

      if (volNum === null && item.volFolderName) {
        volNum = parseVolNum(item.volFolderName);
      }
      if (chNum === null && item.chFolderName) {
        chNum = parseChNum(item.chFolderName);
      }
      if (volNum === null) volNum = fallbackVol;
      if (chNum === null) chNum = fallbackCh++;

      if (!volumesMap.has(volNum)) volumesMap.set(volNum, { num: volNum, chapters: [] });
      const volObj = volumesMap.get(volNum);

      const keys = files.map(f => `gdrive:${f.id}`);
      const existing = volObj.chapters.find(c => Number(c.num) === Number(chNum));
      if (existing) {
        existing.keys = existing.keys.concat(keys);
        existing.pageCount = existing.keys.length;
        if (!existing.name && chName) existing.name = chName;
      } else {
        volObj.chapters.push({
          num: chNum,
          name: chName || null,
          pageCount: keys.length,
          keys
        });
      }
    }

    const volumes = [...volumesMap.values()].sort((a, b) => a.num - b.num);
    for (const v of volumes) {
      v.chapters.sort((a, b) => a.num - b.num);
    }
    const totalPages = volumes.reduce((s, v) => s + v.chapters.reduce((cs, c) => cs + c.pageCount, 0), 0);
    const coverKey = volumes[0]?.chapters[0]?.keys[0] || null;
    return { volumes, totalPages, coverKey };
  }

  return {
    decodeHtmlEntities,
    extractDriveFolderId,
    isImageFilename,
    parseVolNum,
    parseChNum,
    parsePageNum,
    stripFileExt,
    cleanChapterName,
    parseChapterFolder,
    parseEmbeddedFolderHtml,
    sortImageEntries,
    buildDriveVolumes
  };
}));
