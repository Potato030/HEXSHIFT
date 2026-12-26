const path = require('node:path');
function appIdentity(localAppData, test = false) {
  const root = path.join(localAppData, test ? 'HEXSHIFT-TEST' : 'HEXSHIFT');
  return { name: test ? 'HEXSHIFT TEST' : 'HEXSHIFT', root, dataRoot: path.join(root, 'data'), userData: path.join(root, 'chromium') };
}
// Preserve settings from the previous desktop application on the same PC.
function migrateSettings(identity) {
  if (identity.name !== 'HEXSHIFT') return;
  const fs = require('node:fs');
  const previous = path.join(path.dirname(identity.root), 'YhCheat', 'data');
  if (['settings.json', 'settings.json.bak'].some(name => fs.existsSync(path.join(identity.dataRoot, name)))) return;
  for (const name of ['desktop-window.json','settings.json']) {
    const source=path.join(previous,name), target=path.join(identity.dataRoot,name);
    if (!fs.existsSync(source) || fs.existsSync(target)) continue;
    const info=fs.lstatSync(source);
    if (!info.isFile() || info.size>1024*1024) continue;
    try { JSON.parse(fs.readFileSync(source,'utf8').replace(/^\uFEFF/,'')); } catch {continue;}
    fs.mkdirSync(identity.dataRoot,{recursive:true});
    fs.copyFileSync(source,target,fs.constants.COPYFILE_EXCL);
  }
}
module.exports = { appIdentity, migrateSettings };
