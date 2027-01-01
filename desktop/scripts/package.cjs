const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const {name, version, main} = require('../package.json');
const {games, resources: gameResources} = require('../shared/catalog.generated.json');
const {pack, checkBundle} = require('./app-archive.cjs');
const {validVersion, validRepo} = require('../electron/updates.cjs');

const product = 'HEXSHIFT';
const root = path.resolve(__dirname, '..');
const source = path.resolve(root, '../build/desktop');
const release = path.join(root, 'release');
const label = product + '-' + version;
const repository = (process.env.HEXSHIFT_REPOSITORY || process.env.GITHUB_REPOSITORY || 'Potato030/HEXSHIFT').trim();

// Include only the release inputs, even when build/desktop contains earlier build artifacts.
const engineFiles = [
  'ExtractUpdate.exe', product + '.Engine.exe', 'runtime/' + product + '.Trainer.dll', 'runtime/' + product + '.Native.dll',
  'resources/features.json', 'resources/catalog.json', ...gameResources.map(name=>'resources/'+name),
];
const assets = [
  'icons/hexshift.png', 'icons/hexshift.ico', 'sounds/execute.wav', 'sounds/error.wav',
  ...Object.keys(games).flatMap(game => ['icon', 'cover', 'hero'].map(
    kind => 'games/' + game + '-' + kind + '.jpg'))
];

function notices() {
  const licenses = ['react', 'react-dom', 'scheduler'].map(dep => dep + '\n' +
    fs.readFileSync(path.join(root, 'node_modules', dep, 'LICENSE'), 'utf8'));
  licenses.push('Pretendard Medium 1.3.9\n' +
    fs.readFileSync(path.join(root, 'public/fonts/pretendard/LICENSE.txt'), 'utf8'));
  licenses.push('Electron and Chromium licenses are in LICENSE.electron.txt and LICENSES.chromium.html.');
  return licenses.join('\n\n') + '\n';
}

