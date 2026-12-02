const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const liquid = require('../custom-tab-bar/liquid');

function harness() {
  let definition, route = 'pages/companion/index', now = 1000;
  const requests = [], toasts = [];
  const info = { screenHeight: 844, safeArea: { bottom: 810 } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../custom-tab-bar/index.js'), 'utf8'), {
    require(name) {
      if (name === '../config/env') return { getSettings: () => ({largeText:false}) };
      if (name === '../utils/ui') return { windowInfo: () => info };
      throw Error('Unexpected dependency: ' + name);
    },
    Component(value) { definition = value; },
    getCurrentPages: () => [{route}],
    Date: { now: () => now },
    setTimeout() { assert.fail('CSS navigation must not start a timer'); },
    wx: { switchTab: request => requests.push(request), showToast: value => toasts.push(value.title) }
  });
  const routes=['companion','observation','records','profile'];
  function bar(selected=0) {
    route='pages/'+routes[selected]+'/index';
    const patches=[], geometry={rect:{left:16,width:360,height:58},queries:0};
    const instance=Object.assign({
      data:JSON.parse(JSON.stringify(definition.data)),
      setData(patch) {Object.assign(this.data,patch);patches.push(patch);},
      createSelectorQuery() {
        geometry.queries++;
        let callback;
        const query={select:()=>query,boundingClientRect(fn){callback=fn;return query;},exec(){callback(geometry.rect);}};
        return query;
      }
    },definition.methods);
    definition.lifetimes.attached.call(instance);
    definition.lifetimes.ready.call(instance);
    return Object.assign(instance,{patches,geometry});
  }
  function touch(x,index=0) {return {touches:[{clientX:x}],currentTarget:{dataset:{index}}};}
  return {bar,touch,requests,toasts,definition,elapse(ms){now+=ms;}};
}

test('liquid stretches into a continuous neck and converges to one capsule', () => {
  const m = liquid.createMotion(0);
  m.x = 3;
  m.target = 3;
  const points = liquid.contour(m, 360, 58),
    top = points.slice(0, points.length / 2 + 1);
  assert(points.every((p) => p.every(Number.isFinite)));
  assert(points.every((p) => p[0] >= 0 && p[0] <= 360 && p[1] >= 0 && p[1] <= 58));
  const middle = top.reduce((a, b) => (Math.abs(a[0] - 180) < Math.abs(b[0] - 180) ? a : b));
  assert(middle[1] > 18 && middle[1] < 29, 'narrow but nonzero center connection');
  for (let i = 0; i < 150; i++) liquid.advance(m, 0.016, false);
  assert.equal(m.x, 3);
  assert.equal(m.tail, 3);
  assert.equal(liquid.advance(m, 0.016, false), false);
});

test('springs can reverse from their current position and stay finite after a long frame', () => {
  const m = liquid.createMotion(0);
  m.target = 3;
  for (let i = 0; i < 6; i++) liquid.advance(m, 0.016, false);
  const before = m.x;
  m.target = 0;
  assert.equal(m.x, before);
  liquid.advance(m, 50, false);
  assert(Number.isFinite(m.x));
  for (let i = 0; i < 150; i++) liquid.advance(m, 0.016, false);
  assert.equal(m.x, 0);
  assert.equal(m.tail, 0);
  assert(liquid.rubberband(-10) > -0.24);
  assert(liquid.rubberband(10) < 3.24);
});

test('drag previews selection and navigates once on release without a duplicate tap', () => {
  const h=harness(), b=h.bar();
  b.onTouchStart(h.touch(61));b.onTouchMove(h.touch(331));
  assert.equal(h.requests.length,0);assert.equal(b.data.selected,0);
  assert.equal(b.data.visualIndex,3);
  b.onTouchEnd();
  assert.equal(h.requests.length,1);assert.equal(h.requests[0].url,'/pages/profile/index');
  b.switchTab({currentTarget:{dataset:{index:3}}});
  assert.equal(h.requests.length,1);
  h.requests[0].success();h.requests[0].complete();
  assert.equal(b.data.selected,3);
  assert.equal(b.data.dragging,false);
});

