function configureAudioOutput() {
  if (typeof wx.setInnerAudioOption !== 'function') return Promise.resolve(false);
  return new Promise((resolve, reject) => {
    // iOS 默认遵循静音开关；朗读和试听使用媒体播放策略，在创建播放器前完成设置。
    wx.setInnerAudioOption({
      obeyMuteSwitch: false,
      speakerOn: true,
      mixWithOther: false,
      success() { resolve(true); },
      fail() { reject(new Error('无法设置声音输出，请退出小程序后重新打开再试')); }
    });
  });
}

function createAudioContext() {
  const audio = wx.createInnerAudioContext();
  audio.volume = 1;
  audio.autoplay = false;
  // 老版本微信没有全局设置接口时，才使用播放器自身的兼容属性。
  if (typeof wx.setInnerAudioOption !== 'function') audio.obeyMuteSwitch = false;
  return audio;
}

module.exports = { configureAudioOutput, createAudioContext };
