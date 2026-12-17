// SPDX-License-Identifier: GPL-3.0-or-later
class CuebarAudio extends AudioWorkletProcessor {
  constructor(){ super(); this.data=new Float32Array(1024);this.index=0; }
  process(inputs) {
    const samples=inputs[0]?.[0];
    if (samples) {
      for (const sample of samples) {
        this.data[this.index++]=sample;
        if(this.index===this.data.length) {
          this.port.postMessage(this.data,[this.data.buffer]);
          this.data=new Float32Array(1024);this.index=0;
        }
      }
    }
    return true;
  }
}
registerProcessor('cuebar-audio',CuebarAudio);

