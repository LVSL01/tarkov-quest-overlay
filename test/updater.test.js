'use strict';
const assert = require('assert');
const { EventEmitter } = require('events');
const { Updater } = require('../src/updater');

function make(tried, version = '0.8.0') {
  const engine = new EventEmitter(); const calls = [];
  engine.checkForUpdates = async () => { calls.push('check'); engine.emit('checking-for-update'); };
  engine.quitAndInstall = (...a) => calls.push(['install', ...a]);
  let mark = tried;
  const u = new Updater({ engine, version, attempt: { get: () => mark, set: (v) => { mark = v; } }, send: () => {}, beforeInstall: () => calls.push('flush') });
  return { engine, u, calls, mark: () => mark };
}
(async () => {
  { // Parcours normal.
    const { engine, u, calls, mark } = make(null);
    await u.check(); assert.strictEqual(u.state.status, 'checking');
    engine.emit('update-available', { version: '0.8.1' }); engine.emit('download-progress', { percent: 41.6 });
    assert.deepStrictEqual([u.state.status, u.state.percent], ['downloading', 42]);
    assert.strictEqual(u.install(), false, 'pas d\'installation avant la fin du téléchargement');
    engine.emit('update-downloaded', { version: '0.8.1' }); engine.emit('error', new Error('x'));
    assert.strictEqual(u.state.status, 'ready'); assert(u.install());
    assert.deepStrictEqual(calls, ['check', 'flush', ['install', true, true]]); assert.strictEqual(mark(), '0.8.1');
  }
  { // Installation bloquée par Windows : téléchargement manuel proposé, pas de boucle ; la version suivante est retentée.
    const { engine, u, mark } = make('0.8.1'); assert.strictEqual(mark(), null);
    engine.emit('update-available', { version: '0.8.1' }); engine.emit('update-downloaded', { version: '0.8.1' });
    assert.strictEqual(u.state.status, 'blocked'); assert.strictEqual(engine.autoInstallOnAppQuit, false);
    engine.emit('update-available', { version: '0.8.2' }); assert.strictEqual(u.state.status, 'downloading'); assert(engine.autoInstallOnAppQuit);
  }
  { // Installation réussie, réseau coupé, version de développement.
    const { engine, u } = make('0.8.0'); engine.emit('update-available', { version: '0.8.1' }); assert.strictEqual(u.state.status, 'downloading');
    const b = make(null); b.engine.checkForUpdates = async () => { b.engine.emit('checking-for-update'); throw new Error('offline'); };
    await b.u.check(); assert.strictEqual(b.u.state.status, 'error');
    const dev = new Updater({ engine: null, version: '0.8.0', attempt: { get: () => null, set() {} }, send() {} });
    dev.start(); await dev.check(); assert.strictEqual(dev.state.status, 'dev');
  }
  console.log('updater: OK');
})();
