const MULAW_BIAS = 0x84;
const MULAW_CLIP = 32635;
const SEG_END = [0x1f, 0x3f, 0x7f, 0xff, 0x1ff, 0x3ff, 0x7ff, 0xfff];

export function decodeMulawToPcm16(mulaw: Buffer): Buffer {
  const out = Buffer.alloc(mulaw.length * 2);
  for (let i = 0; i < mulaw.length; i += 1) {
    out.writeInt16LE(decodeMulawSample(mulaw[i] ?? 0), i * 2);
  }
  return out;
}

export function encodePcm16ToMulaw(pcm16: Buffer): Buffer {
  const samples = Math.floor(pcm16.length / 2);
  const out = Buffer.alloc(samples);
  for (let i = 0; i < samples; i += 1) {
    out[i] = encodeMulawSample(pcm16.readInt16LE(i * 2));
  }
  return out;
}

export function resamplePcm16Mono(input: Buffer, fromRate: number, toRate: number): Buffer {
  if (fromRate === toRate || input.length === 0) return Buffer.from(input);

  const inputSamples = Math.floor(input.length / 2);
  const outputSamples = Math.max(1, Math.round((inputSamples * toRate) / fromRate));
  const out = Buffer.alloc(outputSamples * 2);
  const ratio = fromRate / toRate;

  for (let i = 0; i < outputSamples; i += 1) {
    const source = i * ratio;
    const leftIndex = Math.floor(source);
    const rightIndex = Math.min(inputSamples - 1, leftIndex + 1);
    const fraction = source - leftIndex;
    const left = input.readInt16LE(leftIndex * 2);
    const right = input.readInt16LE(rightIndex * 2);
    const sample = Math.round(left + (right - left) * fraction);
    out.writeInt16LE(clampPcm16(sample), i * 2);
  }

  return out;
}

function decodeMulawSample(value: number): number {
  const inverted = (~value) & 0xff;
  const sign = inverted & 0x80;
  const exponent = (inverted >> 4) & 0x07;
  const mantissa = inverted & 0x0f;
  let sample = ((mantissa << 3) + MULAW_BIAS) << exponent;
  sample -= MULAW_BIAS;
  return sign ? -sample : sample;
}

function encodeMulawSample(sample: number): number {
  let pcm = clampPcm16(sample);
  const sign = pcm < 0 ? 0x80 : 0x00;
  if (pcm < 0) pcm = -pcm;
  if (pcm > MULAW_CLIP) pcm = MULAW_CLIP;
  pcm += MULAW_BIAS;

  let exponent = 7;
  for (let i = 0; i < SEG_END.length; i += 1) {
    if (pcm <= ((SEG_END[i] ?? 0) << 3)) {
      exponent = i;
      break;
    }
  }

  const mantissa = (pcm >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

function clampPcm16(sample: number): number {
  return Math.max(-32768, Math.min(32767, sample));
}
