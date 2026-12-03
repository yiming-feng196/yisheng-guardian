const { getSettings, environmentKey } = require('../config/env');
const { request } = require('./request');
const revision = '20261203-1';
const assets = {
  avatar: { file: 'avatar-companion.png', preview: '/assets/avatar-companion.png' },
  atmosphere: { file: 'scene-atmosphere.png', preview: '' },
  ginkgo: { file: 'ginkgo-glass.png', preview: '' },
  observation: { file: 'observation-glass.png', preview: '' }
};
const pending = new Map();

function hash(value) {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) result = Math.imul(result ^ value.charCodeAt(i), 16777619);
  return (result >>> 0).toString(16);
}
function preview(name) { return assets[name]?.preview || ''; }
function imageInfo(src) { return new Promise((resolve, reject) => wx.getImageInfo({ src, success: resolve, fail: reject })); }
async function download(name) {
  const asset = assets[name];
  if (!asset) throw new Error('未知界面素材');
  const config = getSettings();
  if (config.mode !== 'live' || !config.apiBaseUrl) throw new Error('尚未配置素材服务');
  const key = environmentKey() + ':' + revision + ':' + name;
  if (pending.has(key)) return pending.get(key);
  const operation = (async () => {
    const fs = wx.getFileSystemManager();
    const directory = wx.env.USER_DATA_PATH + '/visual-assets';
    const file = directory + '/' + hash(config.apiBaseUrl) + '-' + revision + '-' + asset.file;
    try { fs.accessSync(file); await imageInfo(file); return file; } catch (_) { /* Cache miss or invalid image. */ }
    const temporary = await request({ path: '/miniprogram-assets/' + asset.file + '?v=' + revision, auth: false, download: true, timeout: 20000 });
    try {
      await imageInfo(temporary);
      try { fs.mkdirSync(directory, true); } catch (_) { /* Directory already exists. */ }
      fs.copyFileSync(temporary, file);
      // Only this component's cache directory is managed; cap stored versions and hosts.
      try {
        const entries = fs.readdirSync(directory).filter(n => /^[a-f0-9]+-\d{8}-\d+-[a-z-]+\.png$/.test(n));
        for (const old of entries.filter(n => directory + '/' + n !== file).slice(0, Math.max(0, entries.length - 16)))
          fs.unlinkSync(directory + '/' + old);
      } catch (_) { /* Cache cleanup must not interrupt display. */ }
      return file;
    } finally { fs.unlink({ filePath: temporary, fail() {} }); }
  })();
  const tracked = operation.then(file => { pending.delete(key); return file; }, error => { pending.delete(key); throw error; });
  pending.set(key, tracked);
  return tracked;
}
module.exports = { preview, download };
