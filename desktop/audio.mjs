// SPDX-License-Identifier: GPL-3.0-or-later
import { VoiceGate } from './prompt.mjs';

let loaded;
export async function loadSpeech() {
  if (!loaded) {
    loaded=(async()=>{
      if(!window.Vosk) await new Promise((resolve,reject)=>{
        const script=document.createElement('script');script.src='vendor/speech.js';
        script.onload=resolve;script.onerror=()=>reject(Error('Speech engine unavailable.'));
        document.head.append(script);
      });
      const model=new window.Vosk.Model(new URL('./vendor/english-0.15.tar.gz',location.href).href,-1);
      try {
        await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(Error('English model could not start. Try Classic or Voice activated.')),45000);
          model.worker?.addEventListener('error',e=>{clearTimeout(timer);console.error('Speech worker:',e.message);reject(Error('Speech worker unavailable.'));});
          model.on('error',e=>{console.error('Speech model:',e.error); clearTimeout(timer);reject(Error('Offline speech model failed to load.')); });
          model.on('load',r=>{clearTimeout(timer);if(!r.result)reject(Error('The speech model is missing.'));else resolve();});
        });
        return model;
      }catch(e){model.terminate();throw e;}
    })().catch(e=>{loaded=null;throw e;});
  }
  return loaded;
}
export const micOptions={channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:false};
export class ReaderMic {
  constructor(settings,onWords,onError){
    this.settings=settings;this.onWords=onWords;this.onError=onError;
    this.gate=new VoiceGate(settings.threshold/1000);this.level=0;this.alive=true;
  }
  async start(){
    const model=this.settings.mode==='word'?await loadSpeech():null;
    if(!this.alive)return;
    const stream=await navigator.mediaDevices.getUserMedia({audio:micOptions,video:false});
    if(!this.alive){stream.getTracks().forEach(t=>t.stop());return;}
    this.stream=stream;
    stream.getAudioTracks()[0].onended=()=>{if(this.alive)this.onError('Microphone disconnected.');};
    const context=this.context=new AudioContext({sampleRate:16000});
    await context.audioWorklet.addModule('./audio-worklet.mjs');
    if(!this.alive)return;
    if(model){
      const recognizer=this.recognizer=new model.KaldiRecognizer(context.sampleRate);
      recognizer.on('partialresult',e=>{if(this.alive&&!this.paused)this.onWords(e.result.partial||'',false);});
      recognizer.on('result',e=>{if(this.alive&&!this.paused)this.onWords(e.result.text||'',true);});
      recognizer.on('error',()=>{if(this.alive)this.onError('Speech recognition stopped.');});
    }
    const node=this.node=new AudioWorkletNode(context,'cuebar-audio');
    node.port.onmessage=({data})=>{
      if(!this.alive||this.paused)return;
      this.level=Math.sqrt(data.reduce((a,x)=>a+x*x,0)/data.length);
      this.gate.feed(this.level,performance.now()/1000);
      this.recognizer?.acceptWaveformFloat(data,context.sampleRate);
    };
    this.source=context.createMediaStreamSource(stream);
    this.source.connect(node);node.connect(context.destination);
    await context.resume();
  }
  mute(pause){
    this.paused=pause;this.gate.reset();this.level=0;
    this.stream?.getAudioTracks().forEach(t=>{t.enabled=!pause;});
    if(pause)this.recognizer?.retrieveFinalResult();
  }
  stop(){
    this.alive=false;this.source?.disconnect();this.node?.disconnect();
    this.stream?.getTracks().forEach(t=>t.stop());this.recognizer?.remove();
    if(this.context && this.context.state!=='closed')void this.context.close().catch(()=>{});
  }
}

