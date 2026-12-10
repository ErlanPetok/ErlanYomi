import test from 'node:test';
import assert from 'node:assert/strict';
import driveParser from '../lib/driveParser.js';
import analytics from '../lib/analytics.js';
import mangadexParser from '../lib/mangadexParser.js';
import altSourcesParser from '../lib/altSourcesParser.js';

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

test('altSourcesParser parses WeebCentral search, series, chapters, and page images', () => {
  const searchHtml = `
    <article class="bg-base-300 flex gap-4 p-4">
      <a href="https://weebcentral.com/series/01J76XYFZR64N2THB4A10B44FY/Kimi-ga-Shinu-Made-Koi-wo-Shitai">
        <source srcset="https://temp.compsci88.com/cover/small/01J76XYFZR64N2THB4A10B44FY.webp">
      </a>
      <a href="https://weebcentral.com/series/01J76XYFZR64N2THB4A10B44FY/Kimi-ga-Shinu-Made-Koi-wo-Shitai" class="line-clamp-1 link link-hover">Kimi ga Shinu Made Koi wo Shitai</a>
      <div><strong>Year:</strong> <span>2018</span></div>
      <div><strong>Status:</strong> <span>Ongoing</span></div>
      <div><strong>Author(s): </strong> <span><a href="https://weebcentral.com/search?author=AONO+Nachi">AONO Nachi</a></span></div>
      <div><strong>Tag(s): </strong> <span>Drama,</span> <span>Yuri</span></div>
    </article>
  `;
  const searchItems = altSourcesParser.parseWeebCentralSearchHtml(searchHtml);
  assert.equal(searchItems.length, 1);
  assert.equal(searchItems[0].id, '01J76XYFZR64N2THB4A10B44FY/Kimi-ga-Shinu-Made-Koi-wo-Shitai');
  assert.equal(searchItems[0].title, 'Kimi ga Shinu Made Koi wo Shitai');
  assert.equal(searchItems[0].author, 'AONO Nachi');
  assert.deepEqual(searchItems[0].genres, ['Drama', 'Yuri']);

  const chaptersHtml = `
    <a href="/chapters/CH3"><span>Chapter 5.5</span></a>
    <a href="/chapters/CH2"><span>Chapter 2</span></a>
    <a href="/chapters/CH1"><span>Chapter 1</span></a>
  `;
  const built = altSourcesParser.parseWeebCentralChaptersHtml(chaptersHtml);
  assert.equal(built.totalChapters, 3);
  assert.deepEqual(built.volumes[0].chapters.map(c => [c.num, c.mdChapterId]), [
    [1, 'CH1'],
    [2, 'CH2'],
    [5.5, 'CH3']
  ]);

  const pagesHtml = `
    <img src="/static/images/loading.svg">
    <img src="https://official.lowee.us/manga/Test/0001-001.png">
    <img src="https://official.lowee.us/manga/Test/0001-002.png">
  `;
  assert.deepEqual(altSourcesParser.parseWeebCentralPageUrls(pagesHtml), [
    'https://official.lowee.us/manga/Test/0001-001.png',
    'https://official.lowee.us/manga/Test/0001-002.png'
  ]);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://official.lowee.us/manga/Test/0001-001.png', 'weebcentral'), true);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('http://127.0.0.1/bad.png', 'weebcentral'), false);
});

