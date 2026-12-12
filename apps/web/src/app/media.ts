/**
 * Browser-side media helpers for the simulator:
 *  - VoiceRecorder: records the mic, converts to 16 kHz mono WAV (widely accepted by speech models),
 *    and in parallel runs the browser's speech recognition (hi-IN) as a transcript hint.
 *  - Sample images: simple canvas drawings of a UPI receipt, a handwritten parchi and a challan.
 */

export class VoiceRecorder {
  private rec?: MediaRecorder;
  private chunks: Blob[] = [];
  private stream?: MediaStream;
  private recognition?: any;
  private finalText = '';
  private interim = '';
  onTranscript?: (t: string) => void;

  static get speechSupported(): boolean {
    return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  }

  async start() {
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this.chunks = [];
    this.finalText = '';
    this.interim = '';
    this.rec = new MediaRecorder(this.stream);
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);

    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SR) {
      try {
        this.recognition = new SR();
        this.recognition.lang = 'hi-IN';
        this.recognition.continuous = true;
        this.recognition.interimResults = true;
        this.recognition.onresult = (ev: any) => {
          this.interim = '';
          for (let i = ev.resultIndex; i < ev.results.length; i++) {
            const r = ev.results[i];
            if (r.isFinal) this.finalText += r[0].transcript + ' ';
            else this.interim += r[0].transcript;
          }
          this.onTranscript?.((this.finalText + this.interim).trim());
        };
        this.recognition.onerror = () => {};
        this.recognition.start();
      } catch {
        this.recognition = undefined;
      }
    }
  }

  async stop(): Promise<{ wav: Blob; seconds: number; transcript: string }> {
    const rec = this.rec!;
    const done = new Promise<void>((r) => (rec.onstop = () => r()));
    rec.stop();
    try {
      this.recognition?.stop();
    } catch {}
    await done;
    this.stream?.getTracks().forEach((t) => t.stop());
    const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' });
    const { wav, seconds } = await toWav(blob);
    return { wav, seconds, transcript: (this.finalText + this.interim).trim() };
  }

  cancel() {
    try {
      this.rec?.stop();
      this.recognition?.abort();
    } catch {}
    this.stream?.getTracks().forEach((t) => t.stop());
  }
}

/** Decodes any browser-recorded audio and re-encodes as 16 kHz mono 16-bit PCM WAV. */
export async function toWav(blob: Blob, rate = 16000): Promise<{ wav: Blob; seconds: number }> {
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  await ctx.close();
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();
  const pcm = rendered.getChannelData(0);
  const buf = new ArrayBuffer(44 + pcm.length * 2);
  const v = new DataView(buf);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length * 2, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return { wav: new Blob([buf], { type: 'audio/wav' }), seconds: decoded.duration };
}

/* ───────────────────────── sample images ───────────────────────── */

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

const toBlob = (c: HTMLCanvasElement) => new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9));

export interface SampleImage {
  blob: Blob;
  filename: string;
  caption: string;
}

export async function sampleUpi(opts: { amount: number; payee: string; upiId: string; utr: string }): Promise<SampleImage> {
  const { c, g } = canvas(540, 900);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 540, 900);
  g.fillStyle = '#1a73e8';
  g.beginPath();
  g.arc(270, 170, 60, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 10;
  g.beginPath();
  g.moveTo(240, 172);
  g.lineTo(262, 195);
  g.lineTo(302, 148);
  g.stroke();
  g.fillStyle = '#202124';
  g.textAlign = 'center';
  g.font = 'bold 64px sans-serif';
  g.fillText(`₹${opts.amount.toLocaleString('en-IN')}`, 270, 320);
  g.font = '28px sans-serif';
  g.fillText('Payment successful', 270, 370);
  const now = new Date();
  g.fillStyle = '#5f6368';
  g.font = '22px sans-serif';
  g.fillText(now.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }), 270, 410);
  g.textAlign = 'left';
  const rows: [string, string][] = [
    ['To', opts.payee],
    ['UPI ID', opts.upiId],
    ['From', 'Harshit Yadav (XXXX 4521)'],
    ['UPI transaction ID', opts.utr],
  ];
  let y = 500;
  for (const [k, val] of rows) {
    g.fillStyle = '#5f6368';
    g.font = '22px sans-serif';
    g.fillText(k, 50, y);
    g.fillStyle = '#202124';
    g.font = 'bold 26px sans-serif';
    g.fillText(val, 50, y + 34);
    y += 92;
  }
  return {
    blob: await toBlob(c),
    filename: 'upi-screenshot.jpg',
    caption: `UPI paid to ${opts.payee} ${opts.upiId} Rs ${opts.amount} UTR ${opts.utr}`,
  };
}

