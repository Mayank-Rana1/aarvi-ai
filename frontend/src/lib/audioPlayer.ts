/** Gapless 16kHz mono Int16 PCM player using Web Audio API. */
export class PcmStreamPlayer {
  private ctx: AudioContext | null = null;
  private nextTime = 0;
  private activeNodes = new Set<AudioBufferSourceNode>();
  private readonly sampleRate = 16000;

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === "closed") {
      this.ctx = new AudioContext({ sampleRate: this.sampleRate });
    }
    if (this.ctx.state === "suspended") {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  public warmUp(): void {
    this.ensureContext();
  }

  public enqueuePcm(pcmBytes: Uint8Array): void {
    const evenLength = pcmBytes.byteLength - (pcmBytes.byteLength % 2);
    if (evenLength <= 0) return;

    const ctx = this.ensureContext();
    const view = new DataView(
      pcmBytes.buffer,
      pcmBytes.byteOffset,
      evenLength
    );
    const sampleCount = evenLength / 2;
    const float32 = new Float32Array(sampleCount);

    for (let i = 0; i < sampleCount; i++) {
      float32[i] = view.getInt16(i * 2, true) / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, sampleCount, this.sampleRate);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.015, this.nextTime);
    this.nextTime = startAt + audioBuffer.duration;

    this.activeNodes.add(source);
    source.onended = () => {
      this.activeNodes.delete(source);
    };
    source.start(startAt);
  }

  public stopAll(): void {
    for (const node of this.activeNodes) {
      try {
        node.stop();
        node.disconnect();
      } catch {
        // Ignore nodes that have already stopped
      }
    }
    this.activeNodes.clear();
    if (this.ctx) {
      this.nextTime = this.ctx.currentTime;
    } else {
      this.nextTime = 0;
    }
  }

  public async dispose(): Promise<void> {
    this.stopAll();
    if (this.ctx && this.ctx.state !== "closed") {
      await this.ctx.close();
      this.ctx = null;
    }
  }
}