test('altSourcesParser parses Dynasty Scans search, series JSON, and chapter pages', () => {
  const dsSearch = `
    <dl><dd>
      <a href="/series/gal_and_gal_yuri" class="name">#Gal and Gal Yuri</a>
      by <a href="/authors/author_a">Author A</a>
      <span class='tags'><a href="/tags/comedy" class="label">Comedy</a> <a href="/tags/yuri" class="label">Yuri</a></span>
    </dd></dl>
  `;
  const list = altSourcesParser.parseDynastySearchHtml(dsSearch);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'gal_and_gal_yuri');
  assert.equal(list[0].author, 'Author A');
  assert.deepEqual(list[0].genres, ['Comedy', 'Yuri']);

  const parsedSeries = altSourcesParser.parseDynastySeriesJson({
    name: '#Gal and Gal Yuri',
    cover: '/system/covers/1.jpg',
    description: '<p>Two gals fall in love.</p>',
    tags: [{ type: 'Author', name: 'Author A' }, { type: 'General', name: 'Yuri' }, { type: 'Status', name: 'Completed' }],
    taggings: [
      { header: 'Volume 1' },
      { title: 'Chapter 1: Hello', permalink: 'gal_ch01' },
      { header: 'Volume 2' },
      { title: 'Chapter 10.5: Extra', permalink: 'gal_ch10_5' }
    ]
  }, 'gal_and_gal_yuri');
  assert.equal(parsedSeries.manga.coverUrl, 'https://dynasty-scans.com/system/covers/1.jpg');
  assert.equal(parsedSeries.manga.description, 'Two gals fall in love.');
  assert.equal(parsedSeries.totalChapters, 2);
  assert.equal(parsedSeries.volumes.length, 2);
  assert.equal(parsedSeries.volumes[1].num, 2);
  assert.equal(parsedSeries.volumes[1].chapters[0].num, 10.5);

  const pgUrls = altSourcesParser.parseDynastyChapterPages({
    pages: [{ url: '/system/releases/01.webp' }, { url: '/system/releases/02.webp' }]
  });
  assert.deepEqual(pgUrls, [
    'https://dynasty-scans.com/system/releases/01.webp',
    'https://dynasty-scans.com/system/releases/02.webp'
  ]);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://dynasty-scans.com/system/releases/01.webp', 'dynasty'), true);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://evil.example.com/1.webp', 'dynasty'), false);
});

test('altSourcesParser parses MangaKatana list, series chapters, and page arrays', () => {
  const mkList = `
    <div id="book_list">
      <div class="item" data-id="24970">
        <div class="media"><img src="https://mangakatana.com/imgs/cover/09c/19/3ae6e.jpg"></div>
        <div class="status ongoing"><i></i> Ongoing</div>
        <h3 class="title"><a href="https://mangakatana.com/manga/i-favor-the-villainess.24970">I Favor the Villainess</a><span> - Update chapter 66</span></h3>
        <div class="genres"><a href="https://mangakatana.com/genre/yuri">Yuri</a><a href="https://mangakatana.com/genre/isekai">Isekai</a></div>
        <div class="summary">Rei wakes up as the protagonist.</div>
      </div>
    </div>
  `;
  const list = altSourcesParser.parseMangaKatanaListHtml(mkList);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'i-favor-the-villainess.24970');
  assert.equal(list[0].latestChapter, '66');
  assert.deepEqual(list[0].genres, ['Yuri', 'Isekai']);

  const mkSeries = `
    <div class="cover"><img src="https://mangakatana.com/imgs/cover/09c/19/3ae6e.jpg"></div>
    <h1 class="heading">I Favor the Villainess</h1>
    <div class="d-cell-small value authors"><a href="#">Inori</a></div>
    <div class="genres"><a href="https://mangakatana.com/genre/yuri">Yuri</a></div>
    <div class="d-cell-small value status ongoing">Ongoing</div>
    <div class="summary"><p>Summary text here.<br>Links: twitter</p></div>
    <div class="chapters"><table><tbody>
      <tr><td><div class="chapter"><a href="https://mangakatana.com/manga/i-favor-the-villainess.24970/c45">Chapter 45: Stalemate</a></div></td></tr>
      <tr><td><div class="chapter"><a href="https://mangakatana.com/manga/i-favor-the-villainess.24970/c44">Chapter 44: Sweet Candy</a></div></td></tr>
    </tbody></table></div>
  `;
  const parsed = altSourcesParser.parseMangaKatanaSeriesHtml(mkSeries, 'i-favor-the-villainess.24970');
  assert.equal(parsed.totalChapters, 2);
  assert.deepEqual(parsed.volumes[0].chapters.map(c => [c.num, c.mdChapterId]), [
    [44, 'i-favor-the-villainess.24970/c44'],
    [45, 'i-favor-the-villainess.24970/c45']
  ]);

  const pages = altSourcesParser.parseMangaKatanaPageUrls(`var thzq=['https://i1.mangakatana.com/token/abc/0.jpg','https://i1.mangakatana.com/token/abc/1.jpg'];`);
  assert.deepEqual(pages, [
    'https://i1.mangakatana.com/token/abc/0.jpg',
    'https://i1.mangakatana.com/token/abc/1.jpg'
  ]);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://i1.mangakatana.com/token/abc/0.jpg', 'mangakatana'), true);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://evil.example.com/0.jpg', 'mangakatana'), false);
});

