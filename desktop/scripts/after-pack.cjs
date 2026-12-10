const { execFileSync } = require('node:child_process');
const path = require('node:path');

/**
 * Electron fuses hardening. Flipped here (not via `electronFuses` in electron-builder.yml) because
 * electron-builder flips configured fuses *after* afterPack, which would break the macOS ad-hoc
 * signature applied below.
 */
const FUSES = {
  runAsNode: false,
  enableCookieEncryption: true,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
  enableEmbeddedAsarIntegrityValidation: true,
  onlyLoadAppFromAsar: true,
  // Kept enabled: the shell renderer is loaded from file:// and uses ES module scripts.
  grantFileProtocolExtraPrivileges: true
};

/**
 * Re-signs unsigned macOS `.app` bundles with a valid ad-hoc deep signature after electron-builder
 * customizes Info.plist and resources, preventing Apple Silicon Gatekeeper "damaged app" errors.
 */
exports.afterPack = async function afterPack(context) {
  await context.packager.addElectronFuses(context, await context.packager.generateFuseConfig(FUSES));
  if (context.electronPlatformName !== 'darwin') return;
  const appPath = path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`);
  console.log(`[afterPack] Ad-hoc deep signing ${appPath}`);
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', appPath], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath], { stdio: 'inherit' });
};
