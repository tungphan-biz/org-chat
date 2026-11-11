import { readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const read = file => readFileSync(join(root, file), 'utf8');

export function inspectPrivacy() {
  const bootstrap = read('electron/bootstrap.ts');
  const main = read('electron/main.ts');
  const backend = read('src/ui/lib/crm/backendService.ts');
  const tracking = read('src/services/tracking/TrackingService.ts');
  const pkg = JSON.parse(read('package.json'));
  const settings = read('src/services/api/settings.ts');
  const workspace = read('src/utils/app/WorkspaceManager.ts');
  const database = read('src/services/database/DatabaseService.ts');
  const storage = read('src/services/file/FileStorageService.ts');
  const ipc = read('electron/ipc/database/databaseIpc.ts');
  const integrations = read('src/services/integrations/IntegrationRegistry.ts');
  const plugins = read('src/services/plugins/PluginsPlatform.ts');

  const checks = {
    standaloneIdentity: pkg.name === 'org-chat' && pkg.build.appId === 'com.orgvn.orgchat' && pkg.build.productName === 'Org-Chat',
    isolatedUserData: bootstrap.includes("app.setPath('userData', orgChatRoot)") && bootstrap.includes("app.setName('Org-Chat')"),
    isolatedPort: /private port = 9910;/.test(read('src/services/http/HttpRelayService.ts')),
    relayFailClosed: !read('src/services/http/HttpRelayService.ts').includes('let bindLocalOnly = false') && read('src/services/http/HttpRelayService.ts').includes("catch { bindLocalOnly = true; }"),
    noVendorAccountTracking: !main.includes('TrackingService') && !tracking.includes('axios') && !tracking.includes('deplaoapp.com'),
    noVendorCookieSharing: !backend.includes('deplaoapp.com') && !backend.includes('fetch(') && !backend.includes('SECRET_KEY'),
    noAutoUpdater: !main.includes('autoUpdater') && !main.includes('checkForUpdates()'),
    noAutoLaunchEnrollment: !main.includes('syncAtStartup()'),
    noAutoCloudModule: !main.includes('void startCloudModules()'),
    noCampaignAutoResume: !main.includes('resumeActiveCampaigns()'),
    dataRootEnforced: workspace.includes('resolveOrgChatDbPath(this.userDataPath, relativeDbPath)')
      && database.includes('assertOrgChatAbsoluteDbPath(app.getPath(\'userData\')')
      && !workspace.includes('cfg.dbFolder') && !storage.includes('cfg.dbFolder'),
    noAutomaticDbReplacement: !database.includes('fs.unlinkSync(this.dbPath')
      && !database.includes('fs.unlinkSync(target')
      && !database.includes("new BetterSqlite3(':memory:')"),
    noStorageRedirectIPC: ipc.includes("ipcMain.handle('db:setStoragePath', async () => ({")
      && ipc.includes("ipcMain.handle('db:selectStorageFolder', async () => ({"),
    pluginsDisabledByDefault: plugins.includes('private canRun(): boolean {\n        return false;')
      && !main.includes('PluginsPlatform.getInstance().start()'),
    noImplicitWebhooks: !integrations.includes('this.startWebhookServer()')
      && !main.includes('WebhookGatewayService.getInstance().start()'),
    noAutoMediaDeletion: !main.includes('cron.schedule('),
    noAutoPathMigration: !main.includes('runStartupPathMigration'),
    apiLocalDefault: /api_bind_localhost_only: '1'/.test(settings) && /api_enabled: '0'/.test(settings),
    noProductionRelease: pkg.scripts.production.includes('deny-unreviewed-release'),
    attributionPresent: existsSync(join(root, 'LICENSE')),
  };
  return { ok: Object.values(checks).every(Boolean), checks, warnings: [
    'Static checks are NOT a guarantee that all third-party network traffic has been discovered.',
    'Direct provider connectivity (Zalo, Meta/Facebook, Telegram) still communicates with those services.',
    'Org-Chat is not approved for real accounts or auto-running agents until network and app runtime QA passes.',
    'The native package still needs independent Electron ABI, session, network-traffic and dependency audit.',
  ] };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = inspectPrivacy();
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exitCode = 1;
}
