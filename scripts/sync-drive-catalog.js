const fs = require('fs');
const path = require('path');
const { DEFAULT_DRIVE_FOLDER_ID, crawlDriveRoot } = require('../lib/driveCrawler');

async function main() {
  const folderId = process.env.DRIVE_FOLDER_ID || DEFAULT_DRIVE_FOLDER_ID;
  const outPath = path.join(__dirname, '..', 'lib', 'default-drive-catalog.json');
  const manifest = await crawlDriveRoot(folderId);

  let prevJson = null;
  try {
    prevJson = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  } catch (_) {}

  const sameContent =
    prevJson &&
    JSON.stringify(prevJson.mangas || []) === JSON.stringify(manifest.mangas || []);

  if (sameContent) {
    console.log('Google Drive catalog already up to date.');
    return;
  }

  fs.writeFileSync(outPath, JSON.stringify(manifest));
  const totalCh = manifest.mangas.reduce((s, m) => s + m.volumes.reduce((vs, v) => vs + v.chapters.length, 0), 0);
  const totalPages = manifest.mangas.reduce((s, m) => s + (m.totalPages || 0), 0);
  console.log(`Updated default-drive-catalog.json: ${manifest.mangas.length} manga, ${totalCh} chapters, ${totalPages} pages.`);
}

main().catch(err => {
  console.error('Failed to sync Drive catalog:', err);
  process.exit(1);
});
