// Packs extension/ into public/radar-extension.zip (Chrome and Edge) and public/radar-extension-firefox.zip before
// every build, so the downloads on /install are always the version in the repo. Stored (no compression): the files are small and Chrome's "Load unpacked" only needs them.
import { crc32 } from 'node:zlib';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = 'extension';

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });

/** Firefox runs the same files: its MV3 takes background scripts (not a service worker) and needs an add-on id. */
export function firefoxManifest(manifest) {
  const { service_worker, ...background } = manifest.background;
  return {
    ...manifest,
    background: { ...background, scripts: [service_worker] },
    // 142: data_collection_permissions on desktop and Android (tabs.group came in 139). RADAR sends your answers and the form's questions to radar-jobs.tech, and nothing else.
    browser_specific_settings: {
      gecko: {
        id: 'radar@radar-jobs.tech',
        strict_min_version: '142.0',
        data_collection_permissions: { required: ['personallyIdentifyingInfo', 'websiteContent'] },
      },
    },
  };
}

function zip(out, files) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const [path, data] of files) {
    const name = Buffer.from('radar-extension/' + path);
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(name.length, 26);
    local.push(head, name, data);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);
    offset += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  mkdirSync('public', { recursive: true });
  writeFileSync(out, Buffer.concat([...local, cd, end]));
  console.log(`${out}: ${central.length / 2} files`);
}

const files = walk(SRC)
  .sort()
  .map((file) => [relative(SRC, file).replaceAll('\\', '/'), readFileSync(file)]);
zip('public/radar-extension.zip', files);
const manifest = JSON.parse(readFileSync(join(SRC, 'manifest.json'), 'utf8'));
zip(
  'public/radar-extension-firefox.zip',
  files.map(([path, data]) =>
    path === 'manifest.json' ? [path, Buffer.from(JSON.stringify(firefoxManifest(manifest), null, 2))] : [path, data],
  ),
);
