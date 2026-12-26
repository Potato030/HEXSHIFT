'use strict';
// The portable TEST package uses a separate profile. Never change the verified installer.
const fs = require('node:fs');
const path = require('node:path');
const {validVersion} = require('../electron/updates.cjs');
const {version} = require('../package.json');

async function packageTest(label) {
  const match = /^(\d+\.\d+\.\d+)[a-z]+$/.exec(label);
  if (!match || !validVersion(match[1])) throw Error('Expected a development version like 2.0.19a');
  const base = match[1];
  const release = path.resolve(__dirname,'../release');
  const source = path.join(release, 'HEXSHIFT-' + version, 'bin');
  const dir = path.join(release, 'HEXSHIFT TEST-' + label);
  const app = path.join(dir, 'resources/app');
  const productName = 'HEXSHIFT TEST';
  const exe = path.join(dir, productName + '.exe');
  if (!fs.statSync(path.join(source, 'HEXSHIFT.exe')).isFile()) throw Error('Missing verified build');
  fs.mkdirSync(dir);
  fs.cpSync(source, dir, {recursive:true, filter:file => file !== path.join(source,'resources/ExtractUpdate.exe')});
  fs.renameSync(path.join(dir, 'HEXSHIFT.exe'), exe);
  const {rcedit} = await import('rcedit');
  await rcedit(exe, {
    'file-version':base, 'product-version':base,
    'version-string':{ProductName:productName, FileDescription:productName + ' v' + label,
      OriginalFilename:productName + '.exe', ProductVersion:label},
  });
  const meta = {name:'hexshift-test-desktop', productName, version:base, main:'electron/main.cjs',
    developmentVersion:label, updateRepository:''};
  fs.writeFileSync(path.join(app,'package.json'), JSON.stringify(meta));
  const manifest = path.join(dir, 'BUILD-MANIFEST.json');
  const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  delete data.runtimeFiles; // This portable build has its own layout and no installer.
  fs.writeFileSync(manifest, JSON.stringify({...data, version:label}, null, 2));
  const index = path.join(app,'dist/index.html');
  const html = fs.readFileSync(index,'utf8');
  if (!html.includes('<title>HEXSHIFT</title>')) throw Error('Unexpected window title');
  fs.writeFileSync(index, html.replace('<title>HEXSHIFT</title>', '<title>HEXSHIFT TEST</title>'));
  console.log('TEST v' + label + ' ready in ' + dir);
}

if (require.main === module) packageTest(process.argv[2]).catch(err => { console.error(err); process.exitCode=1; });
