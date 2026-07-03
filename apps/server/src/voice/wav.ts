import { resamplePcm16Mono } from '../realtime/audio.js';

export interface PcmWav {
  pcm16: Buffer;
  sampleRate: number;
  channels: number;
}

export function decodePcm16Wav(input: Buffer): PcmWav {
  if (input.toString('ascii', 0, 4) !== 'RIFF' || input.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Expected a RIFF/WAVE file');
  }

  let offset = 12;
  let audioFormat: number | null = null;
  let channels: number | null = null;
  let sampleRate: number | null = null;
  let bitsPerSample: number | null = null;
  let data: Buffer | null = null;

  while (offset + 8 <= input.length) {
    const id = input.toString('ascii', offset, offset + 4);
    const size = input.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size;
    if (end > input.length) break;

    if (id === 'fmt ') {
      audioFormat = input.readUInt16LE(start);
      channels = input.readUInt16LE(start + 2);
      sampleRate = input.readUInt32LE(start + 4);
      bitsPerSample = input.readUInt16LE(start + 14);
    } else if (id === 'data') {
      data = input.subarray(start, end);
    }

    offset = end + (size % 2);
  }

  if (audioFormat !== 1) throw new Error(`Unsupported WAV format: ${audioFormat ?? 'missing'}`);
  if (bitsPerSample !== 16) throw new Error(`Unsupported WAV bit depth: ${bitsPerSample ?? 'missing'}`);
  if (!channels || !sampleRate || !data) throw new Error('Invalid WAV: missing fmt or data chunk');

  return {
    pcm16: channels === 1 ? Buffer.from(data) : downmixToMono(data, channels),
    sampleRate,
    channels,
  };
}

export function decodeWavToPcm16Mono24k(input: Buffer): Buffer {
  const wav = decodePcm16Wav(input);
  return resamplePcm16Mono(wav.pcm16, wav.sampleRate, 24_000);
}

export function encodePcm16MonoWav(pcm16: Buffer, sampleRate = 24_000): Buffer {
  const dataSize = pcm16.length;
  const out = Buffer.alloc(44 + dataSize);
  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(36 + dataSize, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(dataSize, 40);
  pcm16.copy(out, 44);
  return out;
}

function downmixToMono(pcm16: Buffer, channels: number): Buffer {
  const frames = Math.floor(pcm16.length / (channels * 2));
  const out = Buffer.alloc(frames * 2);
  for (let frame = 0; frame < frames; frame += 1) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      sum += pcm16.readInt16LE((frame * channels + channel) * 2);
    }
    const sample = Math.max(-32768, Math.min(32767, Math.round(sum / channels)));
    out.writeInt16LE(sample, frame * 2);
  }
  return out;
}
