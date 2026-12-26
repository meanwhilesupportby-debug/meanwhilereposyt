const fs = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const output = path.join(root, 'native-www');
const files = [
  'index.html',
  'styles.css',
  'app.bundle.js',
  'calls.bundle.js',
  'command-search.js',
  'config.js',
  'feed.js',
  'security.js',
  'social.js',
  'web-chat.js',
  'manifest.webmanifest',
];

async function prepareNativeAssets() {
  await fs.rm(output, { recursive: true, force: true });
  await fs.mkdir(output, { recursive: true });

  for (const file of files) {
    await fs.copyFile(path.join(root, file), path.join(output, file));
  }

  console.log(`Prepared ${files.length} web files in native-www/`);
}

prepareNativeAssets().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
