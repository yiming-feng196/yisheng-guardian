const { VoiceSession } = require('../../services/voice');
const { WakeWordSession } = require('../../services/wake-word');
const { getSettings, environmentKey } = require('../../config/env');
const { chat, getBackendStatus } = require('../../services/api');
const { syncTab, windowInfo, keyboardInset } = require('../../utils/ui');
const { getAutoRead, saveAutoRead } = require('../../config/voice');
const { conversationIdentity, activeConversation, selectConversation, newConversation,
  listConversations, loadConversation } = require('../../services/conversations');

function greeting() {
  return [{ id: 'greeting', role: 'assistant',
    content: '今天想聊些什么？可以聊聊生活、心情，也可以从一个小故事开始。' }];
}

Page({
  data: {
    voiceState: 'idle',
    wakeState: 'off', wakeLabel: '语音唤醒',
    voiceLabel: '',
    voiceSeconds: 0,
    autoRead: true,
    speakingId: '',
    mode: 'live',
    largeText: false,
    input: '',
    messages: [],
    sending: false,
    restoring: false,
    conversationError: '',
    historyOpen: false,
    conversations: [],
    historyError: '',
    historyLoading: false,
    scrollTarget: '',
    chatOpen: false,
    chatWasOpened: false,
    inputFocused: false,
    connection: 'checking',
    connectionLabel: '连接中',
    modelConfigured: null,
    navSpace: 82,
    keyboardHeight: 0,
    keyboardInset: 0,
    pageActive: true,
    replyPresented: false
  },
  onShow() {
    if (!this._voice)
      this._voice = new VoiceSession((patch) => {
        this.setData(
          patch.voiceState === 'idle' ? Object.assign({ speakingId: '' }, patch) : patch
        );
      });
    const config = getSettings();
    if (!this._wake) this._wake = new WakeWordSession(patch => this.setData(patch), () => {
      if (!this.data.pageActive || this._environment !== conversationIdentity()) return;
      wx.vibrateShort?.({type:'light',fail() {}});
      this._voice.recordingExplained = true;
      this.onVoice();
    });
    const key = conversationIdentity();
    const patch = { mode: config.mode, largeText: config.largeText, pageActive: true, autoRead: getAutoRead() };
    if (key !== this._environment) {
      this._voice.cancel();
      this._wake.stop();
      this._environment = key;
      this._restoreId = '';
      this._requestId = (this._requestId || 0) + 1;
      const cached = getApp().globalData.chat;
      const messages =
        cached && cached.key === key
          ? cached.messages
          : greeting();
      Object.assign(patch, {
        messages,
        input: '',
        sending: false,
        restoring: false,
        conversationError: '',
        historyOpen: false,
        conversations: [],
        scrollTarget: '',
        chatOpen: false,
        chatWasOpened: false,
        inputFocused: false
      });
    }
    this._baselineHeight = windowInfo().windowHeight;
    if (Object.keys(patch).some((key) => this.data[key] !== patch[key])) this.setData(patch);
    syncTab(this, 0);
    if (wx.onKeyboardHeightChange && wx.offKeyboardHeightChange && !this._keyboardListener) {
      this._keyboardListener = (detail) => this.onKeyboardHeight({ detail });
      wx.onKeyboardHeightChange(this._keyboardListener);
    }
    this.refreshConnection();
    if (config.mode === 'live' && activeConversation() &&
        (!getApp().globalData.chat || getApp().globalData.chat.key !== key))
      this.restoreConversation(activeConversation());
  },
  onHide() {
    this._wake?.stop();
    this._autoReadGeneration = (this._autoReadGeneration || 0) + 1;
    this.stopKeyboardListener();
    if (this._voice) this._voice.cancel();
    this.setData({ pageActive: false });
    this.dismissKeyboard();
  },
  onResize(event) {
    if (!this.data.pageActive) return;
    const height = (event && event.size && event.size.windowHeight) || windowInfo().windowHeight;
    if (!this.data.inputFocused) this._baselineHeight = height;
    this.updateKeyboard(this.data.keyboardHeight, height);
  },
  onKeyboardHeight({ detail }) {
    if (!this.data.pageActive || !this.data.inputFocused) return;
    const height = Math.max(0, Number(detail.height) || 0);
    if (!height && this.data.keyboardHeight) {
      this.dismissKeyboard(false);
      return;
    }
    this.updateKeyboard(height, windowInfo().windowHeight);
  },
  updateKeyboard(height, windowHeight, focused = this.data.inputFocused) {
    const inset = keyboardInset(height, this._baselineHeight || windowHeight, windowHeight);
    const wasOpen = this.data.keyboardHeight > 0;
    if (height !== this.data.keyboardHeight || inset !== this.data.keyboardInset ||
        focused !== this.data.inputFocused) {
      this.setData({ keyboardHeight: height, keyboardInset: inset, inputFocused: focused });
    }
    if (wasOpen !== (height > 0)) syncTab(this, 0, height > 0);
  },
  dismissKeyboard(hideNative = true) {
    const wasFocused = this.data.inputFocused;
    this.updateKeyboard(0, windowInfo().windowHeight, false);
    if (hideNative && wasFocused && wx.hideKeyboard) wx.hideKeyboard();
  },
  stopKeyboardListener() {
    if (!this._keyboardListener) return;
    wx.offKeyboardHeightChange(this._keyboardListener);
    this._keyboardListener = null;
  },
  openObservation() {
    wx.switchTab({ url: '/pages/observation/index' });
  },
  onUnload() {
    this._wake?.stop();
    this.stopKeyboardListener();
    if (this._voice) this._voice.cancel();
    this._requestId = (this._requestId || 0) + 1;
    this._connectionVersion = (this._connectionVersion || 0) + 1;
    this._historyVersion = (this._historyVersion || 0) + 1;
  },
  async restoreConversation(id) {
    this._wake?.stop();
    if (this.data.sending) return;
    this._restoreId = id;
    const identity = conversationIdentity();
    const version = this._requestId = (this._requestId || 0) + 1;
    this._voice?.cancel();
    this.setData({ restoring: true, conversationError: '', historyOpen: false, messages: [] });
    try {
      const detail = await loadConversation(id);
      if (identity !== conversationIdentity() || version !== this._requestId) return;
      selectConversation(id);
      const messages = detail.messages.length ? detail.messages : greeting();
      this.setData({ messages, input: '', scrollTarget: messages[messages.length - 1].id });
      getApp().globalData.chat = { key: identity, messages };
      if (detail.conversation.generating)
        this.setData({ conversationError: '上一条消息仍在生成，请稍后点击“重新读取”。' });
    } catch (error) {
      if (identity === conversationIdentity() && version === this._requestId)
        this.setData({ conversationError: '无法读取对话：' + error.message });
    } finally {
      if (identity === conversationIdentity() && version === this._requestId)
        this.setData({ restoring: false });
    }
  },
  retryConversation() {
    if (this._restoreId || activeConversation()) return this.restoreConversation(this._restoreId || activeConversation());
    return this.showConversations();
  },
  startNewConversation() {
    this._wake?.stop();
    if (this.data.sending || this.data.restoring) return;
    const reset = () => {
      this._requestId = (this._requestId || 0) + 1;
      this._voice?.cancel();
      newConversation();
      this._restoreId = '';
      const messages = greeting();
      this.setData({ messages, input: '', conversationError: '', historyOpen: false,
        scrollTarget: '', chatOpen: true, chatWasOpened: true, replyPresented: false });
      getApp().globalData.chat = { key: conversationIdentity(), messages };
    };
    if (this.data.input.trim()) {
      wx.showModal({ title: '开始新对话', content: '当前未发送的内容将清空，已有对话会保留在历史中。',
        success: result => { if (result.confirm) reset(); } });
    } else reset();
  },
  async showConversations() {
    this._wake?.stop();
    if (this.data.sending || this.data.restoring) return;
    this._voice?.cancel();
    this.dismissKeyboard();
    const identity = conversationIdentity();
    const version = this._historyVersion = (this._historyVersion || 0) + 1;
    this.setData({ historyOpen: true, chatOpen: true, historyLoading: true, historyError: '', conversations: [] });
    try {
      const conversations = await listConversations();
      if (identity === conversationIdentity() && version === this._historyVersion)
        this.setData({ conversations });
    } catch (error) {
      if (identity === conversationIdentity() && version === this._historyVersion)
        this.setData({ historyError: error.message });
    } finally {
      if (identity === conversationIdentity() && version === this._historyVersion)
        this.setData({ historyLoading: false });
    }
  },
  closeHistory() {
    this._historyVersion = (this._historyVersion || 0) + 1;
    this.setData({ historyOpen: false, historyLoading: false });
  },
  chooseConversation(event) {
    const id = event.detail.id;
    if (this.data.conversations.some(item => item.id === id)) return this.restoreConversation(id);
  },
  async refreshConnection(force = false) {
    const key = environmentKey();
    if (this._connectionCheck && this._connectionCheck.key === key) return this._connectionCheck.promise;
    if (!force && this._connectionKey === key && this._connectionResult && this._connectionResult.key === key &&
        Date.now() < this._connectionResult.expires) return;
    const version = (this._connectionVersion || 0) + 1;
    this._connectionVersion = version;
    if (this.data.mode !== 'live') {
      this._connectionResult = null;
      this._connectionKey = null;
      this._connectionCheck = null;
      if (this.data.connection !== 'demo')
        this.setData({ connection: 'demo', connectionLabel: '演示模式', modelConfigured: null });
      return;
    }
    if (force || this._connectionKey !== key) {
      this._connectionKey = key;
      this.setData({ connection: 'checking', connectionLabel: '连接中', modelConfigured: null });
    }
    const promise = this.checkConnection(key, version);
    this._connectionCheck = { key, promise };
    try {
      await promise;
    } finally {
      if (this._connectionCheck && this._connectionCheck.promise === promise) this._connectionCheck = null;
    }
  },
  async checkConnection(key, version) {
    try {
      const result = await getBackendStatus();
      if (version !== this._connectionVersion || key !== environmentKey()) return;
      this._connectionResult = { key, expires: Date.now() + 30000 };
      const patch = {
        connection: 'connected',
        connectionLabel: result.modelConfigured ? '服务已连接' : '知识库已连接',
        modelConfigured: result.modelConfigured
      };
      if (
        !result.modelConfigured &&
        this.data.messages.length === 1 &&
        this.data.messages[0].id === 'greeting'
      ) {
        patch.messages = [{
          id: 'greeting',
          role: 'assistant',
          content: '本机后端已连接。当前可查询认知健康知识；自由聊天需要在后端配置模型服务。'
        }];
      }
      this.setData(patch);
    } catch (_) {
      if (version === this._connectionVersion && key === environmentKey()) {
        this._connectionResult = { key, expires: Date.now() + 5000 };
        this.setData({ connection: 'unavailable', connectionLabel: '未连接', modelConfigured: null });
      }
    }
  },
  retryConnection() {
    return this.refreshConnection(true);
  },
  connectionAction() {
    if (this.data.connection === 'unavailable') return this.retryConnection();
    this.openProfile();
  },
  onInput(event) {
    this.setData({ input: event.detail.value });
  },
  openChat() {
    this.setData({ chatOpen: true, chatWasOpened: true });
  },
  closeChat() {
    this._voice?.cancel();
    this._autoReadGeneration = (this._autoReadGeneration || 0) + 1;
    this.dismissKeyboard();
    this.setData({ chatOpen: false });
  },
  onInputFocus(event) {
    this._wake?.stop();
    if (!this.data.pageActive) return;
    if (!this.data.inputFocused)
      this.setData({ chatOpen: true, chatWasOpened: true, inputFocused: true, replyPresented: false });
    const height = event && event.detail && event.detail.height;
    if (height > 0) this.onKeyboardHeight({ detail: { height } });
  },
  onInputBlur() {
    this.dismissKeyboard(false);
  },
  openProfile() {
    wx.switchTab({ url: '/pages/profile/index' });
  },
  onQuickTopic(event) {
    if (this.data.sending || this.data.restoring || this.data.conversationError) { this.openChat(); return; }
    this.setData({ input: event.currentTarget.dataset.message });
    this.sendMessage();
  },
  async toggleWake() {
    if (this._wake?.enabled) { this._wake.stop(); return; }
    if (!this.data.pageActive || this.data.sending || this.data.restoring || this.data.voiceState !== 'idle') return;
    try {
      this._voice.config();
      if (this.data.connection !== 'connected') throw new Error('请先连接服务器再开启语音唤醒');
      await this._wake.start();
    } catch(error) { wx.showToast({title:error.message,icon:'none'}); }
  },
  async onVoice() {
    if (this._wake?.enabled) {
      if (!await this._wake.stop() || !this.data.pageActive) return;
    }
    if (this.data.sending || this.data.restoring || this.data.historyOpen || this.data.conversationError) return;
    if (this.data.voiceState === 'recording') {
      this._voice.stopRecording();
      return;
    }
    if (this.data.voiceState !== 'idle') {
      this._voice.cancel();
      return;
    }
    this.openChat();
    this.dismissKeyboard();
    this._voice
      .start((text) => {
        const draft = [this.data.input.trim(), text].filter(Boolean).join(' ');
        if (draft.length > 500) {
          wx.showToast({
            title: '合并后超过 500 字，请先发送当前内容',
            icon: 'none'
          });
          return;
        }
        this.setData({ input: draft, chatOpen: true });
      })
      .catch((error) => wx.showToast({ title: error.message, icon: 'none' }));
  },
  cancelVoice() { this._voice?.cancel(); },
  toggleSpeechPlayback() { this._voice?.togglePlayback(); },
  onSpeak(event) {
    if (this.data.sending) return;
    const message = this.data.messages.find((item) => item.id === event.detail.id);
    if (!message || message.id === 'greeting' || message.role !== 'assistant' || message.error) return;
    if (
      this.data.speakingId === message.id &&
      ['synthesizing', 'playing', 'paused'].includes(this.data.voiceState)
    ) {
      this._voice.cancel();
      return;
    }
    if (!['idle', 'synthesizing', 'playing', 'paused'].includes(this.data.voiceState)) return;
    this.readReply(message);
  },
  onAutoReadChange(event) {
    const autoRead = event.detail.value === true;
    saveAutoRead(autoRead);
    this.setData({ autoRead });
    if (!autoRead && this._voice && ['synthesizing', 'playing', 'paused'].includes(this.data.voiceState))
      this._voice.cancel();
  },
  readReply(message) {
    this._wake?.stop();
    if (!this._voice || !this.data.pageActive) return;
    const pending = this._voice.speak(message.content).catch((error) => {
      this.setData({ speakingId: '' });
      wx.showToast({ title: error.message, icon: 'none' });
    });
    if (this._voice.state === 'synthesizing' || this._voice.state === 'playing')
      this.setData({ speakingId: message.id });
    return pending;
  },
  async sendMessage() {
    if (this.data.sending || this.data.restoring || this.data.historyOpen || this.data.conversationError) return;
    if (
      this.data.voiceState &&
      !['idle', 'synthesizing', 'playing', 'paused'].includes(this.data.voiceState)
    ) {
      wx.showToast({ title: '请先结束语音操作', icon: 'none' });
      return;
    }
    const value = this.data.input.trim();
    if (!value || this.data.sending) return;
    this._wake?.stop();
    if (value.length > 500) {
      wx.showToast({ title: '最多输入 500 字', icon: 'none' });
      return;
    }
    this.dismissKeyboard();
    if (this._voice && ['synthesizing', 'playing', 'paused'].includes(this.data.voiceState))
      this._voice.cancel();
    const key = conversationIdentity();
    const requestId = (this._requestId || 0) + 1;
    this._requestId = requestId;
    const id = 'message-' + Date.now() + '-' + requestId;
    const messages = this.data.messages.concat({ id, role: 'user', content: value }).slice(-39);
    this.setData({
      messages,
      input: '',
      sending: true,
      scrollTarget: id,
      chatOpen: true,
      chatWasOpened: true,
      replyPresented: false
    });
    const autoReadGeneration = this._autoReadGeneration;
    let replyToRead;
    try {
      const result = await chat(value);
      if (requestId !== this._requestId || key !== conversationIdentity()) return;
      this._restoreId = result.conversation?.id || '';
      const replyId = id + '-reply';
      const next = messages.concat({
        id: replyId,
        role: 'assistant',
        content: result.answer,
        notice: result.medicalDisclaimer || ''
      });
      this._connectionVersion = (this._connectionVersion || 0) + 1;
      this.setData({
        messages: next,
        scrollTarget: replyId,
        replyPresented: true,
        connection: this.data.mode === 'demo' ? 'demo' : 'connected',
        connectionLabel:
          this.data.mode === 'demo'
            ? '演示模式'
            : this.data.modelConfigured === false
              ? '知识库已连接'
              : '服务已连接'
      });
      getApp().globalData.chat = { key, messages: next };
      replyToRead = next[next.length - 1];
    } catch (error) {
      if (requestId !== this._requestId || key !== conversationIdentity()) return;
      this.setData({
        messages: messages.concat({
          id: id + '-error',
          role: 'assistant',
          error: true,
          content: error.message
        }),
        input: value,
        conversationError: this.data.mode === 'live' ? '发送未确认，请重新读取或从历史对话查看结果。' : '',
        scrollTarget: id + '-error'
      });
    } finally {
      if (requestId === this._requestId && key === conversationIdentity())
        this.setData({ sending: false });
    }
    if (
      replyToRead &&
      autoReadGeneration === this._autoReadGeneration &&
      requestId === this._requestId &&
      key === conversationIdentity() &&
      this.data.mode === 'live' &&
      this.data.autoRead &&
      this.data.pageActive &&
      this.data.chatOpen &&
      this.data.voiceState === 'idle'
    )
      this.readReply(replyToRead);
  }
});
