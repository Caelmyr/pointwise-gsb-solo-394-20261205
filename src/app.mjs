import {decodeScore,encodeScore,example,key,renderScore,scoreOf} from './score.mjs';
import {wrapTicks,ticksPerBeat} from './clock.mjs';
import {describeAnalysis,fmtTicks} from './cycles.mjs';
import {toWave} from './wave.mjs';

const read=id=>document.getElementById(id);
const fields=['beats','bpm','rate','sequenceA','phaseA','cycleA','sequenceB','phaseB','cycleB'];
const buttons=[...document.querySelectorAll('[data-monitor]')];
const loopButtons=[...document.querySelectorAll('[data-loop]')];
const audio=read('audio');
const canvas=read('timeline');
let output=null;
let monitor='mix';
let loopKind='teacher';
let listenUrl;

function mode() {
  return document.querySelector('input[name="mode"]:checked')?.value??'bar';
}

function edit() {
  const values=Object.fromEntries(fields.map(key=>{
    const field=read(key);
    const value=key==='rate'?Number(field.value):typeof example[key]==='number'?field.valueAsNumber:field.value;
    return [key,value];
  }));
  values.mode=mode();
  return values;
}

function fill(values) {
  for(const [name,value] of Object.entries(values)) {
    if(name==='mode') {
      const radio=document.querySelector(`input[name="mode"][value="${value}"]`);
      if(radio) radio.checked=true;
    } else read(name).value=value;
  }
  showMode();
}

function note(text,error=false) {
  read('status').textContent=text;
  read('status').dataset.error=String(error);
}

function currentLoop() {
  return output?.mode==='cycles'?output.loops[loopKind]:output;
}

function updateButtons() {
  for(const button of buttons) {
    button.disabled=!output;
    button.setAttribute('aria-pressed',String(!!output&&button.dataset.monitor===monitor));
  }
  for(const button of loopButtons) {
    button.disabled=!output||output.mode!=='cycles';
    button.setAttribute('aria-pressed',String(!!output&&output.mode==='cycles'&&button.dataset.loop===loopKind));
  }
  read('download').disabled=!output;
}

function clearAudio() {
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if(listenUrl) URL.revokeObjectURL(listenUrl);
  listenUrl=null;
}

function audioBytes() {
  const loop=currentLoop();
  const track=monitor==='mix'?loop.mix:loop.voices[Number(monitor)];
  return toWave(output.settings.rate,track);
}

function hear(mode) {
  monitor=mode;
  clearAudio(); updateButtons();
  if(!output) return;
  listenUrl=URL.createObjectURL(new Blob([audioBytes()],{type:'audio/wav'}));
  audio.src=listenUrl;
}

function showReadout() {
  if(!output) return;
  const loop=currentLoop();
  read('readout').textContent=output.mode==='cycles'
    ?`${loopKind} loop · ${loop.length} samples · ${output.settings.rate} Hz · ${loop.events.length} triggers`
    :`${output.length} samples · ${output.settings.rate} Hz`;
}

function preview() {
  const info=read('loopinfo');
  info.replaceChildren();
  try {
    const score=scoreOf(edit());
    if(score.settings.mode==='bar') {
      info.append(`Shared bar: ${score.span} ticks (${score.settings.beats} beats × ${ticksPerBeat}). Both voices restart together at every bar line.`);
      return;
    }
    const {lines}=describeAnalysis(score.parts,score.clock);
    for(const line of lines) {
      const p=document.createElement('p');
      p.textContent=line;
      info.append(p);
    }
  } catch(error) {info.append(error.message);}
}

function showMode() {
  const own=mode()==='cycles';
  read('beatsField').hidden=own;
  for(const field of document.querySelectorAll('.cyclefield')) field.hidden=!own;
  read('loops').hidden=!own;
  read('triggerwrap').hidden=!own;
  preview();
}

