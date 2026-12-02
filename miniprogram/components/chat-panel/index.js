Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    voiceState: String,
    voiceLabel: String,
    voiceSeconds: Number,
    autoRead: { type: Boolean, value: true },
    speakingId: String,
    expanded: Boolean,
    messages: Array,
    value: String,
    sending: Boolean,
    restoring: Boolean,
    conversationError: String,
    historyOpen: Boolean,
    conversations: Array,
    historyLoading: Boolean,
    historyError: String,
    scrollTarget: String,
    mode: String
  },
  data: { sendDisabled: true },
  observers: {
    'sending, value, voiceState, restoring, conversationError, historyOpen'(sending, value, voiceState, restoring, error, historyOpen) {
      const voiceBusy = !['idle', 'playing', 'synthesizing', 'paused'].includes(voiceState);
      const sendDisabled = !!(sending || !value || voiceBusy || restoring || error || historyOpen);
      if (sendDisabled !== this.data.sendDisabled) this.setData({ sendDisabled });
    }
  },
  methods: {
    newConversation() { this.triggerEvent('newconversation'); },
    history() { this.triggerEvent('history'); },
    closeHistory() { this.triggerEvent('closehistory'); },
    chooseConversation(event) { this.triggerEvent('chooseconversation', { id: event.currentTarget.dataset.id }); },
    retryConversation() { this.triggerEvent('retryconversation'); },
    autoReadChange(event) {
      this.triggerEvent('autoread', { value: event.detail.value });
    },
    voice() {
      this.triggerEvent('voice');
    },
    speak(event) {
      this.triggerEvent('speak', { id: event.currentTarget.dataset.id });
    },
    toggle() {
      this.triggerEvent(this.properties.expanded ? 'collapse' : 'expand');
    },
    input(event) {
      this.triggerEvent('input', { value: event.detail.value });
    },
    focus(event) {
      this.triggerEvent('focus', event.detail);
    },
    blur(event) {
      this.triggerEvent('blur', event.detail);
    },
    keyboard(event) {
      this.triggerEvent('keyboard', event.detail);
    },
    toggleSpeechPlayback() { this.triggerEvent('speechplayback'); },
    cancelVoice() { this.triggerEvent('cancelvoice'); },
    send() {
      this.triggerEvent('send');
    }
  }
});
