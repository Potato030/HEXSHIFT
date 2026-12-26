'use strict';
// Packaging only. The installed Electron shell reads app.asar natively.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const asar = require('@electron/asar');

function digest(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

async function pack(app, resources) {
  const archive = path.join(resources, 'app.asar');
  await asar.createPackageWithOptions(app, archive, {unpackDir:'assets'});
  // The renderer, native window and notification player use real file URLs.
  for (const name of ['icons/hexshift.ico','sounds/execute.wav','sounds/error.wav']) {
    if (!fs.lstatSync(path.join(archive + '.unpacked','assets',name)).isFile())
      throw Error('Missing unpacked asset ' + name);
  }
  return digest(archive);
}

// Used only on a disposable copy for TEST packaging and installer fixtures.
async function repack(source, destination, edit) {
  const scratch = fs.mkdtempSync(path.join(path.dirname(destination), '.repack-'));
  const archive = path.join(source, 'app.asar');
  try {
    asar.extractAll(archive, scratch);
    asar.uncache(archive);
    edit(scratch);
    return await pack(scratch, destination);
  } finally {
    fs.rmSync(scratch, {recursive:true, force:true});
  }
}

function checkBundle(dir,version,repo) {
  const archive = path.join(dir,'resources','app.asar');
  const meta = JSON.parse(asar.extractFile(archive,'package.json').toString('utf8'));
  if (meta.version!==version || meta.name!=='hexshift-desktop' || meta.main!=='electron/main.cjs' ||
      meta.updateRepository!==repo) throw Error('Release identity mismatch');
  for (const name of ['electron/main.cjs','electron/preload.cjs','dist/index.html','shared/catalog.generated.json']) {
    if (!asar.extractFile(archive,name).length) throw Error('Invalid packaged entry ' + name);
  }
  for (const name of ['HEXSHIFT.exe','locales/ko.pak','resources/bin/HEXSHIFT.Engine.exe',
      'resources/bin/runtime/HEXSHIFT.Trainer.dll','resources/bin/runtime/HEXSHIFT.Native.dll',
      'resources/bin/ExtractUpdate.exe']) {
    if (!fs.lstatSync(path.join(dir,name)).isFile()) throw Error('Invalid package file ' + name);
  }
}

module.exports = {pack,repack,checkBundle};
