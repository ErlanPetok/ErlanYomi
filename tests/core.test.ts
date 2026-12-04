import test from 'node:test';
import assert from 'node:assert/strict';
import driveParser from '../lib/driveParser.js';
import analytics from '../lib/analytics.js';
import mangadexParser from '../lib/mangadexParser.js';

test('extractDriveFolderId handles full URLs and bare IDs', () => {
  assert.equal(
    driveParser.extractDriveFolderId('https://drive.google.com/drive/folders/1NE-6_Rg2fJ-08grrhkMQzJIT_i0rVMN7?usp=sharing'),
    '1NE-6_Rg2fJ-08grrhkMQzJIT_i0rVMN7'
  );
  assert.equal(
    driveParser.extractDriveFolderId('1NE-6_Rg2fJ-08grrhkMQzJIT_i0rVMN7'),
    '1NE-6_Rg2fJ-08grrhkMQzJIT_i0rVMN7'
  );
  assert.equal(driveParser.extractDriveFolderId('not a drive link'), null);
});

test('parseEmbeddedFolderHtml extracts folders and files cleanly', () => {
  const sample = `
    <div id="entry-abc123">
      <a href="https://drive.google.com/drive/folders/17jvTRi86EcGyhdM0fD6wu5SUBoZoQBOJ">
        <div class="flip-entry-title">Kimi ga shinu made koi wo shitai</div>
      </a>
    </div>
    <div id="entry-img999">
      <a href="https://drive.google.com/file/d/img999/view">
        <div class="flip-entry-title">Ch 001 page 02 &amp; extra.jpg</div>
      </a>
    </div>
  `;
  const entries = driveParser.parseEmbeddedFolderHtml(sample);
  assert.equal(entries.length, 2);
  assert.deepEqual(entries[0], {
    id: '17jvTRi86EcGyhdM0fD6wu5SUBoZoQBOJ',
    title: 'Kimi ga shinu made koi wo shitai',
    isFolder: true,
    href: 'https://drive.google.com/drive/folders/17jvTRi86EcGyhdM0fD6wu5SUBoZoQBOJ'
  });
  assert.equal(entries[1].id, 'img999');
  assert.equal(entries[1].title, 'Ch 001 page 02 & extra.jpg');
  assert.equal(entries[1].isFolder, false);
});

test('buildDriveVolumes groups volumes, decimal chapters, and sorts pages', () => {
  const { volumes, totalPages, coverKey } = driveParser.buildDriveVolumes([
    {
      volFolderName: 'Vol 4',
      chFolderName: 'Ch 17.5 Dream',
      files: [
        { id: 'f2', title: 'page 02.jpg' },
        { id: 'f1', title: 'page 01.jpg' }
      ]
    },
    {
      volFolderName: 'Vol 1',
      chFolderName: 'Ch 001 pleased to meet you',
      files: [
        { id: 'p1', title: '001 page 00.jpg' }
      ]
    }
  ]);
  assert.equal(volumes.length, 2);
  assert.equal(volumes[0].num, 1);
  assert.equal(volumes[1].num, 4);
  assert.equal(volumes[1].chapters[0].num, 17.5);
  assert.equal(volumes[1].chapters[0].name, 'Dream');
  assert.deepEqual(volumes[1].chapters[0].keys, ['gdrive:f1', 'gdrive:f2']);
  assert.equal(totalPages, 3);
  assert.equal(coverKey, 'gdrive:p1');
});

test('filterAndSortLibrary filters by query, shelf, tag, and sorts properly', () => {
  const mangas = [
    { id: '1', title: 'Alpha', author: 'Aoi', shelf: 'reading', tags: ['yuri', 'fantasy'], lastReadAt: 100, events: [{}, {}], volumes: [{ num: 1, chapters: [{ num: 1, pageCount: 10 }] }], volume: 1, chapter: 1, page: 5 },
    { id: '2', title: 'Beta', author: 'Ren', shelf: 'completed', tags: ['action'], lastReadAt: 300, events: [{}], volumes: [{ num: 1, chapters: [{ num: 1, pageCount: 10 }] }], volume: 1, chapter: 1, page: 10 }
  ];
  assert.equal(analytics.filterAndSortLibrary(mangas, { hideCompleted: true }).length, 1);
  assert.equal(analytics.filterAndSortLibrary(mangas, { query: 'aoi' })[0].id, '1');
  assert.equal(analytics.filterAndSortLibrary(mangas, { tag: 'action' })[0].id, '2');
  assert.equal(analytics.filterAndSortLibrary(mangas, { sortBy: 'counts' })[0].id, '1');
  assert.equal(analytics.filterAndSortLibrary(mangas, { sortBy: 'lastRead' })[0].id, '2');
});