test('separate native tab instances share one pending navigation lock', () => {
  const h=harness(), first=h.bar(), second=h.bar(1);
  first.switchTab({currentTarget:{dataset:{index:3}}});
  second.switchTab({currentTarget:{dataset:{index:2}}});
  assert.equal(h.requests.length,1);
  assert.equal(first.data.selected,0);
  h.requests[0].success();h.requests[0].complete();
  const destination=h.bar(3);
  assert.equal(destination.data.selected,3);
  destination.switchTab({currentTarget:{dataset:{index:2}}});
  assert.equal(h.requests.length,2);
  h.requests[1].success();h.requests[1].complete();
  assert.equal(destination.data.selected,2);
});

test('cancelled drag and failed native navigation restore the committed selection', () => {
  const h=harness(), b=h.bar();
  b.onTouchStart(h.touch(61));b.onTouchMove(h.touch(241));b.onTouchCancel();
  assert.equal(h.requests.length,0);assert.equal(b.data.visualIndex,0);
  assert.equal(b.data.sliderIndex,0);assert.equal(b.data.pressedIndex,-1);
  b.switchTab({currentTarget:{dataset:{index:2}}});
  h.requests[0].fail();h.requests[0].complete();
  assert.equal(b.data.selected,0);assert.equal(b.data.visualIndex,0);
  assert.equal(b.data.sliderIndex,0);assert.equal(h.toasts.length,1);
  b.switchTab({currentTarget:{dataset:{index:1}}});
  assert.equal(h.requests.length,2);
});

test('same-tab taps and invalid targets never start native navigation', () => {
  const h=harness(), b=h.bar(2);
  for (const index of [2,-1,4,1.5,'bad']) b.switchTab({currentTarget:{dataset:{index}}});
  assert.equal(h.requests.length,0);assert.equal(b.data.selected,2);
  assert.equal(b.data.visualIndex,2);
});

test('cached tab shows avoid redundant layout queries and state updates', () => {
  const h=harness(), b=h.bar();
  const count=b.patches.length, queries=b.geometry.queries;
  for(let i=0;i<30;i++) b.syncPage({selected:0,hidden:false,largeText:false,safeBottom:34});
  assert.equal(b.patches.length,count);assert.equal(b.geometry.queries,queries);
});

test('page hide clears a pending gesture and page sync restores the visible selection', () => {
  const h=harness(), b=h.bar();
  b.onTouchStart(h.touch(61));b.onTouchMove(h.touch(240));
  h.definition.pageLifetimes.hide.call(b);
  assert.equal(b._gesture,null);
  b.syncPage({selected:0,hidden:true,largeText:true});
  assert.equal(b.data.hidden,true);assert.equal(b.data.dragging,false);
  b.syncPage({selected:0,hidden:false,largeText:true});
  b.onTouchEnd();assert.equal(h.requests.length,0);assert.equal(b.data.visualIndex,0);
});

test('resize refreshes touch geometry and large text preserves the selected tab', () => {
  const h=harness(), b=h.bar(1);
  b.geometry.rect={left:12,width:400,height:70};
  h.definition.pageLifetimes.resize.call(b);
  b.syncPage({selected:1,hidden:false,largeText:true});
  assert.equal(b.geometry.queries,2);assert.equal(b._rect.width,400);
  assert.equal(b.data.largeText,true);assert.equal(b.data.selected,1);
  b.onTouchStart(h.touch(100,1));b.onTouchMove(h.touch(300,1));b.onTouchEnd();
  assert.equal(h.requests[0].url,'/pages/profile/index');
});

test('repeated native tab changes commit one selection per successful switch', () => {
  const h=harness();let selected=0;
  for(let i=0;i<30;i++) {
    const b=h.bar(selected), next=(selected+1)%4;
    b.switchTab({currentTarget:{dataset:{index:next}}});
    assert.equal(h.requests.length,i+1);
    assert.equal(b.data.selected,selected);
    h.requests[i].success();h.requests[i].complete();
    assert.equal(b.data.selected,next);selected=next;
  }
});
