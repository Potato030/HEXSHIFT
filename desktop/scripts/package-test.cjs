'use strict';
// The portable TEST package uses a separate profile. Never change the verified installer.
const fs = require('node:fs');
const path = require('node:path');
const {repack} = require('./app-archive.cjs');
const {validVersion} = require('../electron/updates.cjs');
const {version} = require('../package.json');

async function packageTest(label) {
  const match = /^(\d+\.\d+\.\d+)[a-z]+$/.exec(label);
  if (!match || !validVersion(match[1])) throw Error('Expected a development version like 2.0.19a');
  const base = match[1];
  const release = path.resolve(__dirname,'../release');
  const source = path.join(release, 'HEXSHIFT-' + version);
  const dir = path.join(release, 'HEXSHIFT TEST-' + label);
  const resources = path.join(dir, 'resources');
  const productName = 'HEXSHIFT TEST';
  const exe = path.join(dir, productName + '.exe');
  if (!fs.statSync(path.join(source, 'HEXSHIFT.exe')).isFile()) throw Error('Missing verified build');
  fs.mkdirSync(dir);
  const omit = new Set(['current.version','README.txt','resources/app.asar','resources/app.asar.unpacked',
    'resources/bin/ExtractUpdate.exe'].map(name=>path.join(source,name)));
  fs.cpSync(source, dir, {recursive:true, filter:file => !omit.has(file)});
  fs.renameSync(path.join(dir, 'HEXSHIFT.exe'), exe);
  fs.renameSync(path.join(dir, 'HEXSHIFT_wer.dll'), path.join(dir, productName + '_wer.dll'));
  const {rcedit} = await import('rcedit');
  await rcedit(exe, {
    'file-version':base, 'product-version':base,
    'version-string':{ProductName:productName, FileDescription:productName + ' v' + label,
      OriginalFilename:productName + '.exe', ProductVersion:label},
  });
  const meta = {name:'hexshift-test-desktop', productName, version:base, main:'electron/main.cjs',
    developmentVersion:label, updateRepository:''};
  const appSha256 = await repack(path.join(source,'resources'),resources,app => {
    fs.writeFileSync(path.join(app,'package.json'), JSON.stringify(meta));
    const index = path.join(app,'dist/index.html');
    const html = fs.readFileSync(index,'utf8');
    if (!html.includes('<title>HEXSHIFT</title>')) throw Error('Unexpected window title');
    fs.writeFileSync(index, html.replace('<title>HEXSHIFT</title>', '<title>HEXSHIFT TEST</title>'));
  });
  const manifest = path.join(resources, 'BUILD-MANIFEST.json');
  const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  delete data.runtimeFiles;
  delete data.engineFiles['ExtractUpdate.exe'];
  fs.writeFileSync(manifest, JSON.stringify({...data, layout:'portable-test', version:label, appSha256}, null, 2));
  console.log('TEST v' + label + ' ready in ' + dir);
}

if (require.main === module) packageTest(process.argv[2]).catch(err => { console.error(err); process.exitCode=1; });
