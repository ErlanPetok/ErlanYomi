(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ErlanSpreadAlignment = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function normalizeAlignmentConfig(cfg) {
    const offset = cfg && Number(cfg.offset) ? 1 : 0;
    const rawEmpty = Array.isArray(cfg?.emptyBefore) ? cfg.emptyBefore : [];
    const emptySet = new Set();
    for (const p of rawEmpty) {
      const n = Math.floor(Number(p));
      if (Number.isFinite(n) && n >= 1) emptySet.add(n);
    }
    return {
      offset,
      emptyBefore: [...emptySet].sort((a, b) => a - b)
    };
  }

  function resolveChapterAlignment(manga, volumeNum, chapterNum, globalOffset = false) {
    const da = manga && manga.doubleAlign;
    const chKey = `${volumeNum}:${chapterNum}`;
    if (da && typeof da === 'object') {
      if (da.chapters && da.chapters[chKey]) {
        return normalizeAlignmentConfig(da.chapters[chKey]);
      }
      if (da.default) {
        return normalizeAlignmentConfig(da.default);
      }
    }
    return { offset: globalOffset ? 1 : 0, emptyBefore: [] };
  }

  function saveChapterAlignment(manga, volumeNum, chapterNum, cfg, scope = 'chapter') {
    if (!manga || typeof manga !== 'object') return null;
    const normalized = normalizeAlignmentConfig(cfg);
    if (!manga.doubleAlign || typeof manga.doubleAlign !== 'object') {
      manga.doubleAlign = { default: { offset: 0, emptyBefore: [] }, chapters: {} };
    }
    if (!manga.doubleAlign.chapters || typeof manga.doubleAlign.chapters !== 'object') {
      manga.doubleAlign.chapters = {};
    }
    if (!manga.doubleAlign.default || typeof manga.doubleAlign.default !== 'object') {
      manga.doubleAlign.default = { offset: 0, emptyBefore: [] };
    }
    const chKey = `${volumeNum}:${chapterNum}`;
    if (scope === 'manga') {
      manga.doubleAlign.default = normalized;
      delete manga.doubleAlign.chapters[chKey];
    } else {
      if (normalized.offset === 0 && normalized.emptyBefore.length === 0) {
        // Store explicit reset if manga default is non-zero, otherwise delete override
        const def = normalizeAlignmentConfig(manga.doubleAlign.default);
        if (def.offset !== 0 || def.emptyBefore.length > 0) {
          manga.doubleAlign.chapters[chKey] = normalized;
        } else {
          delete manga.doubleAlign.chapters[chKey];
        }
      } else {
        manga.doubleAlign.chapters[chKey] = normalized;
      }
    }
    return normalized;
  }

  function buildLogicalSequence(totalPages, cfg) {
    const total = Math.max(0, Math.floor(Number(totalPages) || 0));
    const norm = normalizeAlignmentConfig(cfg);
    const emptySet = new Set(norm.emptyBefore.filter(p => p >= 1 && p <= total));
    const slots = [];
    for (let p = 1; p <= total; p++) {
      if (emptySet.has(p)) {
        slots.push({ type: 'blank', beforePage: p });
      }
      slots.push({ type: 'page', pageNum: p });
    }
    return slots;
  }

  function buildChapterSpreads(totalPages, cfg, isLandscapeFn) {
    const norm = normalizeAlignmentConfig(cfg);
    const slots = buildLogicalSequence(totalPages, norm);
    const isWide = typeof isLandscapeFn === 'function' ? isLandscapeFn : () => false;
    const emptySet = new Set(norm.emptyBefore);
    const spreads = [];
    let i = 0;

    if (norm.offset === 1 && !emptySet.has(1) && slots[0]?.type === 'page' && slots[0].pageNum === 1) {
      spreads.push([slots[0]]);
      i = 1;
    }

    while (i < slots.length) {
      const s0 = slots[i];
      if (s0.type === 'page' && isWide(s0.pageNum)) {
        spreads.push([s0]);
        i += 1;
        continue;
      }
      const s1 = slots[i + 1];
      if (!s1 || (s1.type === 'page' && isWide(s1.pageNum))) {
        spreads.push([s0]);
        i += 1;
        continue;
      }
      spreads.push([s0, s1]);
      i += 2;
    }

    return spreads;
  }

  function findSpreadIndexForPage(spreads, pageNum) {
    if (!Array.isArray(spreads) || !spreads.length) return -1;
    const p = Math.max(1, Math.floor(Number(pageNum) || 1));
    for (let i = 0; i < spreads.length; i++) {
      if (spreads[i].some(slot => slot.type === 'page' && slot.pageNum === p)) {
        return i;
      }
    }
    return 0;
  }

  function firstRealPageInSpread(spread) {
    if (!Array.isArray(spread)) return 1;
    const real = spread.find(slot => slot.type === 'page');
    return real ? real.pageNum : 1;
  }

  function stepSpreadPage(totalPages, currentPage, delta, cfg, isLandscapeFn) {
    const spreads = buildChapterSpreads(totalPages, cfg, isLandscapeFn);
    if (!spreads.length) return { done: delta > 0 ? 'next' : 'prev', page: 1, spreadIndex: 0 };
    const curIdx = findSpreadIndexForPage(spreads, currentPage);
    const step = delta >= 0 ? 1 : -1;
    const nextIdx = curIdx + step;
    if (nextIdx < 0) return { done: 'prev', page: 1, spreadIndex: -1 };
    if (nextIdx >= spreads.length) return { done: 'next', page: totalPages, spreadIndex: spreads.length };
    return {
      done: null,
      page: firstRealPageInSpread(spreads[nextIdx]),
      spreadIndex: nextIdx,
      spread: spreads[nextIdx]
    };
  }

  function insertEmptyPageBefore(cfg, pageNum) {
    const norm = normalizeAlignmentConfig(cfg);
    const p = Math.floor(Number(pageNum));
    if (!Number.isFinite(p) || p < 1) return norm;
    if (!norm.emptyBefore.includes(p)) {
      norm.emptyBefore.push(p);
      norm.emptyBefore.sort((a, b) => a - b);
    }
    return norm;
  }

  function removeEmptyPageBefore(cfg, pageNum) {
    const norm = normalizeAlignmentConfig(cfg);
    const p = Math.floor(Number(pageNum));
    norm.emptyBefore = norm.emptyBefore.filter(x => x !== p);
    return norm;
  }

  function shiftSpreadAlignment(cfg, direction, anchorPage = 1) {
    const norm = normalizeAlignmentConfig(cfg);
    const p = Math.max(1, Math.floor(Number(anchorPage) || 1));
    if (direction < 0) {
      // Shift backward: if an empty page exists before anchor or anchor+1, remove it; otherwise toggle parity offset
      if (norm.emptyBefore.includes(p)) {
        return removeEmptyPageBefore(norm, p);
      }
      if (norm.emptyBefore.includes(p + 1)) {
        return removeEmptyPageBefore(norm, p + 1);
      }
      return { ...norm, offset: norm.offset ? 0 : 1 };
    }
    // Shift forward: if anchor > 1 and no blank before anchor, toggle offset or insert blank before anchor
    if (p <= 1) {
      return { ...norm, offset: norm.offset ? 0 : 1 };
    }
    if (norm.emptyBefore.includes(p)) {
      return removeEmptyPageBefore(norm, p);
    }
    return insertEmptyPageBefore(norm, p);
  }

  return {
    normalizeAlignmentConfig,
    resolveChapterAlignment,
    saveChapterAlignment,
    buildLogicalSequence,
    buildChapterSpreads,
    findSpreadIndexForPage,
    firstRealPageInSpread,
    stepSpreadPage,
    insertEmptyPageBefore,
    removeEmptyPageBefore,
    shiftSpreadAlignment
  };
}));
