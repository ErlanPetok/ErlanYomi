const express = require('express');
const path = require('path');
const {
  extractDriveFolderId,
  parseEmbeddedFolderHtml,
  parseVolNum,
  parseChNum,
  parseChapterFolder,
  isImageFilename,
  buildDriveVolumes
} = require('./lib/driveParser');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const DEFAULT_DRIVE_FOLDER_ID = '1NE-6_Rg2fJ-08grrhkMQzJIT_i0rVMN7';
const DRIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const driveFolderCache = new Map();

async function fetchDriveFolderEntries(folderId) {
  const url = `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(folderId)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 ErlanYomi/1.0' }
  });
  if (!res.ok) {
    throw new Error(`Drive folder returned HTTP ${res.status}`);
  }
  const html = await res.text();
  return parseEmbeddedFolderHtml(html);
}

async function runPool(items, concurrency, workerFn) {
  let idx = 0;
  const count = Math.min(concurrency, Math.max(1, items.length));
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (idx < items.length) {
        const i = idx++;
        await workerFn(items[i], i);
      }
    })
  );
}

async function crawlSingleSeries(seriesTitle, seriesFolderId) {
  const level1 = await fetchDriveFolderEntries(seriesFolderId);
  const folders1 = level1.filter(e => e.isFolder);
  const directImages = level1.filter(e => !e.isFolder && isImageFilename(e.title));

  if (!folders1.length && directImages.length) {
    const built = buildDriveVolumes([{ volFolderName: '', chFolderName: '', files: directImages }]);
    return { title: seriesTitle, folderId: seriesFolderId, ...built };
  }

  // Inspect first-level subfolders in parallel to see if they contain chapters or direct images
  const l1Children = new Array(folders1.length);
  await runPool(folders1, 10, async (f, i) => {
    l1Children[i] = await fetchDriveFolderEntries(f.id);
  });

  const chapterTasks = [];
  const leafItems = [];

  for (let i = 0; i < folders1.length; i++) {
    const parent = folders1[i];
    const children = l1Children[i] || [];
    const childFolders = children.filter(c => c.isFolder);
    const childImages = children.filter(c => !c.isFolder && isImageFilename(c.title));

    if (childFolders.length) {
      for (const chFolder of childFolders) {
        chapterTasks.push({
          volFolderName: parent.title,
          chFolderName: chFolder.title,
          chFolderId: chFolder.id
        });
      }
    } else if (childImages.length) {
      leafItems.push({
        volFolderName: '',
        chFolderName: parent.title,
        files: childImages
      });
    }
  }

  const chapterResults = new Array(chapterTasks.length);
  await runPool(chapterTasks, 12, async (task, i) => {
    const entries = await fetchDriveFolderEntries(task.chFolderId);
    chapterResults[i] = {
      volFolderName: task.volFolderName,
      chFolderName: task.chFolderName,
      files: entries.filter(e => !e.isFolder && isImageFilename(e.title))
    };
  });

  const allItems = [...leafItems, ...chapterResults];
  if (directImages.length) {
    allItems.push({ volFolderName: '', chFolderName: '', files: directImages });
  }
  const built = buildDriveVolumes(allItems);
  return {
    title: seriesTitle,
    folderId: seriesFolderId,
    ...built
  };
}

async function crawlDriveRoot(folderId) {
  const rootEntries = await fetchDriveFolderEntries(folderId);
  const rootFolders = rootEntries.filter(e => e.isFolder);
  const rootImages = rootEntries.filter(e => !e.isFolder && isImageFilename(e.title));

  // If root directly holds images or Vol/Ch folders, treat root itself as one series
  const looksLikeSeriesRoot =
    rootImages.length > 0 ||
    (rootFolders.length > 0 &&
      rootFolders.every(f => {
        const meta = parseChapterFolder(f.title);
        return parseVolNum(f.title) !== null || parseChNum(f.title) !== null || meta.vol !== null || meta.ch !== null;
      }));

  let mangas = [];
  if (looksLikeSeriesRoot) {
    const one = await crawlSingleSeries('Google Drive Manga', folderId);
    if (one.volumes.length) mangas.push(one);
  } else {
    const crawledList = new Array(rootFolders.length);
    await runPool(rootFolders, 3, async (series, i) => {
      try {
        crawledList[i] = await crawlSingleSeries(series.title, series.id);
      } catch (err) {
        console.warn(`Skipping Drive subfolder "${series.title}":`, err.message);
      }
    });
    mangas = crawledList.filter(c => c && c.volumes && c.volumes.length);
  }
  return {
    ok: true,
    folderId,
    isDefault: folderId === DEFAULT_DRIVE_FOLDER_ID,
    fetchedAt: Date.now(),
    mangas
  };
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

app.listen(PORT, HOST, () => {
  console.log(`ErlanYomi listening on http://${HOST}:${PORT}`);
  // Pre-warm default live-service manga cache in background
  getDriveManifest(DEFAULT_DRIVE_FOLDER_ID, false).catch(err => {
    console.warn('Background Drive prewarm skipped:', err.message);
  });
});
