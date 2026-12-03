const recorder = require('./recorder');
const { environmentKey } = require('../config/env');
const { conversationIdentity } = require('./conversations');
const { detectWakeWord } = require('./api');

// 前台分段识别与普通语音输入共用麦克风，停止后等待设备释放。
class WakeWordSession {
  constructor(update, awaken) { this.update = update; this.awaken = awaken; this.version = 0; this.enabled = false; }
  current(version) {
    return this.enabled && version === this.version && this.key === environmentKey() && this.owner === conversationIdentity();
  }
  set(state, label) { this.update({ wakeState: state, wakeLabel: label }); }
  async start() {
    if (this.enabled) return;
    if (recorder.isBusy()) throw new Error('麦克风正在使用，请结束录音后再开启');
    this.enabled = true;
    const version = ++this.version;
    this.key = environmentKey(); this.owner = conversationIdentity();
    this.set('authorizing', '正在开启语音唤醒');
    try {
      const consent = await new Promise(resolve => wx.showModal({
        title: '开启前台语音唤醒',
        content: '保持陪伴页打开，说“小忆小忆”可开始一次语音输入，结束后上传转写，文字经您确认再发送。唤醒开启期间会分段录音并上传到当前服务器识别，检测后删除，不加入聊天记录。切换页面、锁屏或开始聊天时关闭。每次最长开启 10 分钟。',
        confirmText: '同意开启', success: result => resolve(result.confirm), fail: () => resolve(false)
      }));
      if (!this.current(version)) return;
      if (!consent) { await this.stop(); return; }
      if (wx.requirePrivacyAuthorize) await new Promise((resolve,reject) => wx.requirePrivacyAuthorize({success:resolve,fail:reject}));
      if (!this.current(version)) return;
      await new Promise((resolve,reject) => wx.authorize({scope:'scope.record',success:resolve,fail:reject}));
      if (!this.current(version)) return;
      this.expires = Date.now() + 10 * 60 * 1000;
      this.capture(version);
    } catch(error) { this.fail(version,error.message || '请允许微信使用麦克风后重试'); }
  }
  capture(version) {
    if (!this.current(version)) return;
    if (Date.now() >= this.expires) { this.stop(); return; }
    try {
      this.ownsCapture = true;
      this.set('starting','正在打开麦克风');
      recorder.start({
        started: () => { if (this.current(version)) this.set('listening','请说“小忆小忆”'); },
        paused() {}, resumed() {},
        failed: message => { this.ownsCapture = false; this.fail(version,message); },
        stopped: result => { this.ownsCapture = false; return this.recognize(result,version); }
      }, {duration:4000});
    } catch(error) { this.ownsCapture = false; this.fail(version,error.message); }
  }
  async recognize(result,version) {
    let path;
    try {
      if (!this.current(version)) return;
      this.set('recognizing','正在识别唤醒词');
      const file = await recorder.inspectRecording(result,{allowDevtoolsWebm:true});
      path = file.path;
      if (!this.current(version)) return;
      const response = await detectWakeWord(file,task => { this.task = task; },() => this.current(version));
      if (!this.current(version)) return;
      this.task = null;
      if (response.detected) {
        await this.stop();
        // 停止等待期间可能发生页面切换，回调由页面再次检查前台状态。
        if (version + 1 === this.version) this.awaken();
      } else this.timer = setTimeout(() => this.capture(version),150);
    } catch(error) { this.fail(version,error.message || '唤醒服务暂不可用'); }
    finally {
      recorder.discardFile(result.tempFilePath);
      if (path !== result.tempFilePath) recorder.discardFile(path);
    }
  }
  fail(version,message) {
    if (!this.current(version)) return;
    this.stop();
    this.set('error',message || '唤醒已停止，请重试');
  }
  stop() {
    ++this.version; this.enabled = false;
    clearTimeout(this.timer);
    this.task?.abort?.(); this.task = null;
    const owns = this.ownsCapture;
    this.ownsCapture = false;
    if (owns) recorder.cancel();
    this.set('off','语音唤醒');
    return owns ? recorder.waitForIdle() : Promise.resolve(true);
  }
}
module.exports = { WakeWordSession };
