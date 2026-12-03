// 本机集成验证：使用测试账号、三张预置任务图和测试音频文件。
// 不读取个人相册、不使用真实麦克风；结束时还原小程序设置并删除测试录音。
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const automator=require('miniprogram-automator');
const base=process.env.QA_BACKEND||'http://127.0.0.1:8080';
const out=path.resolve(process.env.UI_QA_OUTPUT||'.runtime/preset-pictures-wake');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
fs.mkdirSync(out,{recursive:true});
async function call(url,data,token,method) {
  const response=await fetch(base+url,{method:method||(data?'POST':'GET'),headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(120000)});
  if(!response.ok) throw Error(url+' HTTP '+response.status);
  if(response.status===204) return;
  if((response.headers.get('content-type')||'').includes('audio')) return Buffer.from(await response.arrayBuffer());
  const body=await response.text(); try{return JSON.parse(body)}catch{return body}
}
async function upload(url,bytes,name,token) {
  const data=new FormData();data.append('file',new Blob([bytes]),name);
  const response=await fetch(base+url,{method:'POST',headers:token?{Authorization:'Bearer '+token}:{},body:data,signal:AbortSignal.timeout(120000)});
  if(!response.ok) throw Error(url+' HTTP '+response.status);
  return response.json();
}
async function waitFor(mp,test) {
  for(let n=0;n<120;n++) {const data=await mp.evaluate(()=>getCurrentPages().slice(-1)[0].data);if(test(data))return data;await delay(500)}
  throw Error('Native state timeout');
}
async function user(suffix) {
  const username='体验账号'+suffix+Date.now().toString().slice(-7),password=require('node:crypto').randomUUID();
  await call('/user/register',{username,password});
  return {username,token:await call('/user/login',{username,password})};
}
(async()=>{
  const result={runtime:'WeChat DevTools native simulator',clientVersion:'1.0',manualVersion:'V1.0',presetPictures:3,physicalMicrophoneTested:false,checks:[],errors:[]};
  const wakeAudio=await call('/assistant/voice/synthesize',{text:'小忆，小忆。'});
  assert.equal((await upload('/assistant/speech/wake',wakeAudio,'wake.mp3')).detected,true);
  const otherAudio=await call('/assistant/voice/synthesize',{text:'今天下午天气不错，我们去公园散步。'});
  assert.equal((await upload('/assistant/speech/wake',otherAudio,'other.mp3')).detected,false);
  result.checks.push('Real TTS audio: repeated name detected; unrelated speech rejected');
  const speech=await call('/assistant/voice/synthesize',{text:'图片里有一个孩子和几位大人，他们站在河边。大象站在船上，孩子想出了用石头称大象重量的办法。远处还有山和树，大家在听孩子介绍自己的办法。'});
  const mp3=path.join(out,'speech.mp3'),wav=path.join(out,'speech.wav'); fs.writeFileSync(mp3,speech);
  execFileSync(process.env.QA_PYTHON||'.runtime/voice-venv/Scripts/python.exe',['-c',
    "import av,wave,sys; source=av.open(sys.argv[1]); resampler=av.AudioResampler(format='s16',layout='mono',rate=16000); out=wave.open(sys.argv[2],'wb'); out.setparams((1,2,16000,0,'NONE','')); [out.writeframes(frame.to_ndarray().tobytes()) for chunk in source.decode(audio=0) for frame in resampler.resample(chunk)]; [out.writeframes(frame.to_ndarray().tobytes()) for frame in resampler.resample(None)]; out.close(); source.close()",mp3,wav]);
  const account=await user('A'),other=await user('B');
  const snapshotPath=path.join(out,'private-snapshot.json');
  if(fs.existsSync(snapshotPath))throw Error('Restore previous private snapshot first');
  const mp=await automator.connect({wsEndpoint:process.env.WECHAT_AUTO_ENDPOINT||'ws://127.0.0.1:9420'});
  mp.on('exception',e=>result.errors.push(e.message||String(e)));
  const snapshot=await mp.evaluate(()=>({items:wx.getStorageInfoSync().keys.filter(k=>k.startsWith('yisheng.mp.')).map(k=>[k,wx.getStorageSync(k)]),chat:getApp().globalData.chat}));
  fs.writeFileSync(snapshotPath,JSON.stringify(snapshot));
  let uploaded,task,files=[];
  const shot=async name=>{await delay(450);await mp.screenshot({path:path.join(out,name+'.png')})};
  try {
    await mp.evaluate(({base,account})=>{wx.setStorageSync('yisheng.mp.settings.v1',{mode:'live',apiBaseUrl:base,largeText:false});wx.setStorageSync('yisheng.mp.session.v1:'+encodeURIComponent(base),account);wx.setStorageSync('yisheng.mp.autoRead.v1',false);getApp().globalData.chat=null},{base,account});
    await mp.reLaunch('/pages/companion/index');await waitFor(mp,d=>d.connection==='connected');
    await shot('companion-wake-bubble');
    const fixture=await mp.evaluate(({audio})=>{
      const fs=wx.getFileSystemManager(),audioPath=wx.env.USER_DATA_PATH+'/qa-speech.wav';
      fs.writeFileSync(audioPath,wx.base64ToArrayBuffer(audio));return {audioPath};
    },{audio:fs.readFileSync(wav).toString('base64')});
    files=[fixture.audioPath];
    let page=await mp.reLaunch('/pages/observation/index');
    await waitFor(mp,d=>d.signedIn===true);
    await mp.evaluate(()=>{const p=getCurrentPages().slice(-1)[0];p.setData({consent:true});p.nextStep()});
    await waitFor(mp,d=>d.pictureOptions.every(item=>!!item.src&&!item.loading));
    const choices=await page.$$('.picture-option');assert.equal(choices.length,3);await choices[1].tap();
    await waitFor(mp,d=>d.selectedImageName==='test1.jpg');
    await mp.callWxMethod('pageScrollTo',{scrollTop:150,duration:0});
    await shot('observation-selected-image');
    await mp.evaluate(result=>{const p=getCurrentPages().slice(-1)[0];return p.finishRecording(result,p._attempt)},{tempFilePath:fixture.audioPath,fileSize:fs.statSync(wav).size});
    await waitFor(mp,d=>d.phase==='ready');await mp.evaluate(()=>getCurrentPages().slice(-1)[0].submitRecording());
    const stored=await waitFor(mp,d=>d.phase==='uploaded'||d.phase==='failed'||d.phase==='uncertain');
    assert.equal(stored.phase,'uploaded',stored.error);
    uploaded=(await call('/audio/my',null,account.token))[0];assert.equal(uploaded.imageName,'test1.jpg');
    const imageUrl='/test1.jpg';
    for(const name of ['test.jpg','test1.jpg','test2.jpg'])assert.equal((await fetch(base+'/'+name)).status,200);
    result.checks.push('All three provided pictures loaded; second picture selected by native tap; uploaded recording retains test1.jpg');
    task=await call('/api/v1/audios/'+uploaded.id+'/screenings',{},account.token);
    for(let i=0;i<90;i++){task=await call('/api/v1/screenings/'+task.taskId,null,account.token);if(['COMPLETED','FAILED','CANCELLED'].includes(task.status))break;await delay(2000)}
    assert.equal(task.status,'COMPLETED',task.errorMessage);assert.equal(task.links.image,imageUrl);
    assert.equal((await fetch(base+'/api/v1/screenings/'+task.taskId,{headers:{Authorization:'Bearer '+other.token}})).status,404);
    await mp.navigateTo('/pages/report/index?id='+task.taskId);
    await waitFor(mp,d=>!!d.imagePath&&!!d.result);await shot('report-selected-image');
    result.checks.push('Completed observation report shows the selected provided picture; other account cannot access the report');
    page=await mp.reLaunch('/pages/profile/index');assert.equal(await page.data('version'),'1.0');
    await shot('profile-version-1.0');await mp.evaluate(()=>getCurrentPages().slice(-1)[0].showAbout());await shot('about-version-1.0');
    result.checks.push('Client profile and About display 1.0');
    assert.deepEqual(result.errors,[]);
  } finally {
    await mp.evaluate(({snapshot,files})=>{wx.getStorageInfoSync().keys.filter(k=>k.startsWith('yisheng.mp.')).forEach(k=>wx.removeStorageSync(k));snapshot.items.forEach(([k,v])=>wx.setStorageSync(k,v));getApp().globalData.chat=snapshot.chat;files.forEach(filePath=>wx.getFileSystemManager().unlink({filePath,fail(){}}))},{snapshot,files});
    fs.unlinkSync(snapshotPath);await mp.reLaunch('/pages/companion/index');await mp.disconnect();
    if(task&&!['COMPLETED','FAILED','CANCELLED'].includes(task.status))await call('/api/v1/screenings/'+task.taskId,null,account.token,'DELETE');
    if(uploaded){for(let n=0;n<20;n++){try{await call('/audio/'+uploaded.filePath,null,account.token,'DELETE');break}catch(error){if(n===19)throw error;await delay(1000)}}}
  }
  result.checkedAt=new Date().toISOString();fs.writeFileSync(path.join(out,'verification.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
})().catch(error=>{console.error(error.message);process.exitCode=1});
