(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.ErlanAnalytics = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function dateKeyFromMs(ms) {
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function computeMangaProgressPct(m) {
    if (!m || !Array.isArray(m.volumes) || !m.volumes.length) return 0;
    const totalPages = m.volumes.reduce(
      (s, v) => s + (v.chapters || []).reduce((cs, c) => cs + (c.pageCount || 0), 0),
      0
    );
    if (!totalPages) return 0;
    let read = 0;
    let found = false;
    for (const v of m.volumes) {
      for (const ch of (v.chapters || [])) {
        if (found) break;
        if (Number(v.num) === Number(m.volume) && Number(ch.num) === Number(m.chapter)) {
          read += Math.min(m.page || 1, ch.pageCount || 0);
          found = true;
        } else if (Number(v.num) < Number(m.volume) || (Number(v.num) === Number(m.volume) && Number(ch.num) < Number(m.chapter))) {
          read += ch.pageCount || 0;
        }
      }
    }
    return Math.min(100, Math.round((read / totalPages) * 100));
  }

  function computeMangaReadMs(m) {
    if (!m || !m.readTime || typeof m.readTime !== 'object') return 0;
    return Object.values(m.readTime).reduce((a, b) => a + (b || 0), 0);
  }

  function filterAndSortLibrary(mangas, opts) {
    const o = opts || {};
    const query = String(o.query || '').trim().toLowerCase();
    const shelf = o.shelf || 'all';
    const tag = o.tag || 'all';
    const sortBy = o.sortBy || 'lastRead';
    const hideCompleted = !!o.hideCompleted;

    const filtered = (mangas || []).filter(m => {
      if (hideCompleted && m.volumes && m.volumes.length && computeMangaProgressPct(m) >= 100) {
        return false;
      }
      if (shelf && shelf !== 'all') {
        const mshelf = m.shelf || (computeMangaProgressPct(m) >= 100 ? 'completed' : 'reading');
        if (mshelf !== shelf) return false;
      }
      if (tag && tag !== 'all') {
        const tags = Array.isArray(m.tags) ? m.tags : [];
        if (!tags.some(t => String(t).toLowerCase() === String(tag).toLowerCase())) return false;
      }
      if (query) {
        const hay = [
          m.title || '',
          m.author || '',
          m.notes || '',
          ...(Array.isArray(m.tags) ? m.tags : [])
        ].join(' ').toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const sorted = filtered.slice();
    sorted.sort((a, b) => {
      if (sortBy === 'title') {
        return String(a.title || '').localeCompare(String(b.title || ''));
      }
      if (sortBy === 'progress') {
        return computeMangaProgressPct(b) - computeMangaProgressPct(a);
      }
      if (sortBy === 'time') {
        return computeMangaReadMs(b) - computeMangaReadMs(a);
      }
      if (sortBy === 'counts') {
        return ((b.events || []).length) - ((a.events || []).length);
      }
      if (sortBy === 'created') {
        return (b.created || 0) - (a.created || 0);
      }
      // default: lastRead (fallback to created)
      const la = a.lastReadAt || 0;
      const lb = b.lastReadAt || 0;
      if (la !== lb) return lb - la;
      return (b.created || 0) - (a.created || 0);
    });
    return sorted;
  }

  function computeChapterSeries(manga, counterId) {
    if (!manga) return [];
    const cid = counterId || 'all';
    const map = new Map();
    const order = [];

    for (const v of (manga.volumes || [])) {
      for (const ch of (v.chapters || [])) {
        const key = `${v.num}:${ch.num}`;
        const timeMs = (manga.readTime && manga.readTime[key]) || 0;
        const row = {
          key,
          label: `V${v.num} C${ch.num}`,
          vol: v.num,
          ch: ch.num,
          story: 0,
          cover: 0,
          total: 0,
          timeMs,
          pages: ch.pageCount || 0
        };
        map.set(key, row);
        order.push(row);
      }
    }

    for (const ev of (manga.events || [])) {
      if (cid !== 'all' && ev.cid !== cid) continue;
      const v = ev.v || 1;
      const ch = ev.ch ?? 1;
      const key = `${v}:${ch}`;
      let row = map.get(key);
      if (!row) {
        row = {
          key,
          label: `V${v} C${ch}`,
          vol: v,
          ch,
          story: 0,
          cover: 0,
          total: 0,
          timeMs: (manga.readTime && manga.readTime[key]) || 0,
          pages: 0
        };
        map.set(key, row);
        order.push(row);
      }
      if (ev.c) row.cover++;
      else row.story++;
      row.total++;
    }

    order.sort((a, b) => (a.vol - b.vol) || (a.ch - b.ch));
    return order;
  }

  function computeDailyStats(mangas, dailyActivity, goals, nowMs) {
    const now = nowMs || Date.now();
    const g = {
      pagesPerDay: Math.max(1, Number(goals?.pagesPerDay) || 20),
      minsPerDay: Math.max(1, Number(goals?.minsPerDay) || 15)
    };
    const merged = {};
    if (dailyActivity && typeof dailyActivity === 'object') {
      for (const [k, v] of Object.entries(dailyActivity)) {
        if (!v) continue;
        merged[k] = {
          pages: Number(v.pages) || 0,
          timeMs: Number(v.timeMs) || 0,
          counts: Number(v.counts) || 0
        };
      }
    }
    // Backfill from readingSessions if day isn't tracked yet
    for (const m of (mangas || [])) {
      for (const sess of (m.readingSessions || [])) {
        if (!sess || !sess.startedAt) continue;
        const k = dateKeyFromMs(sess.startedAt);
        if (!merged[k]) {
          merged[k] = {
            pages: sess.uniquePages || 0,
            timeMs: sess.durationMs || 0,
            counts: 0
          };
        }
      }
    }

    const todayKey = dateKeyFromMs(now);
    const today = merged[todayKey] || { pages: 0, timeMs: 0, counts: 0 };

    const isActiveDay = (entry) => !!(entry && (entry.pages > 0 || entry.timeMs >= 30000 || entry.counts > 0));
    const dayMs = 86400000;
    let streakDays = 0;
    let cursor = new Date(now);
    cursor.setHours(12, 0, 0, 0);

    // If today has no activity yet, check starting from yesterday so streak isn't prematurely broken mid-day
    if (!isActiveDay(merged[dateKeyFromMs(cursor.getTime())])) {
      cursor = new Date(cursor.getTime() - dayMs);
    }
    for (let i = 0; i < 3650; i++) {
      const k = dateKeyFromMs(cursor.getTime());
      if (isActiveDay(merged[k])) {
        streakDays++;
        cursor = new Date(cursor.getTime() - dayMs);
      } else {
        break;
      }
    }

    const last14Days = [];
    const base = new Date(now);
    base.setHours(12, 0, 0, 0);
    for (let i = 13; i >= 0; i--) {
      const t = base.getTime() - i * dayMs;
      const k = dateKeyFromMs(t);
      const entry = merged[k] || { pages: 0, timeMs: 0, counts: 0 };
      const mins = Math.round((entry.timeMs || 0) / 60000);
      const metGoal = entry.pages >= g.pagesPerDay || mins >= g.minsPerDay;
      last14Days.push({
        dateKey: k,
        label: k.slice(5),
        pages: entry.pages,
        timeMs: entry.timeMs,
        mins,
        counts: entry.counts,
        metGoal
      });
    }

    return {
      todayKey,
      todayPages: today.pages,
      todayTimeMs: today.timeMs,
      todayCounts: today.counts,
      streakDays,
      goals: g,
      last14Days
    };
  }

  function detectWhiteMargins(rgba, width, height, options) {
    const opts = {
      whiteThreshold: 242,
      maxDarkRatio: 0.012,
      minRemainingRatio: 0.45,
      padding: 2,
      ...(options || {})
    };
    if (!rgba || width < 20 || height < 20) {
      return { x: 0, y: 0, w: width, h: height, trimmed: false };
    }
    const thr = opts.whiteThreshold;
    const isRowBlank = (y) => {
      let dark = 0;
      const maxDark = Math.floor(width * opts.maxDarkRatio);
      const rowOff = y * width * 4;
      for (let x = 0; x < width; x++) {
        const i = rowOff + x * 4;
        const a = rgba[i + 3];
        if (a > 10 && (rgba[i] < thr || rgba[i + 1] < thr || rgba[i + 2] < thr)) {
          dark++;
          if (dark > maxDark) return false;
        }
      }
      return true;
    };
    const isColBlank = (x, topY, bottomY) => {
      let dark = 0;
      const span = bottomY - topY + 1;
      const maxDark = Math.floor(span * opts.maxDarkRatio);
      for (let y = topY; y <= bottomY; y++) {
        const i = (y * width + x) * 4;
        const a = rgba[i + 3];
        if (a > 10 && (rgba[i] < thr || rgba[i + 1] < thr || rgba[i + 2] < thr)) {
          dark++;
          if (dark > maxDark) return false;
        }
      }
      return true;
    };

    let top = 0;
    while (top < height - 1 && isRowBlank(top)) top++;
    let bottom = height - 1;
    while (bottom > top && isRowBlank(bottom)) bottom--;
    let left = 0;
    while (left < width - 1 && isColBlank(left, top, bottom)) left++;
    let right = width - 1;
    while (right > left && isColBlank(right, top, bottom)) right--;

    top = Math.max(0, top - opts.padding);
    bottom = Math.min(height - 1, bottom + opts.padding);
    left = Math.max(0, left - opts.padding);
    right = Math.min(width - 1, right + opts.padding);

    const w = right - left + 1;
    const h = bottom - top + 1;
    if (w < width * opts.minRemainingRatio || h < height * opts.minRemainingRatio) {
      return { x: 0, y: 0, w: width, h: height, trimmed: false };
    }
    const trimmed = left > 2 || top > 2 || right < width - 3 || bottom < height - 3;
    return trimmed
      ? { x: left, y: top, w, h, trimmed: true }
      : { x: 0, y: 0, w: width, h: height, trimmed: false };
  }

  return {
    dateKeyFromMs,
    computeMangaProgressPct,
    computeMangaReadMs,
    filterAndSortLibrary,
    computeChapterSeries,
    computeDailyStats,
    detectWhiteMargins
  };
}));
