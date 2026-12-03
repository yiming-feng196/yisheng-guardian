const visuals = require('../../services/visual-assets');
const { environmentKey } = require('../../config/env');
Component({
  properties: { asset: String, preview: String, mode: { type: String, value: 'aspectFit' }, description: String, decorative: Boolean },
  data: { path: '' },
  observers: { 'asset, preview'() { if (this._active) this.load(); } },
  lifetimes: {
    attached() { this._active = true; this.load(); },
    detached() { this._active = false; this._version = (this._version || 0) + 1; }
  },
  pageLifetimes: {
    show() { this._active = true; this.load(); },
    hide() { this._active = false; this._version = (this._version || 0) + 1; }
  },
  methods: {
    async load() {
      const version = this._version = (this._version || 0) + 1;
      const key = environmentKey(), fallback = this.properties.preview || visuals.preview(this.properties.asset);
      // Keep a valid image while loading a replacement for the same server.
      if (key !== this._key || !this.data.path) this.setData({ path: fallback });
      this._key = key;
      if (!this.properties.asset) return;
      try {
        const file = await visuals.download(this.properties.asset);
        if (this._active && version === this._version && key === environmentKey()) this.setData({ path: file });
      } catch (_) { /* Bundled preview and CSS background remain usable offline. */ }
    },
    imageError() {
      const fallback = this.properties.preview || visuals.preview(this.properties.asset);
      if (fallback && this.data.path !== fallback) this.setData({ path: fallback });
      else this.triggerEvent('error');
    },
    imageLoaded(event) { this.triggerEvent('load', event.detail); }
  }
});
