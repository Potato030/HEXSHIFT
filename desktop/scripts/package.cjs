const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {name, version, main} = require('../package.json');
const {validVersion, validRepo, checkBundle} = require('../electron/updates.cjs');

const product = 'HEXSHIFT';
const root = path.resolve(__dirname, '..');
const source = path.resolve(root, '../build/desktop');
const release = path.join(root, 'release');
const label = product + '-' + version;
const marker = 'electron-' + version;
const repository = (process.env.HEXSHIFT_REPOSITORY || process.env.GITHUB_REPOSITORY || 'Potato030/HEXSHIFT').trim();

// Include only the release inputs, even when build/desktop contains earlier build artifacts.
const engineFiles = [
  product + '.Engine.exe', 'runtime/' + product + '.Trainer.dll', 'runtime/' + product + '.Native.dll',
  'resources/features.json', 'resources/eu5-profile.json', 'resources/native-country-modifiers.txt',
  'resources/icons/hexshift.png', 'resources/icons/hexshift.ico',
  'resources/sounds/execute.wav', 'resources/sounds/error.wav',
  ...['elden', 'eu5'].flatMap(game => ['icon', 'cover', 'hero'].map(
    kind => 'resources/games/' + game + '-' + kind + '.jpg'))
];

function notices() {
  const licenses = ['react', 'react-dom', 'scheduler'].map(dep => dep + '\n' +
    fs.readFileSync(path.join(root, 'node_modules', dep, 'LICENSE'), 'utf8'));
  licenses.push('Electron and Chromium licenses are in LICENSE and LICENSES.chromium.html.');
  return licenses.join('\n\n') + '\n';
}

async function bundle(output) {
  const runtime = path.join(output, marker);
  const resources = path.join(runtime, 'resources');
  const app = path.join(resources, 'app');
  const electron = require('electron');
  fs.cpSync(path.dirname(electron), runtime, {
    recursive: true, filter: filename => path.basename(filename) !== 'default_app.asar'
  });
  const binary = path.join(runtime, product + '.exe');
  fs.renameSync(path.join(runtime, 'electron.exe'), binary);
  const {rcedit} = await import('rcedit');
  await rcedit(binary, {
    icon: path.join(source, 'resources/icons/hexshift.ico'),
    'version-string': {ProductName: product, FileDescription: product, CompanyName: product,
      OriginalFilename: product + '.exe'},
    'file-version': version, 'product-version': version
  });
  fs.mkdirSync(path.join(app, 'electron'), {recursive: true});
  for (const file of fs.readdirSync(path.join(root, 'electron'))) {
    if (!/^[\w-]+\.(cjs|html)$/.test(file) || file.startsWith('test-')) continue;
    fs.copyFileSync(path.join(root, 'electron', file), path.join(app, 'electron', file));
  }
  fs.cpSync(path.join(root, 'dist'), path.join(app, 'dist'), {recursive: true});
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({name, version, main, updateRepository: repository}));
  fs.writeFileSync(path.join(runtime, 'THIRD-PARTY-NOTICES.txt'), notices());
  fs.copyFileSync(path.join(source, 'ExtractUpdate.exe'), path.join(resources, 'ExtractUpdate.exe'));

  const hashes = {};
  for (const file of engineFiles) {
    const target = path.join(resources, 'engine', file);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.copyFileSync(path.join(source, file), target);
    hashes[file] = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
  }
  const manifest = {version, created: new Date().toISOString(),
    electron: require('electron/package.json').version, engineFiles: hashes};
  fs.writeFileSync(path.join(runtime, 'BUILD-MANIFEST.json'), JSON.stringify(manifest, null, 2));

  fs.copyFileSync(path.join(source, 'DesktopLauncher.exe'), path.join(output, product + '.exe'));
  fs.writeFileSync(path.join(output, 'current.version'), marker + '\r\n');
  fs.writeFileSync(path.join(output, 'README.txt'), [
    product + ' ' + version + ' | Windows x64',
    'ZIP 전체를 쓰기 가능한 폴더에 풀고 current.version 옆에 있는 ' + product + '.exe를 실행하세요.',
    '오프라인 싱글플레이에서만 사용하세요. 게임을 일시정지하고 저장 파일을 먼저 백업하세요.',
    'EU4는 비철인 모드에서만 사용하세요. 엘든 링은 게임 목록만 지원합니다.',
    repository ? '업데이트 확인 주소  https://github.com/' + repository + '/releases' : '이 빌드는 자동 업데이트가 꺼져 있습니다.',
    ''
  ].join('\r\n'));
}

async function run() {
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Windows x64 is required.');
  if (!validVersion(version)) throw new Error('Expected a stable release version.');
  if (repository && !validRepo(repository))
    throw new Error('Expected GitHub owner/repository.');
  const folder = path.join(release, label);
  const zip = folder + '-win-x64.zip';
  if (fs.existsSync(folder) || fs.existsSync(zip))
    throw new Error('Release already exists. Move it aside or increment the version before rebuilding.');
  fs.mkdirSync(release, {recursive: true});
  const scratch = fs.mkdtempSync(path.join(release, '.package-'));
  const stage = path.join(scratch, label);
  const archive = stage + '-win-x64.zip';
  try {
    await bundle(stage);
    checkBundle(path.join(stage, marker), version, repository);
    const options = {cwd: root, stdio: 'inherit'};
    execFileSync('python', ['scripts/zip-release.py', stage], options);
    execFileSync('python', ['tests/release-smoke.py', archive, ...(repository ? [repository] : [])], options);
    fs.renameSync(stage, folder);
    fs.renameSync(archive, zip);
    console.log('Release ready:', zip);
  } finally {
    fs.rmSync(scratch, {recursive: true, force: true});
  }
}

run().catch(error => {console.error(error); process.exitCode = 1;});