export async function sampleParchi(): Promise<SampleImage> {
  const { c, g } = canvas(600, 760);
  g.fillStyle = '#fdf6e3';
  g.fillRect(0, 0, 600, 760);
  g.strokeStyle = '#c9d6ea';
  for (let y = 120; y < 760; y += 52) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(600, y);
    g.stroke();
  }
  g.fillStyle = '#1d3a8a';
  g.font = 'italic bold 38px "Comic Sans MS", cursive';
  g.fillText('Jhatikara  ' + new Date().toLocaleDateString('en-IN'), 40, 90);
  g.font = 'italic 34px "Comic Sans MS", cursive';
  const lines = ['5 beldar  x 600  =  3000', 'JCB diesel  10 ltr  =  800', 'chai nashta  =  150', '', 'Total  =  3950/-'];
  lines.forEach((l, i) => {
    g.save();
    g.translate(50, 160 + i * 52);
    g.rotate((Math.random() - 0.5) * 0.03);
    g.fillText(l, 0, 0);
    g.restore();
  });
  return { blob: await toBlob(c), filename: 'parchi.jpg', caption: 'parchi: 5 beldar 3000, 800 ka diesel, 150 chai' };
}

export async function sampleChallan(): Promise<SampleImage> {
  const { c, g } = canvas(640, 820);
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 640, 820);
  g.strokeStyle = '#333';
  g.lineWidth = 2;
  g.strokeRect(20, 20, 600, 780);
  g.fillStyle = '#111';
  g.font = 'bold 34px serif';
  g.textAlign = 'center';
  g.fillText('RAKESH TRADERS', 320, 75);
  g.font = '20px serif';
  g.fillText('Cement · Sariya · Building Material · Gurugram', 320, 105);
  g.font = 'bold 26px serif';
  g.fillText('DELIVERY CHALLAN', 320, 160);
  g.textAlign = 'left';
  g.font = '22px serif';
  g.fillText('Challan No: RT-2281', 50, 215);
  g.fillText('Vehicle: HR55 AB 4412', 360, 215);
  g.fillText('To: Marbella Infra, Jhatikara Site', 50, 255);
  g.strokeRect(50, 290, 540, 200);
  g.font = 'bold 22px serif';
  g.fillText('Item', 70, 325);
  g.fillText('Qty', 470, 325);
  g.font = '22px serif';
  g.fillText('UltraTech OPC 53 Cement', 70, 375);
  g.fillText('200 bags', 470, 375);
  g.fillText('Receiver sign: ______________', 50, 560);
  return { blob: await toBlob(c), filename: 'challan.jpg', caption: '200 bags UltraTech cement aaya Rakesh Traders se' };
}

export async function sampleSitePhoto(): Promise<SampleImage> {
  const { c, g } = canvas(800, 600);
  const sky = g.createLinearGradient(0, 0, 0, 600);
  sky.addColorStop(0, '#a7c7e7');
  sky.addColorStop(1, '#e8dcc4');
  g.fillStyle = sky;
  g.fillRect(0, 0, 800, 600);
  g.fillStyle = '#b5651d';
  for (let row = 0; row < 8; row++)
    for (let col = 0; col < 14; col++) g.fillRect(60 + col * 50 + (row % 2) * 25, 250 + row * 28, 46, 24);
  g.fillStyle = '#d9d2c5';
  g.fillRect(60, 250, 300, 224);
  g.fillStyle = '#7a7a7a';
  g.fillRect(0, 474, 800, 126);
  return { blob: await toBlob(c), filename: 'site-photo.jpg', caption: '' };
}
