const { cpSync, rmSync } = require('node:fs');
const { join } = require('node:path');

const STAGED_SERVICE = join(__dirname, '..', 'stage', 'service');

exports.default = async function placeTheServiceInTheApp(context) {
  const app = `${context.packager.appInfo.productFilename}.app`;
  const resources = join(context.appOutDir, app, 'Contents', 'Resources');
  rmSync(join(resources, 'default_app.asar'), { force: true });
  cpSync(STAGED_SERVICE, join(resources, 'service'), { recursive: true, verbatimSymlinks: true });
};
