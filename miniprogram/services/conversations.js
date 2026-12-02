const { environmentKey } = require('../config/env');
const { getSession, getClientId } = require('./session');
const { request } = require('./request');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function conversationScope() {
  const session = getSession();
  return environmentKey() + ':' + (session ? 'user:' + session.username : 'anonymous:' + getClientId());
}
function conversationIdentity() {
  return conversationScope() + ':' + (getSession()?.token || 'anonymous');
}
function storageKey() { return 'yisheng.mp.conversation.v1:' + encodeURIComponent(conversationScope()); }
function activeConversation() {
  const id = wx.getStorageSync(storageKey());
  return typeof id === 'string' && UUID.test(id) ? id : '';
}
function selectConversation(id) {
  if (!UUID.test(id)) throw new Error('无效的对话编号');
  wx.setStorageSync(storageKey(), id);
}
function newConversation() { wx.removeStorageSync(storageKey()); }
function conversationPath(id) {
  if (!UUID.test(id)) throw new Error('无效的对话编号');
  return '/assistant/conversations/' + id;
}
function listConversations() {
  return request({ path: '/assistant/conversations', timeout: 15000 }).then((items) => {
    if (!Array.isArray(items)) throw new Error('对话列表格式不正确');
    return items.filter(item => item && UUID.test(item.id)).map(item => ({
      ...item, timeLabel: String(item.updatedAt || '').replace('T', ' ').slice(0, 16)
    }));
  });
}
function loadConversation(id) {
  return request({ path: conversationPath(id), timeout: 15000 }).then((result) => {
    if (result?.conversation?.id !== id || !Array.isArray(result.messages))
      throw new Error('对话内容格式不正确');
    return {
      conversation: result.conversation,
      messages: result.messages.filter(item => ['user', 'assistant'].includes(item.role) &&
        typeof item.content === 'string').map(item => ({
          id: 'saved-' + item.id, role: item.role, content: item.content,
          notice: item.medicalDisclaimer || '', error: item.intent === 'generation_error'
        }))
    };
  });
}
function sendConversation(message) {
  const identity = conversationIdentity();
  const current = activeConversation();
  return request({
    path: '/assistant/conversations/chat', method: 'POST', timeout: 120000,
    data: { message, ...(current ? { conversationId: current } : {}) }
  }).then((result) => {
    if (!UUID.test(result?.conversation?.id) || typeof result?.response?.answer !== 'string' ||
        !result.response.answer.trim()) throw new Error('后端未返回有效的对话回答');
    if (identity === conversationIdentity() && current === activeConversation())
      selectConversation(result.conversation.id);
    return { ...result.response, conversation: result.conversation };
  });
}

module.exports = { conversationScope, conversationIdentity, activeConversation, selectConversation,
  newConversation, listConversations, loadConversation, sendConversation };
