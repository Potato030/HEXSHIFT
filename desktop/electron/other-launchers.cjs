const fs = require('node:fs/promises');
const path = require('node:path');
function jigsawInstalled() {
  const folder = path.join(
    process.env.LOCALAPPDATA || '',
    'Packages',
    'Microsoft.MicrosoftJigsaw_8wekyb3d8bbwe'
  );
  return process.platform === 'win32' && !!process.env.LOCALAPPDATA && require('node:fs').existsSync(folder);
}
// This game only opens the vendor's launcher. Never pass its game process to the engine.
async function battlestateLauncher() {
  if (process.platform !== 'win32' || !process.env.SystemRoot) return null;
  const reg = path.join(process.env.SystemRoot, 'System32', 'reg.exe');
  const location = (key) =>
    new Promise((resolve) => {
      require('node:child_process').execFile(
        reg,
        [
          'query',
          'HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\' + key,
          '/v',
          'InstallLocation',
          '/reg:32',
        ],
        { windowsHide: true, timeout: 2500 },
        (error, stdout) => {
          resolve(
            (!error && stdout.match(/InstallLocation\s+REG_SZ\s+([A-Z]:\\[^\r\n]*)/i)?.[1]?.trim()) || null
          );
        }
      );
    });
  const [game, launcher] = await Promise.all([
    location('EscapeFromTarkov'),
    location('{B0FDA062-7581-4D67-B085-C4E7C358037F}_is1'),
  ]);
  if (!game || !launcher) return null;
  const file = path.join(launcher, 'BsgLauncher.exe');
  try {
    if ((await fs.stat(path.join(game, 'EscapeFromTarkov.exe'))).isFile() && (await fs.stat(file)).isFile())
      return file;
  } catch {}
  return null;
}

module.exports = { jigsawInstalled, battlestateLauncher };
