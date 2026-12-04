import {test} from 'node:test';
import assert from 'node:assert/strict';

// Minimal DOM stub so the real app module can run under Node.
function element(tag='div') {
  return {
    tag,value:'',hidden:false,checked:false,disabled:false,
    dataset:{},attrs:{},children:[],listeners:{},style:{},
    _text:'',
    set textContent(v) {this._text=String(v);},
    get textContent() {return this._text;},
    get valueAsNumber() {return Number(this.value);},
    setAttribute(k,v) {this.attrs[k]=String(v);},
    getAttribute(k) {return this.attrs[k]??null;},
    removeAttribute(k) {delete this.attrs[k];},
    addEventListener(type,fn) {(this.listeners[type]??=[]).push(fn);},
    dispatch(type,event={}) {for(const fn of this.listeners[type]??[]) fn({preventDefault(){},...event});},
    append(...kids) {this.children.push(...kids);},
    replaceChildren(...kids) {this.children=[...kids];},
    querySelector(sel) {return sel==='tbody'&&this._tbody?this._tbody:null;},
    click() {this.dispatch('click');},
    pause() {},load() {},
  };
}

const ids=['audio','timeline','readout','status','settings','beats','bpm','rate',
  'sequenceA','phaseA','cycleA','sequenceB','phaseB','cycleB','beatsField',
  'loops','triggerwrap','triggers','download','save','open','loopinfo'];
const el=Object.fromEntries(ids.map(id=>[id,element()]));
el.triggers._tbody=element('tbody');
const ctx2d=new Proxy({},{get:()=>()=>{},set:()=>true});
Object.assign(el.timeline,{clientWidth:800,clientHeight:276,getContext:()=>ctx2d});
const monitorButtons=['mix','0','1'].map(m=>{const b=element('button');b.dataset.monitor=m;return b;});
const loopButtons=['teacher','short'].map(l=>{const b=element('button');b.dataset.loop=l;return b;});
const radios=['bar','cycles'].map(v=>{const r=element('input');r.value=v;return r;});
const cycleFields=[element('label'),element('label')];

globalThis.document={
  getElementById:id=>el[id]??null,
  querySelectorAll(sel){
    if(sel==='[data-monitor]') return monitorButtons;
    if(sel==='[data-loop]') return loopButtons;
    if(sel==='input[name="mode"]') return radios;
    if(sel==='.cyclefield') return cycleFields;
    return [];
  },
  querySelector(sel){
    if(sel==='input[name="mode"]:checked') return radios.find(r=>r.checked)??null;
    const m=sel.match(/input\[name="mode"\]\[value="(.+)"\]/);
    if(m) return radios.find(r=>r.value===m[1])??null;
    return null;
  },
  createElement:tag=>element(tag),
};
globalThis.window={devicePixelRatio:1};
globalThis.ResizeObserver=class {observe(){}};
const store=new Map();
globalThis.localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v))};
URL.createObjectURL=()=>'blob:stub';
URL.revokeObjectURL=()=>{};

await import('../src/app.mjs');
const tbody=el.triggers._tbody;
const text=()=>el.loopinfo.children.map(p=>p.textContent??p).join('\n');

test('app fills the independent-cycle example and previews both loops live',()=>{
  assert.equal(radios[1].checked,true);
  assert.equal(el.beatsField.hidden,true);
  assert.equal(el.loops.hidden,false);
  assert.match(text(),/Teacher loop \(score reset\): 1800 ticks → machine output 1800 ticks = 15000 samples/);
  assert.match(text(),/Short loop \(event reset\): 900 ticks → machine output 900 ticks = 7500 samples/);
});

test('app renders both loops and lists teacher triggers',()=>{
  el.settings.dispatch('submit');
  assert.match(el.readout.textContent,/teacher loop · 15000 samples · 8000 Hz · 18 triggers/);
  assert.match(el.status.textContent,/Teacher 1800 ticks → 15000 samples · short 900 ticks → 7500 samples/);
  assert.equal(tbody.children.length,18);
  assert.equal(el.download.disabled,false);
});

test('app switches to the short loop without re-rendering',()=>{
  loopButtons[1].click();
  assert.match(el.readout.textContent,/short loop · 7500 samples · 8000 Hz · 9 triggers/);
  assert.equal(tbody.children.length,9);
  const first=tbody.children[0].children.map(c=>c.textContent);
  assert.deepEqual(first,['1','A','153','3','1','1275']);
});

test('app re-judges the short loop after a strength edit and drops old audio',()=>{
  el.sequenceA.value='2 0 1 1 0 1';
  el.settings.dispatch('input');
  assert.equal(el.download.disabled,true);
  assert.match(el.status.textContent,/no longer matches/);
  assert.match(text(),/Short loop \(event reset\): 1800 ticks/);
  el.settings.dispatch('submit');
  assert.match(el.status.textContent,/short 1800 ticks → 15000 samples/);
});

test('app saves and reopens both cycles and phases',()=>{
  el.sequenceA.value='2 0 1 2 0 1';
  el.save.click();
  const saved=JSON.parse(store.get('meter-strip/score-v1'));
  assert.equal(saved.version,2);
  assert.deepEqual([saved.settings.cycleA,saved.settings.phaseA,saved.settings.cycleB,saved.settings.phaseB],[600,-47,900,-17]);
  el.cycleA.value=480; el.phaseA.value=0;
  el.open.click();
  assert.equal(el.cycleA.value,600);
  assert.equal(el.phaseA.value,-47);
  assert.equal(el.download.disabled,true);
});

test('app keeps the shared-bar mode working',()=>{
  radios[0].checked=true; radios[1].checked=false;
  radios[0].dispatch('change');
  assert.equal(el.beatsField.hidden,false);
  assert.equal(el.loops.hidden,true);
  el.settings.dispatch('submit');
  assert.match(el.readout.textContent,/16000 samples · 8000 Hz/);
  assert.match(el.status.textContent,/4 beats per bar/);
});