test('computeDailyStats calculates streak and daily goal progress', () => {
  const now = new Date('2026-12-02T14:00:00').getTime();
  const day = 86400000;
  const k0 = analytics.dateKeyFromMs(now);
  const k1 = analytics.dateKeyFromMs(now - day);
  const k2 = analytics.dateKeyFromMs(now - 2 * day);
  const daily = {
    [k0]: { pages: 25, timeMs: 600000, counts: 3 },
    [k1]: { pages: 12, timeMs: 300000, counts: 0 },
    [k2]: { pages: 5, timeMs: 120000, counts: 0 }
  };
  const res = analytics.computeDailyStats([], daily, { pagesPerDay: 20, minsPerDay: 15 }, now);
  assert.equal(res.streakDays, 3);
  assert.equal(res.todayPages, 25);
  assert.equal(res.last14Days.length, 14);
  assert.equal(res.last14Days[13].metGoal, true);
});

test('detectWhiteMargins trims pure white border while preserving content', () => {
  const w = 100, h = 100;
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = 255; rgba[i + 1] = 255; rgba[i + 2] = 255; rgba[i + 3] = 255;
  }
  // Draw dark content box from (20, 15) to (79, 84) -> 60x70
  for (let y = 15; y < 85; y++) {
    for (let x = 20; x < 80; x++) {
      const idx = (y * w + x) * 4;
      rgba[idx] = 20; rgba[idx + 1] = 20; rgba[idx + 2] = 20; rgba[idx + 3] = 255;
    }
  }
  const box = analytics.detectWhiteMargins(rgba, w, h, { padding: 0 });
  assert.equal(box.trimmed, true);
  assert.equal(box.x, 20);
  assert.equal(box.y, 15);
  assert.equal(box.w, 60);
  assert.equal(box.h, 70);
});

test('mangadexParser picks titles, covers, builds volumes, and resolves at-home URLs', () => {
  assert.equal(mangadexParser.pickBestTitle({ 'ja-ro': 'Sousou no Frieren' }, [{ en: 'Frieren' }]), 'Sousou no Frieren');
  assert.equal(mangadexParser.pickBestTitle({ en: 'Frieren' }, []), 'Frieren');
  const cov = mangadexParser.pickCoverUrl({
    id: 'm123',
    relationships: [{ type: 'cover_art', attributes: { fileName: 'abc.jpg' } }]
  }, '256');
  assert.equal(cov, 'https://uploads.mangadex.org/covers/m123/abc.jpg.256.jpg');

  const built = mangadexParser.buildMangaDexVolumes([
    { id: 'c-ext', attributes: { volume: '1', chapter: '2', pages: 0, externalUrl: 'https://example.com' } },
    { id: 'c1', attributes: { volume: '1', chapter: '1', title: 'Start', pages: 24 } },
    { id: 'c1-better', attributes: { volume: '1', chapter: '1', title: 'Start HQ', pages: 26 } },
    { id: 'c2', attributes: { volume: null, chapter: '1.5', title: 'Extra', pages: 12 } }
  ]);
  assert.equal(built.volumes.length, 1);
  assert.equal(built.totalChapters, 2);
  assert.equal(built.totalPages, 38);
  assert.equal(built.volumes[0].chapters[0].mdChapterId, 'c1-better');
  assert.equal(built.volumes[0].chapters[1].num, 1.5);

  const urls = mangadexParser.buildAtHomePageUrls({
    baseUrl: 'https://cdn.example.org/',
    chapter: { hash: 'h1', dataSaver: ['p1.jpg', 'p2.jpg'], data: ['f1.png'] }
  }, true);
  assert.deepEqual(urls, [
    'https://cdn.example.org/data-saver/h1/p1.jpg',
    'https://cdn.example.org/data-saver/h1/p2.jpg'
  ]);
});

