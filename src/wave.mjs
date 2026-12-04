export function quantize(sample) {
  if(!Number.isFinite(sample)) throw new Error('Cannot export a nonfinite sample.');
  return Math.min(32767,Math.max(-32768,Math.round(sample*32768)));
}

export function toWave(rate,pcm) {
  if(!Number.isInteger(rate)||rate<=0||!Number.isInteger(pcm.length)||!pcm.length) throw new Error('Need a positive sample rate and frame count.');
  const buffer=new ArrayBuffer(44+pcm.length*2);
  const d=new DataView(buffer);
  const label=(at,text)=>[...text].forEach((char,i)=>d.setUint8(at+i,char.charCodeAt(0)));
  label(0,'RIFF'); d.setUint32(4,buffer.byteLength-8,true); label(8,'WAVE');
  label(12,'fmt '); d.setUint32(16,16,true); d.setUint16(20,1,true); d.setUint16(22,1,true);
  d.setUint32(24,rate,true); d.setUint32(28,rate*2,true); d.setUint16(32,2,true); d.setUint16(34,16,true);
  label(36,'data'); d.setUint32(40,pcm.length*2,true);
  for(let i=0;i<pcm.length;i++) d.setInt16(44+i*2,quantize(pcm[i]),true);
  return buffer;
}
