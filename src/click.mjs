const tones=[920,570];

export function pulse(rate,voice,strength) {
  const duration=Math.round(rate*.024);
  const pitch=tones[voice];
  const amplitude=strength===2?.37:.22;
  return Float64Array.from({length:duration},(_,i)=>{
    const envelope=(1-i/(duration-1))**4;
    return amplitude*envelope*(.84*Math.cos(2*Math.PI*pitch*i/rate)+.16*Math.cos(2*Math.PI*1.75*pitch*i/rate));
  });
}

export function renderClicks(rate,length,events) {
  const voices=[new Float64Array(length),new Float64Array(length)];
  for(const {frame,voice,strength} of events) {
    if(frame<0||frame>=length||strength===0) continue;
    const wave=pulse(rate,voice,strength);
    for(let i=0;i<Math.min(wave.length,length-frame);i++) voices[voice][frame+i]+=wave[i];
  }
  const mix=voices[0].map((x,i)=>x+voices[1][i]);
  return {voices,mix};
}