import apiHandler from '../api/index.js';

test('restoreVercelApiUrl reconstructs rewritten /api/:path* paths and query params', () => {
  assert.equal(
    apiHandler.restoreVercelApiUrl('/api/index?__vpath=mangadex%2Flist&q=frieren&lang=en'),
    '/api/mangadex/list?q=frieren&lang=en'
  );
  assert.equal(
    apiHandler.restoreVercelApiUrl('/api/index?__vpath=mangadex&__vpath=cover&__vpath=id1&__vpath=pic.jpg'),
    '/api/mangadex/cover/id1/pic.jpg'
  );
  assert.equal(
    apiHandler.restoreVercelApiUrl('/api/drive-manga?folderId=abc'),
    '/api/drive-manga?folderId=abc'
  );
});

test('mangadexParser expands Spanish, summarizes feed languages, and validates at-home URLs', () => {
  assert.deepEqual(mangadexParser.expandMangaDexLangFilter('es'), ['es', 'es-la']);
  assert.deepEqual(mangadexParser.expandMangaDexLangFilter('id'), ['id']);

  const summary = mangadexParser.summarizeFeedLanguages([
    { attributes: { translatedLanguage: 'en', chapter: '100', pages: 20, externalUrl: null } },
    { attributes: { translatedLanguage: 'en', chapter: '99', pages: 18, externalUrl: null } },
    { attributes: { translatedLanguage: 'id', chapter: '67', pages: 22, externalUrl: null } },
    { attributes: { translatedLanguage: 'es-la', chapter: '77', pages: 19, externalUrl: null } },
    { attributes: { translatedLanguage: 'ja', chapter: '101', pages: 0, externalUrl: 'https://example.com' } }
  ]);
  assert.equal(summary.latestOverall, '101');
  assert.equal(summary.langs.length, 3);
  assert.deepEqual(summary.langs.map(l => [l.lang, l.chapters, l.latestLabel]), [
    ['en', 2, '100'],
    ['es-la', 1, '77'],
    ['id', 1, '67']
  ]);

  assert.equal(mangadexParser.isAllowedAtHomeUrl('https://cmdxd98sb0x3yprd.mangadex.network/data-saver/abc/1.jpg'), true);
  assert.equal(mangadexParser.isAllowedAtHomeUrl('https://uploads.mangadex.org/data/abc/1.png'), true);
  assert.equal(mangadexParser.isAllowedAtHomeUrl('http://127.0.0.1/data/abc/1.jpg'), false);
  assert.equal(mangadexParser.isAllowedAtHomeUrl('https://evil.example.com/data-saver/abc/1.jpg'), false);
});

test('mangadexParser picks clean descriptions and sorts genre/theme tags', () => {
  const desc = mangadexParser.pickDescription({
    en: '**bold** story with [a link](https://example.com)\r\nand line 2',
    ja: '日本語'
  });
  assert.equal(desc, 'bold story with a link\nand line 2');
  assert.equal(mangadexParser.pickDescription({ ja: 'Only JP' }), 'Only JP');
  assert.equal(mangadexParser.pickDescription(null), '');

  const tags = mangadexParser.extractTags({
    attributes: {
      tags: [
        { id: 't-fmt', attributes: { name: { en: 'Long Strip' }, group: 'format' } },
        { id: 't-cnt', attributes: { name: { en: 'Gore' }, group: 'content' } },
        { id: 't-gen', attributes: { name: { en: 'Yuri' }, group: 'genre' } },
        { id: 't-thm', attributes: { name: { en: 'School Life' }, group: 'theme' } },
        { id: 't-empty', attributes: { name: {}, group: 'genre' } }
      ]
    }
  });
  assert.deepEqual(tags, [
    { id: 't-gen', name: 'Yuri', group: 'genre' },
    { id: 't-thm', name: 'School Life', group: 'theme' },
    { id: 't-fmt', name: 'Long Strip', group: 'format' },
    { id: 't-cnt', name: 'Gore', group: 'content' }
  ]);
});



