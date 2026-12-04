const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../main.js'), 'utf8');
const supportDeclaration = source.slice(source.indexOf('const APP_UPDATE_SUPPORTED ='), source.indexOf('let mainWindow'));

test('installed Windows and macOS apps and Linux AppImages support updates; dev and deb do not', () => {
    for (const [os, packaged, appImage, expected] of [
        ['windows', true, '', true], ['mac', true, '', true],
        ['linux', true, '/opt/Vyact.AppImage', true], ['linux', true, '', false],
        ['windows', false, '', false], ['mac', false, '', false],
    ]) {
        const context = vm.createContext({app: {isPackaged: packaged},
            platform: {isWindows: os === 'windows', isMac: os === 'mac'},
            process: {env: {APPIMAGE: appImage}}});
        assert.equal(vm.runInContext(`${supportDeclaration}\nAPP_UPDATE_SUPPORTED`, context), expected, os);
    }
});

test('updates are checked at startup and every 30 minutes without interrupting a download', async () => {
    const checkImplementation = source.slice(
        source.indexOf('async function checkAppUpdate()'),
        source.indexOf('ipcMain.handle("download-app-update"'),
    );
    const intervalDeclaration = source.match(/^const APP_UPDATE_CHECK_INTERVAL_MS = .*;$/m)[0];
    const startupSchedule = source.match(/^    if \(app\.isPackaged\) \{\n        void checkAppUpdate\(\);\n        setInterval.*\n    \}/m)[0];
    const handlers = new Map();
    let state = {status: 'idle'};
    let checks = 0;
    let resolveCheck;
    let tick;
    const context = vm.createContext({
        isQuitting: false,
        APP_UPDATE_SUPPORTED: true,
        app: {isPackaged: false, getVersion: () => '1.7.3'},
        updateAppUpdateState: patch => (state = {...state, ...patch}),
        get appUpdateState() { return state; },
        autoUpdater: {
            checkForUpdates: () => {
                checks += 1;
                return new Promise(resolve => { resolveCheck = resolve; });
            },
        },
        ipcMain: {handle: (name, handler) => handlers.set(name, handler)},
        setInterval: (callback, interval) => {
            assert.equal(interval, 30 * 60 * 1000);
            tick = callback;
            return {unref() {}};
        },
    });
    vm.runInContext(`${intervalDeclaration}\n${checkImplementation}\n${startupSchedule}`, context);
    assert.equal(checks, 0);
    assert.equal(tick, undefined);
    context.app.isPackaged = true;
    vm.runInContext(startupSchedule, context);
    assert.equal(checks, 1);
    tick();
    assert.equal(checks, 1);

    state = {status: 'available', available: true, latestVersion: '1.7.4'};
    resolveCheck();
    await Promise.resolve();
    assert.equal(handlers.get('get-app-update-state')().latestVersion, '1.7.4');
    tick();
    assert.equal(checks, 2);
    resolveCheck();
    await Promise.resolve();

    for (const status of ['downloading', 'downloaded', 'installing']) {
        state = {...state, status};
        tick();
        assert.equal(checks, 2);
        assert.equal(handlers.get('get-app-update-state')().status, status);
    }
});
