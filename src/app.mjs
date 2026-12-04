import {decodeScore,encodeScore,example,key,renderScore} from './score.mjs';
import {wrapTicks,ticksPerBeat} from './clock.mjs';
import {toWave} from './wave.mjs';

const read=id=>document.getElementById(id);
const fields=Object.keys(example);
const buttons=[...document.querySelectorAll('[data-monitor]')];
const audio=read('audio');
const canvas=read('timeline');
let output=null;
let monitor='mix';
let listenUrl;

function edit() {
  return Object.fromEntries(fields.map(key=>{
    const field=read(key);
    const value=key==='rate'?Number(field.value):typeof example[key]==='number'?field.valueAsNumber:field.value;
    return [key,value];
  }));
}

function fill(values) {
  for(const [name,value] of Object.entries(values)) read(name).value=value;
}

function note(text,error=false) {
  read('status').textContent=text;
  read('status').dataset.error=String(error);
}

function updateButtons() {
  for(const button of buttons) {
    button.disabled=!output;
    button.setAttribute('aria-pressed',String(!!output&&button.dataset.monitor===monitor));
  }
  read('download').disabled=!output;
}

function clearAudio() {
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if(listenUrl) URL.revokeObjectURL(listenUrl);
  listenUrl=null;
}

function audioBytes() {
  const track=monitor==='mix'?output.mix:output.voices[Number(monitor)];
  return toWave(output.settings.rate,track);
}

function hear(mode) {
  monitor=mode;
  clearAudio(); updateButtons();
  if(!output) return;
  listenUrl=URL.createObjectURL(new Blob([audioBytes()],{type:'audio/wav'}));
  audio.src=listenUrl;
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
  const x=(num,den=1)=>left+num/den/output.span*wide;
  const line=(a,b,x2,y,color,width=1)=>{
    c.lineWidth=width;c.strokeStyle=color;c.beginPath();c.moveTo(a,b);c.lineTo(x2,y);c.stroke();
  };
  c.font='11px system-ui'; c.textAlign='center'; c.textBaseline='middle';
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

function invalidate() {
  output=null; read('readout').textContent='Render to hear the updated score.';
  hear('mix'); draw();
}

function render() {
  try {
    output=renderScore(edit());
    read('readout').textContent=`${output.length} samples · ${output.settings.rate} Hz`;
    hear(monitor); draw();
    note(`${output.events.length} sounding steps. ${output.settings.beats} beats per bar.`);
  } catch(error) {invalidate(); note(error.message,true);}
}

read('settings').addEventListener('input',()=>{invalidate(); note('Score edited.');});
read('settings').addEventListener('submit',event=>{event.preventDefault(); render();});
for(const button of buttons) button.addEventListener('click',()=>hear(button.dataset.monitor));
read('download').addEventListener('click',()=>{
  if(!output) return;
  const url=URL.createObjectURL(new Blob([audioBytes()],{type:'audio/wav'}));
  const anchor=document.createElement('a'); anchor.href=url; anchor.download=`meter-strip-${monitor}.wav`; anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),2000);
});
read('save').addEventListener('click',()=>{
  try {localStorage.setItem(key,encodeScore(edit())); note('Saved the editable score.');}
  catch(error) {note(error.message,true);}
});
read('open').addEventListener('click',()=>{
  try {fill(decodeScore(localStorage.getItem(key))); invalidate(); note('Opened the score. Render it to audition.');}
  catch(error) {note(error.message,true);}
});
fill(example); updateButtons(); new ResizeObserver(draw).observe(canvas);