test('altSourcesParser parses LilyManga and Comix feeds and validates image hosts', () => {
  const lilyList = `
    <div class="page-item-detail manga">
      <div class="item-thumb"><a href="https://lilymanga.net/comic/i-favor-the-villainess/chapter-65/"><img src="https://lilymanga.net/wp-content/uploads/cov.jpg"><span class="quick-chapter-link">85 chapters</span></a></div>
      <div class="post-title"><h3><a href="https://lilymanga.net/comic/i-favor-the-villainess/">I Favor the Villainess</a></h3></div>
      <div class="author meta"><a href="https://lilymanga.net/comic-author/inori/">Inori</a></div>
    </div>
  `;
  const lilyItems = altSourcesParser.parseLilyMangaListHtml(lilyList);
  assert.equal(lilyItems.length, 1);
  assert.equal(lilyItems[0].id, 'i-favor-the-villainess');
  assert.equal(lilyItems[0].hostedChapters, 85);

  const lilyChHtml = `
    <div class="reading-content">
      <img id="image-0" src=" https://glcomic.lilymanga.net/WP-manga/data/abc/001.webp" class="wp-manga-chapter-img">
      <img id="image-1" src="https://glcomic.lilymanga.net/WP-manga/data/abc/002.webp" class="wp-manga-chapter-img">
    </div>
  `;
  assert.deepEqual(altSourcesParser.parseLilyMangaPageUrls(lilyChHtml), [
    'https://glcomic.lilymanga.net/WP-manga/data/abc/001.webp',
    'https://glcomic.lilymanga.net/WP-manga/data/abc/002.webp'
  ]);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://glcomic.lilymanga.net/WP-manga/data/abc/001.webp', 'lilymanga'), true);

  const cmxList = altSourcesParser.parseComixListItems({
    items: [{
      hid: '2vzj2',
      title: "I'm in Love with the Villainess",
      synopsis: '**Claire** and Rei story.',
      status: 'releasing',
      year: 2020,
      latestChapter: 66,
      authors: [{ title: 'Inori' }],
      artists: [{ title: 'Aonoshimo' }],
      genres: [{ id: 13, title: 'Girls Love' }, { id: 23, title: 'Romance' }],
      poster: { medium: '/images/covers/2vzj2-m.jpg', large: '/images/covers/2vzj2-l.jpg' }
    }]
  });
  assert.equal(cmxList.length, 1);
  assert.equal(cmxList[0].id, '2vzj2');
  assert.equal(cmxList[0].author, 'Inori, Aonoshimo');
  assert.equal(cmxList[0].latestChapter, '66');
  assert.deepEqual(cmxList[0].genres, ['Girls Love', 'Romance']);
  assert.equal(cmxList[0].coverUrl, 'https://comix.li/images/covers/2vzj2-m.jpg');

  const cmxSeries = altSourcesParser.parseComixSeriesData(
    {
      hid: '2vzj2',
      title: "I'm in Love with the Villainess",
      synopsisHtml: '<p>Story text here.</p>',
      status: 'releasing',
      authors: [{ title: 'Inori' }],
      genres: [{ id: 13, title: 'Girls Love' }],
      poster: { medium: '/images/covers/2vzj2-m.jpg' }
    },
    [
      { id: 1001, number: 45, volume: 9, name: '(1r0n)', language: 'en', isOfficial: true, votes: 20 },
      { id: 1002, number: 45, volume: 9, name: 'Stalemate', language: 'en', isOfficial: false, votes: 5 },
      { id: 1003, number: 45.1, volume: 9, name: '(1r0n)', language: 'en', isOfficial: true, votes: 1 },
      { id: 1004, number: 46, volume: 0, name: 'Aftermath', language: 'en', isOfficial: true, votes: 15 },
      { id: 1005, number: 46, volume: 10, name: 'JP Only', language: 'ja', isOfficial: false, votes: 0 }
    ],
    '2vzj2'
  );
  assert.equal(cmxSeries.totalChapters, 2);
  assert.equal(cmxSeries.volumes.length, 1);
  assert.equal(cmxSeries.volumes[0].num, 9);
  assert.deepEqual(cmxSeries.volumes[0].chapters.map(c => [c.num, c.name, c.mdChapterId]), [
    [45, 'Stalemate', '1001'],
    [46, 'Aftermath', '1004']
  ]);

  const cmxPages = altSourcesParser.parseComixPageUrls({
    pages: {
      items: [
        { width: 1000, height: 1400, url: 'https://pq4.lifebetweenlines.site/hi/abc/01.webp' },
        { width: 1000, height: 1400, url: 'https://wyr.handmadewithlove.site/hi/abc/02.webp' }
      ]
    }
  });
  assert.deepEqual(cmxPages, [
    'https://pq4.lifebetweenlines.site/hi/abc/01.webp',
    'https://wyr.handmadewithlove.site/hi/abc/02.webp'
  ]);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://pq4.lifebetweenlines.site/hi/abc/01.webp', 'comix'), true);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://comix.li/images/covers/2vzj2-m.jpg', 'comix'), true);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://127.0.0.1/hi/abc/01.webp', 'comix'), false);
  assert.equal(altSourcesParser.isAllowedAltImageUrl('https://evil.example.com/malicious.png', 'comix'), false);
});

