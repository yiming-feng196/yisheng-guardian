const { getSettings } = require('../config/env');
const { windowInfo } = require('../utils/ui');
// Native tab pages have separate bars. Keep the surface in CSS so page swaps
// never have to transfer a canvas, reset its bitmap, or restart a frame clock.
let navigating = false;
Component({
  data: {
    selected: 0, visualIndex: 0, sliderIndex: 0, hidden: false,
    largeText: false, safeBottom: 0, pressedIndex: -1, dragging: false,
    tabs: [
      { text: '陪伴', icon: 'companion', url: '/pages/companion/index' },
      { text: '观察', icon: 'observation', url: '/pages/observation/index' },
      { text: '记录', icon: 'records', url: '/pages/records/index' },
      { text: '我的', icon: 'profile', url: '/pages/profile/index' }
    ]
  },
  lifetimes: {
    attached() {
      const info = windowInfo();
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : [];
      const route = pages.length && pages[pages.length - 1].route;
      const selected = Math.max(0, this.data.tabs.findIndex(tab => tab.url === '/' + route));
      this.setData({ selected, visualIndex: selected, sliderIndex: selected,
        largeText: getSettings().largeText,
        safeBottom: info.safeArea ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0 });
    },
    ready() { this._measure(); },
    detached() { this._gesture = null; }
  },
  pageLifetimes: {
    hide() { this._gesture = null; },
    resize() { this._measure(); }
  },
  methods: {
    syncPage(patch) {
      const next = Object.assign({}, patch, {
        visualIndex: patch.selected, sliderIndex: patch.selected,
        pressedIndex: -1, dragging: false
      });
      const changed = {};
      Object.keys(next).forEach(key => { if (this.data[key] !== next[key]) changed[key] = next[key]; });
      if (Object.keys(changed).length) this.setData(changed);
    },
    _measure() {
      if (!this.createSelectorQuery) return;
      this.createSelectorQuery().select('.tab-track').boundingClientRect(rect => { this._rect = rect; }).exec();
    },
    onTouchStart(event) {
      if (navigating || !this._rect) return;
      const p = event.touches && event.touches[0];
      if (!p) return;
      this._gesture = { x: p.clientX, index: this.data.selected };
      this.setData({ pressedIndex: Number(event.currentTarget.dataset.index) });
    },
    onTouchMove(event) {
      const p = event.touches && event.touches[0], g = this._gesture;
      if (!g || !p || Math.abs(p.clientX - g.x) < 6 && !this.data.dragging) return;
      const x = Math.max(0, Math.min(3, g.index + (p.clientX - g.x) / (this._rect.width / 4)));
      this.setData({ dragging: true, sliderIndex: x, visualIndex: Math.round(x) });
    },
    onTouchEnd() {
      const dragged = this.data.dragging, index = this.data.visualIndex;
      this._gesture = null;
      this.setData({ pressedIndex: -1, dragging: false });
      if (dragged) { this._ignoreTapUntil = Date.now() + 400; this._navigate(index); }
    },
    onTouchCancel() {
      this._gesture = null;
      this.setData({ pressedIndex: -1, dragging: false, visualIndex: this.data.selected, sliderIndex: this.data.selected });
    },
    switchTab(event) {
      if (Date.now() < (this._ignoreTapUntil || 0)) return;
      this._navigate(Number(event.currentTarget.dataset.index));
    },
    _navigate(index) {
      if (!Number.isInteger(index) || !this.data.tabs[index] || navigating) return;
      this.setData({ visualIndex: index, sliderIndex: index });
      if (index === this.data.selected) return;
      navigating = true;
      wx.switchTab({
        url: this.data.tabs[index].url,
        success: () => this.setData({ selected: index }),
        fail: () => {
          this.setData({ visualIndex: this.data.selected, sliderIndex: this.data.selected });
          wx.showToast({ title: '暂时无法切换页面，请重试', icon: 'none' });
        },
        complete: () => { navigating = false; }
      });
    }
  }
});
