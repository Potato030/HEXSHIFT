const path = require('node:path');
function testIdentity(localAppData) {
  const root = path.join(localAppData, 'HEXSHIFT-test');
  return { name: 'HEXSHIFT-test', root, dataRoot: path.join(root, 'data'), userData: path.join(root, 'chromium') };
}
module.exports = { testIdentity };