test('altSourcesParser detects cross-volume gaps, fills missing chapters, and ranks multi-source hits', () => {
  assert.equal(
    altSourcesParser.normalizeTitleForMatch("I'm in Love with the Villainess!"),
    'im in love with the villainess'
  );
  assert.equal(
    altSourcesParser.scoreTitleSimilarity('I Favor the Villainess', 'I Favor the Villainess'),
    100
  );
  assert.ok(
    altSourcesParser.scoreTitleSimilarity('I Favor the Villainess', 'I Favor the Villainess - She\'s so Cheeky') >= 50
  );
  assert.ok(
    altSourcesParser.scoreTitleSimilarity('I Favor the Villainess', 'One Piece') < 30
  );

  // Simulate Dynasty Scans gap: Vol 9 ends at Ch 44, Vol 11 resumes at Ch 51
  const gappedVols = [
    {
      num: 9,
      chapters: [
        { num: 43, name: 'Test 43', mdChapterId: 'dyn-43', pageCount: 10, keys: [] },
        { num: 44, name: 'Test 44', mdChapterId: 'dyn-44', pageCount: 12, keys: [] }
      ]
    },
    {
      num: 11,
      chapters: [
        { num: 51, name: 'Test 51', mdChapterId: 'dyn-51', pageCount: 15, keys: [] }
      ]
    }
  ];
  const detected = altSourcesParser.detectChapterGaps(gappedVols);
  assert.equal(detected.length, 1);
  assert.equal(detected[0].fromCh, 44);
  assert.equal(detected[0].toCh, 51);
  assert.match(detected[0].label, /Vol 9 Ch 44 → Vol 11 Ch 51/);

  const filled = altSourcesParser.fillMangaChapterGaps(gappedVols, [
    {
      source: 'mangakatana',
      sourceLabel: 'MangaKatana',
      volumes: [
        {
          num: 1,
          chapters: [
            { num: 44, name: 'Dup Existing', mdChapterId: 'mk-44' },
            { num: 45, name: 'Missing 45', mdChapterId: 'mk-45' },
            { num: 46, name: 'Missing 46', mdChapterId: 'mk-46' },
            { num: 47, name: 'Missing 47', mdChapterId: 'mk-47' },
            { num: 48, name: 'Missing 48', mdChapterId: 'mk-48' },
            { num: 49, name: 'Missing 49', mdChapterId: 'mk-49' },
            { num: 50, name: 'Missing 50', mdChapterId: 'mk-50' },
            { num: 51, name: 'Dup Existing 51', mdChapterId: 'mk-51' },
            { num: 52, name: 'Outside Gap', mdChapterId: 'mk-52' }
          ]
        }
      ]
    }
  ]);

  assert.equal(filled.addedCount, 6);
  assert.equal(filled.gapsRemaining, 0);
  assert.deepEqual(filled.filledFromSources, ['MangaKatana']);

  const allInserted = filled.volumes.flatMap(v => v.chapters).filter(c => c.chSourceType === 'mangakatana');
  assert.deepEqual(allInserted.map(c => c.num), [45, 46, 47, 48, 49, 50]);
  // Ensure existing owned chapters were NOT overwritten
  const ch44 = filled.volumes.flatMap(v => v.chapters).find(c => c.num === 44);
  assert.equal(ch44.mdChapterId, 'dyn-44');

  const ranked = altSourcesParser.rankMultiSourceResults([
    { id: '1', source: 'mangadex', title: 'Villainess Anthology', hostedChapters: 5 },
    { id: '2', source: 'mangakatana', title: 'I Favor the Villainess', hostedChapters: 66, coverUrl: 'https://x.com/a.jpg' },
    { id: '3', source: 'dynasty', title: 'I Favor the Villainess', hostedChapters: 40 }
  ], 'I Favor the Villainess');
  assert.equal(ranked[0].id, '2');
  assert.equal(ranked[1].id, '3');
});

