const {
  parseEmbeddedFolderHtml,
  parseVolNum,
  parseChNum,
  parseChapterFolder,
  isImageFilename,
  buildDriveVolumes
} = require('./driveParser');

const DEFAULT_DRIVE_FOLDER_ID = '1NE-6_Rg2fJ-08grrhkMQzJIT_i0rVMN7';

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

module.exports = {
  DEFAULT_DRIVE_FOLDER_ID,
  crawlDriveRoot
};
