const fs = require('node:fs/promises');

const buildCache = new Map();
// Cache the executable digest, never the decision. A new catalog must take effect immediately.
async function fileBuild(file, profile) {
  if (!file) return null;
  try {
    const catalog = JSON.parse((await fs.readFile(profile, 'utf8')).replace(/^\uFEFF/, ''));
    if (
      catalog.schema !== 2 ||
      !Array.isArray(catalog.profiles) ||
      !catalog.profiles.length ||
      !Array.isArray(catalog.fields) ||
      !catalog.fields.length
    )
      return null;
    const ids = catalog.fields.map((field) => field.id);
    if (new Set(ids).size !== ids.length || ids.some((id) => typeof id !== 'string' || !id)) return null;
    const stat = await fs.stat(file);
    if (!stat.isFile()) return null;
    const revision = (s) => [s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs].join('/');
    const key = revision(stat);
    let cached = buildCache.get(file);
    if (cached?.key !== key) {
      const hash = require('node:crypto').createHash('sha256');
      for await (const chunk of require('node:fs').createReadStream(file)) hash.update(chunk);
      if (revision(await fs.stat(file)) !== key) return null;
      cached = { key, hash: hash.digest('hex') };
      if (buildCache.size >= 16) buildCache.clear();
      buildCache.set(file, cached);
    }
    const matches = catalog.profiles.filter((row) => row.sha256 === cached.hash);
    if (matches.length !== 1) return { compatible: false };
    const item = matches[0];
    if (item.support === 'legacy') return { compatible: true };
    if (item.support !== 'resources' || !/^\d{1,12}$/.test(item.steamBuild)) return { compatible: false };
    return { compatible: true, profile: { steamBuild: item.steamBuild, resourceIds: ids } };
  } catch {
    return null;
  }
}
async function compatibleFile(file, profile) {
  return (await fileBuild(file, profile))?.compatible ?? null;
}

module.exports = { fileBuild, compatibleFile };