import spreadAlignment from '../lib/spreadAlignment.js';
import comixClient from '../lib/comixClient.js';

test('spreadAlignment pairs, shifts, inserts/removes empty spacers, handles wide spreads, and preserves all pages', () => {
  // Default 6-page pairing: [1,2], [3,4], [5,6]
  const defSpreads = spreadAlignment.buildChapterSpreads(6, { offset: 0, emptyBefore: [] });
  assert.deepEqual(
    defSpreads.map(sp => sp.map(s => s.type === 'blank' ? 'B' : s.pageNum)),
    [[1, 2], [3, 4], [5, 6]]
  );

  // Offset=1: [1], [2,3], [4,5], [6]
  const offSpreads = spreadAlignment.buildChapterSpreads(6, { offset: 1, emptyBefore: [] });
  assert.deepEqual(
    offSpreads.map(sp => sp.map(s => s.type === 'blank' ? 'B' : s.pageNum)),
    [[1], [2, 3], [4, 5], [6]]
  );

  // Insert empty page before page 1: [B, 1], [2, 3], [4, 5], [6]
  let cfg = spreadAlignment.insertEmptyPageBefore({ offset: 0, emptyBefore: [] }, 1);
  const blankFirstSpreads = spreadAlignment.buildChapterSpreads(6, cfg);
  assert.deepEqual(
    blankFirstSpreads.map(sp => sp.map(s => s.type === 'blank' ? `B${s.beforePage}` : s.pageNum)),
    [['B1', 1], [2, 3], [4, 5], [6]]
  );

  // Insert another empty page mid-chapter before page 4: ['B1', 1], [2, 3], ['B4', 4], [5, 6]
  cfg = spreadAlignment.insertEmptyPageBefore(cfg, 4);
  const midSpreads = spreadAlignment.buildChapterSpreads(6, cfg);
  assert.deepEqual(
    midSpreads.map(sp => sp.map(s => s.type === 'blank' ? `B${s.beforePage}` : s.pageNum)),
    [['B1', 1], [2, 3], ['B4', 4], [5, 6]]
  );

  // Invariant: stepping forward across entire chapter visits every real page exactly once (0 skipped, 0 duplicated)
  let visited = [];
  let curPage = 1;
  while (true) {
    const idx = spreadAlignment.findSpreadIndexForPage(midSpreads, curPage);
    for (const sl of midSpreads[idx]) {
      if (sl.type === 'page') visited.push(sl.pageNum);
    }
    const step = spreadAlignment.stepSpreadPage(6, curPage, 1, cfg);
    if (step.done === 'next') break;
    curPage = step.page;
  }
  assert.deepEqual(visited, [1, 2, 3, 4, 5, 6]);

  // Landscape spread on page 3 keeps p.3 solo cleanly: [1,2], [3], [4,5], [6]
  const wideSpreads = spreadAlignment.buildChapterSpreads(6, { offset: 0, emptyBefore: [] }, p => p === 3);
  assert.deepEqual(
    wideSpreads.map(sp => sp.map(s => s.pageNum)),
    [[1, 2], [3], [4, 5], [6]]
  );

  // Per-chapter vs per-manga scope persistence & resolution
  const manga = { doubleAlign: null };
  spreadAlignment.saveChapterAlignment(manga, 1, 5, { offset: 1, emptyBefore: [3] }, 'chapter');
  spreadAlignment.saveChapterAlignment(manga, 1, 1, { offset: 1, emptyBefore: [1] }, 'manga');
  assert.deepEqual(spreadAlignment.resolveChapterAlignment(manga, 1, 5), { offset: 1, emptyBefore: [3] });
  assert.deepEqual(spreadAlignment.resolveChapterAlignment(manga, 1, 2), { offset: 1, emptyBefore: [1] });
  // Removing chapter blank restores clean pairing
  cfg = spreadAlignment.removeEmptyPageBefore(cfg, 4);
  assert.deepEqual(cfg.emptyBefore, [1]);
});

