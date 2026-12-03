const { getSettings, environmentKey } = require('../../config/env');
const { getSession } = require('../../services/session');
const { getScreening, cancelScreening, retryScreening, downloadReport, downloadObservationPicture } = require('../../services/api');
const { presentRecord } = require('../../utils/records');
const { discardFile } = require('../../services/recorder');
const terminal = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);
Page({
  data: { loading: true, error: '', task: null, result: null, paragraphs: [], imagePath:'',imageError:'',largeText: false, busy: false, pdfBusy: false, transcriptOpen:false, qualityOpen:false, infoOpen:false, expandedBody:false },
  onLoad(options) { this._id = options.id; this._version = 0; },
  onShow() {
    this._active = true;
    this.clearImage();
    this.setData({largeText:getSettings().largeText});
    this._key = environmentKey(); this._token = getSession()?.token;
    this.setData({task:null,result:null,paragraphs:[],error:'',loading:true});
    this.refresh();
  },
  onHide() { this._active = false; ++this._version; clearTimeout(this._timer); this.clearImage(); },
  onUnload() { this.onHide(); discardFile(this._pdf); },
  onPullDownRefresh() { this.refresh().finally(() => wx.stopPullDownRefresh()); },
  current(version) {
    return this._active && version === this._version && this._key === environmentKey()
      && this._token === getSession()?.token;
  },
  async refresh() {
    clearTimeout(this._timer);
    const version = ++this._version;
    if (!this._token || this._token !== getSession()?.token || this._key !== environmentKey()) {
      this.setData({error:'请重新登录后查看该账号的报告',loading:false,task:null,result:null,paragraphs:[]}); return;
    }
    try {
      const task = await getScreening(this._id);
      if (!this.current(version)) return;
      if (!task || task.taskId !== this._id || typeof task.status !== 'string') throw new Error('观察任务数据不完整');
      const result = task.result || null;
      const statusLabel = presentRecord({status:task.status}).statusLabel;
      const paragraphs = (result?.report||'').split(/\n+/).filter(Boolean).map(s=>s.replace(/^#{1,6}\s*/, '').replace(/\*\*/g,''));
      const summaryText = (paragraphs.find(s=>s.length > 12) || paragraphs[0] || '').replace(/^讲述内容摘要[：:]\s*/, '');
      this.setData({summary:summaryText.slice(0,96)+(summaryText.length>96?'…':''),
        task:{...task,requestedAt:String(task.requestedAt||'').replace('T',' ').slice(0,16),statusLabel,progress:Math.max(0,Math.min(100,Number(task.progress)||0)),
        active:!terminal.has(task.status),canRetry:['FAILED','CANCELLED'].includes(task.status),hasPdf:!!task.links?.pdf},
        result, paragraphs:(result?.report||'').split(/\n+/).filter(Boolean).map(s=>s.replace(/^#{1,6}\s*/, '').replace(/\*\*/g,'')),
        error:'',loading:false});
      this.loadImage(task.links?.image);
      if (!terminal.has(task.status)) this._timer = setTimeout(()=>this.refresh(),5000);
    } catch (error) {
      if (this.current(version)) this.setData({error:error.message,loading:false});
    }
  },
  clearImage() { this._imageVersion=(this._imageVersion||0)+1; discardFile(this._imagePath); this._imagePath=''; this._imageLink=''; this.setData({imagePath:'',imageError:''}); },
  async loadImage(link) {
    if (!link || this._imageLink === link) return;
    this.clearImage(); this._imageLink=link;
    const imageVersion=this._imageVersion;
    try {
      const path=await downloadObservationPicture(link.replace(/^\//,''));
      if (!this._active || this._key !== environmentKey() || this._token !== getSession()?.token || imageVersion !== this._imageVersion) {
        discardFile(path);
        if (imageVersion === this._imageVersion) this._imageLink='';
        return;
      }
      this._imagePath=path; this.setData({imagePath:path});
    } catch(error) {
      if (this._active && this._key === environmentKey() && this._token === getSession()?.token && imageVersion === this._imageVersion) { this._imageLink=''; this.setData({imageError:'图片暂时无法读取，请刷新重试'}); }
    }
  },
  toggleTranscript() { this.setData({transcriptOpen:!this.data.transcriptOpen}); },
  toggleQuality() { this.setData({qualityOpen:!this.data.qualityOpen}); },
  toggleInfo() { this.setData({infoOpen:!this.data.infoOpen}); },
  toggleBody() { this.setData({expandedBody:!this.data.expandedBody}); },
  cancelTask() { this.changeTask(false); },
  retryTask() { this.changeTask(true); },
  async changeTask(retry) {
    if (this.data.busy) return;
    const confirmed = await new Promise(resolve=>wx.showModal({title:retry?'重新分析？':'取消本次分析？',
      content:retry?'使用该任务的原始录音重新进行观察分析。':'已上传录音会保留，可在记录页查阅。',
      success:r=>resolve(r.confirm),fail:()=>resolve(false)}));
    if (!confirmed || !this.current(this._version)) return;
    const version = this._version;
    this.setData({busy:true});
    try {
      await (retry ? retryScreening(this._id) : cancelScreening(this._id));
      if (this.current(version)) await this.refresh();
    } catch(error) { if(this.current(version)) this.setData({error:error.message}); }
    finally { this.setData({busy:false}); }
  },
  async openPdf() {
    if (this.data.pdfBusy || !this.data.task?.hasPdf) return;
    const version = this._version;
    this.setData({pdfBusy:true,error:''});
    try {
      const path = await downloadReport(this.data.task);
      if (!this.current(version)) { discardFile(path); return; }
      discardFile(this._pdf); this._pdf = path;
      await new Promise((resolve,reject)=>wx.openDocument({filePath:path,fileType:'pdf',showMenu:true,success:resolve,fail:reject}));
    } catch(error) { if(this.current(version)) this.setData({error:error.message||'无法打开 PDF，请重试'}); }
    finally { this.setData({pdfBusy:false}); }
  }
});
