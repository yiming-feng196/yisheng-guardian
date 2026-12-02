const { getSettings, applyDeploymentDefaults } = require('./config/env');
const { configureAudioOutput } = require('./services/audio-output');

App({
  globalData: {
    // 草稿留在内存；已发送消息由后端按账号与会话保存。
    chat: null
  },
  onLaunch() {
    applyDeploymentDefaults();
    getSettings();
    configureAudioOutput().catch(() => { /* 朗读时会再次设置，并显示实际失败提示。 */ });
  }
});