import comixBrowserClient from '../lib/comixBrowserClient.js';

test('comixClient classifies captcha/Cloudflare 403 errors, exposes fallback bundle, and runs dynamic secure VM session', () => {
  const capErr = comixClient.classify403Error(403, '{"message":"captcha_required"}', 'https://comix.li');
  assert.equal(capErr.statusCode, 403);
  assert.equal(capErr.isCaptcha, true);
  assert.equal(capErr.fallbackToBrowser, true);
  assert.match(capErr.message, /captcha/i);

  const cfErr = comixClient.classify403Error(403, '<html><title>Just a moment...</title>cf-browser-verification</html>', 'https://comix.li');
  assert.equal(cfErr.statusCode, 403);
  assert.equal(cfErr.isCloudflare, true);
  assert.equal(cfErr.fallbackToBrowser, true);
  assert.match(cfErr.message, /Cloudflare HTTP 403/i);

  assert.ok(typeof comixClient.getLatestSecureCode() === 'string' && comixClient.getLatestSecureCode().length > 10000);

  const fakeSecJs = 'function ab12(ax){ax.interceptors.request.use(c=>c);} function cd34(){} export{ab12 as r, cd34 as i};';
  const session = comixClient.buildSecureVmSession(fakeSecJs, 'https://comix.li');
  assert.equal(session.origin, 'https://comix.li');
  assert.equal(session.reqHooks.length, 1);

  const bSession = comixBrowserClient.buildBrowserSession(comixClient.getLatestSecureCode(), 'https://comix.li');
  assert.equal(bSession.origin, 'https://comix.li');
  assert.ok(bSession.reqHooks.length >= 1);
  assert.ok(bSession.resHooks.length >= 1);
  assert.equal(comixBrowserClient.normalizeComixTag('yuri', true), '13');
  assert.equal(comixBrowserClient.normalizeComixTag('13', false), '13');
});








