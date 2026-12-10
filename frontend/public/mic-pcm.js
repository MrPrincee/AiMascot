const TARGET_RATE = 16000;
const FRAME_SAMPLES = 640;

class MicrophonePcm extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / TARGET_RATE;
    this.remaining = this.ratio;
    this.sum = 0;
    this.index = 0;
    this.frame = new DataView(new ArrayBuffer(FRAME_SAMPLES * 2));
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;

    for (const sample of input) {
      let available = 1;
      while (available > 1e-7) {
        const weight = Math.min(available, this.remaining);
        this.sum += sample * weight;
        available -= weight;
        this.remaining -= weight;

        if (this.remaining <= 1e-7) {
          const value = Math.max(-1, Math.min(1, this.sum / this.ratio));
          this.frame.setInt16(this.index * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
          this.index++;
          this.sum = 0;
          this.remaining = this.ratio;

          if (this.index === FRAME_SAMPLES) {
            const { buffer } = this.frame;
            this.port.postMessage(buffer, [buffer]);
            this.frame = new DataView(new ArrayBuffer(FRAME_SAMPLES * 2));
            this.index = 0;
          }
        }
      }
    }
    return true;
  }
}

registerProcessor("mic-pcm", MicrophonePcm);