function draw() {
  const w=canvas.clientWidth,h=canvas.clientHeight,scale=window.devicePixelRatio||1;
  if(!w||!h) return;
  canvas.width=Math.round(w*scale); canvas.height=Math.round(h*scale);
  const c=canvas.getContext('2d'); c.scale(scale,scale);
  const clear='#f3efeb', colors=['#8b4e60','#24766e'];
  c.fillStyle=clear; c.fillRect(0,0,w,h);
  if(!output) return;
  const left=47,right=w-27,top=28,lower=h-32,wide=right-left;
  const line=(a,b,x2,y,color,width=1)=>{
    c.lineWidth=width;c.strokeStyle=color;c.beginPath();c.moveTo(a,b);c.lineTo(x2,y);c.stroke();
  };
  c.font='11px system-ui'; c.textAlign='center'; c.textBaseline='middle';
  if(output.mode==='cycles') {
    const loop=currentLoop();
    const total=Number(loop.outTicks[0])/Number(loop.outTicks[1]);
    const x=tick=>left+tick/total*wide;
    line(left,top,left,lower,'#d4c9c3',2); line(right,top,right,lower,'#d4c9c3',2);
    c.fillStyle='#5e5654'; c.fillText('0',left,lower+15); c.fillText(fmtTicks(loop.outTicks),right,lower+15);
    for(let voice=0;voice<2;voice++) {
      const lane=top+(lower-top)*(voice===0?.30:.69);
      line(left,lane,right,lane,'#bcaeaa');
      c.fillStyle=colors[voice]; c.fillText(voice===0?'A':'B',22,lane);
      const cycle=output.parts[voice].cycle;
      if(total/cycle<=48) for(let tick=0;tick<=total;tick+=cycle) line(x(tick),lane-11,x(tick),lane+11,'#d9cfca');
      for(const event of loop.events) {
        if(event.voice!==voice) continue;
        const tick=Number(event.tickNum)/Number(event.tickDen);
        c.beginPath(); c.arc(x(tick),lane,event.strength===2?7:5,0,2*Math.PI);
        c.fillStyle=colors[voice]; c.fill(); c.strokeStyle=colors[voice]; c.lineWidth=1; c.stroke();
      }
    }
    return;
  }
  const x=(num,den=1)=>left+num/den/output.span*wide;
  for(let beat=0;beat<=output.settings.beats;beat++) {
    const a=x(beat*ticksPerBeat);
    line(a,top,a,lower,'#d4c9c3',beat===0?2:1);
    c.fillStyle='#5e5654'; c.fillText(String(beat+1),a,lower+15);
  }
  for(let voice=0;voice<2;voice++) {
    const lane=top+(lower-top)*(voice===0?.30:.69);
    line(left,lane,right,lane,'#bcaeaa');
    c.fillStyle=colors[voice]; c.fillText(voice===0?'A':'B',22,lane);
    const count=output.settings[voice===0?'sequenceA':'sequenceB'].trim().split(/\s+/).length;
    const phase=output.settings[voice===0?'phaseA':'phaseB'];
    for(let i=0;i<count;i++) {
      const position=x(wrapTicks(i*output.span+phase*count,output.span*count),count);
      const event=output.events.find(item=>item.voice===voice&&item.step===i+1);
      c.beginPath(); c.arc(position,lane,event?.strength===2?7:5,0,2*Math.PI);
      c.fillStyle=event?colors[voice]:clear; c.fill(); c.strokeStyle=colors[voice]; c.lineWidth=1; c.stroke();
    }
  }
}

function fillTable() {
  const body=read('triggers').querySelector('tbody');
  body.replaceChildren();
  if(!output||output.mode!=='cycles') return;
  const loop=currentLoop();
  loop.events.forEach((event,index)=>{
    const row=document.createElement('tr');
    const tick=fmtTicks([event.tickNum,event.tickDen]);
    const placed=((event.frame%loop.length)+loop.length)%loop.length;
    const sample=placed===event.frame?String(event.frame):`${event.frame} → ${placed}`;
    for(const text of [index+1,event.voice===0?'A':'B',tick,event.step,event.strength,sample]) {
      const cell=document.createElement('td');
      cell.textContent=text;
      row.append(cell);
    }
    body.append(row);
  });
}

function invalidate() {
  output=null; read('readout').textContent='Render to hear the updated score.';
  clearAudio(); updateButtons(); fillTable(); draw(); preview();
}

function render() {
  try {
    output=renderScore(edit());
    showReadout();
    hear(monitor); draw(); fillTable();
    if(output.mode==='cycles') {
      const {teacher,short}=output.analysis;
      note(`Teacher ${fmtTicks(teacher.ticks)} ticks → ${teacher.samples} samples · short ${fmtTicks(short.ticks)} ticks → ${short.samples} samples.`);
    } else {
      note(`${output.events.length} sounding steps. ${output.settings.beats} beats per bar.`);
    }
  } catch(error) {invalidate(); note(error.message,true);}
}

read('settings').addEventListener('input',()=>{invalidate(); note('Score edited — earlier audio no longer matches these settings.');});
read('settings').addEventListener('submit',event=>{event.preventDefault(); render();});
for(const radio of document.querySelectorAll('input[name="mode"]')) radio.addEventListener('change',()=>{showMode(); invalidate(); note('Mode changed — render to audition.');});
for(const button of buttons) button.addEventListener('click',()=>hear(button.dataset.monitor));
for(const button of loopButtons) button.addEventListener('click',()=>{
  loopKind=button.dataset.loop;
  showReadout(); hear(monitor); draw(); fillTable(); updateButtons();
});
read('download').addEventListener('click',()=>{
  if(!output) return;
  const url=URL.createObjectURL(new Blob([audioBytes()],{type:'audio/wav'}));
  const anchor=document.createElement('a'); anchor.href=url;
  anchor.download=output.mode==='cycles'?`meter-strip-${loopKind}-${monitor}.wav`:`meter-strip-${monitor}.wav`;
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
});
read('save').addEventListener('click',()=>{
  try {localStorage.setItem(key,encodeScore(edit())); note('Saved the editable score.');}
  catch(error) {note(error.message,true);}
});
read('open').addEventListener('click',()=>{
  try {fill(decodeScore(localStorage.getItem(key))); invalidate(); note('Opened the score. Render it to audition — earlier audio no longer applies.');}
  catch(error) {note(error.message,true);}
});
fill(example); updateButtons(); new ResizeObserver(draw).observe(canvas);