async function bundle(runtime) {
  const resources = path.join(runtime, 'resources');
  const app = path.join(path.dirname(runtime), 'app');
  const electron = require('electron');
  fs.cpSync(path.dirname(electron), runtime, {
    recursive: true, filter: filename => path.basename(filename) !== 'default_app.asar'
  });
  const binary = path.join(runtime, product + '.exe');
  fs.renameSync(path.join(runtime, 'electron.exe'), binary);
  fs.renameSync(path.join(runtime, 'electron_wer.dll'), path.join(runtime, product + '_wer.dll'));
  fs.renameSync(path.join(runtime, 'LICENSE'), path.join(runtime, 'LICENSE.electron.txt'));
  const {rcedit} = await import('rcedit');
  await rcedit(binary, {
    icon: path.join(source, 'resources/icons/hexshift.ico'),
    'version-string': {ProductName: product, FileDescription: product, CompanyName: product,
      OriginalFilename: product + '.exe'},
    'file-version': version, 'product-version': version
  });
  fs.mkdirSync(path.join(app, 'electron'), {recursive: true});
  fs.mkdirSync(path.join(app, 'shared'), {recursive: true});
  fs.copyFileSync(path.join(root, 'shared/catalog.generated.json'), path.join(app, 'shared/catalog.generated.json'));
  for (const file of fs.readdirSync(path.join(root, 'electron'))) {
    if (!/^[\w-]+\.(cjs|html)$/.test(file) || file.startsWith('test-')) continue;
    fs.copyFileSync(path.join(root, 'electron', file), path.join(app, 'electron', file));
  }
  fs.cpSync(path.join(root, 'dist'), path.join(app, 'dist'), {recursive: true});
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({name, version, main, updateRepository: repository}));
  fs.writeFileSync(path.join(runtime, 'THIRD-PARTY-NOTICES.txt'), notices());
  for (const file of assets) {
    const target = path.join(app, 'assets', file);
    fs.mkdirSync(path.dirname(target), {recursive:true});
    fs.copyFileSync(path.join(source, 'resources', file), target);
  }
  const appSha256 = await pack(app, resources);

  const hashes = {};
  for (const file of engineFiles) {
    const target = path.join(resources, 'bin', file);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    fs.copyFileSync(path.join(source, file), target);
    hashes[file] = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
  }
  // Track only the files this package owns. A later installer can retire
  // obsolete assets without removing a user's extra files in the same folder.
  const runtimeFiles = fs.readdirSync(runtime, {recursive: true, withFileTypes: true})
    .filter(entry => entry.isFile())
    .map(entry => path.relative(runtime, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .sort();
  // Pre-2.0.21 builds had no file inventory. Map known release inputs to the
  // historical names so setup can retire them without deleting user additions.
  const legacyFiles = [
    ...runtimeFiles.filter(name => !name.startsWith('resources/') &&
      !['HEXSHIFT_wer.dll', 'LICENSE.electron.txt'].includes(name)),
    'electron_wer.dll', 'LICENSE', 'resources/ExtractUpdate.exe',
    ...engineFiles.filter(name=>name!=='ExtractUpdate.exe').map(name=>'resources/engine/'+name),
    ...assets.map(name=>'resources/engine/resources/'+name),
    ...fs.readdirSync(app, {recursive:true, withFileTypes:true})
      .filter(entry=>entry.isFile())
      .map(entry=>path.relative(app, path.join(entry.parentPath,entry.name)).split(path.sep).join('/'))
      .filter(name=>!name.startsWith('assets/')).map(name=>'resources/app/'+name)
  ].sort();
  const manifest = {version, layout:'root-asar', appSha256, created: new Date().toISOString(), runtimeFiles, legacyFiles,
    electron: require('electron/package.json').version, engineFiles: hashes};
  fs.writeFileSync(path.join(resources, 'BUILD-MANIFEST.json'), JSON.stringify(manifest, null, 2));

  fs.writeFileSync(path.join(runtime, 'current.version'), version + '\r\n');
  fs.writeFileSync(path.join(runtime, 'README.txt'), [
    product + ' ' + version + ' | Windows x64',
    '시작 메뉴에서 HEXSHIFT 또는 설치 폴더의 ' + product + '.exe를 실행하세요.',
    '오프라인 싱글플레이에서만 사용하세요. 게임을 일시정지하고 저장 파일을 먼저 백업하세요.',
    '라이브러리에서 게임을 선택하고 플레이를 누르세요. 별표로 즐겨찾기를 관리할 수 있습니다.',
    '플레이를 누르면 실행 중인 게임에 자동으로 연결합니다. 치트 미구현 게임은 게임이나 런처만 엽니다.',
    'EU5 Steam 빌드 27086590에서 총 57개 기능을 지원합니다. 별도 모드 구독은 필요 없습니다.',
    'EU5를 Steam에서 --debug_mode로 먼저 실행했다면 지도를 연 상태에서 HEXSHIFT의 플레이를 누르세요. [연결됨 13/57]을 누르면 추가 기능 연결을 재시도합니다.',
    '지도에서 자국 지점의 상세창을 열고 [영토·행정 → 최대 지배도 보정]을 켜면 해당 지점의 상한이 올라갑니다.',
    '같은 지점의 현재 지배도도 올리려면 [지배도 회복 → 지도에서 선택]을 고르고 회복량을 적용하세요.',
    '저장 전 [플레이 중] 옆의 ×를 눌러 보정을 해제하세요. 게임은 계속 실행됩니다.',
    '모드 저장 메뉴에서 내보내기, 불러오기, 저장 폴더 열기를 선택하세요. 다른 PC로 옮길 때는 문서의 HEXSHIFT 아래 해당 게임 폴더에서 .hxm 파일만 복사하세요.',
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
    checkBundle(stage, version, repository);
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
