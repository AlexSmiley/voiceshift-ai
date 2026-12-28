import { Engine, presets } from './dsp.mjs';
import { Terrain, spectrum } from './terrain.mjs';
const $ = (id) => document.getElementById(id);
const DIALS = ['pitch', 'robot', 'echo'];
const WINDOW = 2048;
let ctx, stream, node, before, after, dest, rec, frame;
let starting = false;
let voice = 'Original';
const audio = new Audio();
const terrain = new Terrain($('terrain'));

const values = () => DIALS.map((k) => Number($(k).value));
function say(text, kind = '') {
  $('status').textContent = text;
  $('status').className = kind;
}

/* ---------- voice settings ---------- */
for (const name of Object.keys(presets)) {
  const button = document.createElement('button');
  button.className = 'preset';
  button.textContent = name;
  button.onclick = () => {
    voice = name;
    DIALS.forEach((k, i) => ($(k).value = presets[name][i]));
    update();
  };
  $('preset').append(button);
}
for (const k of DIALS)
  $(k).oninput = () => {
    const now = values();
    voice =
      Object.keys(presets).find((name) => presets[name].every((v, i) => v === now[i])) ?? 'Custom';
    update();
  };
function update() {
  const [pitch, robot, echo] = values();
  $('pitchText').textContent =
    pitch === 0 ? 'Unchanged' : `${pitch > 0 ? '+' : '−'}${Math.abs(pitch)} semitones`;
  $('robotText').textContent = Math.round(robot * 100) + '%';
  $('echoText').textContent = Math.round(echo * 100) + '%';
  $('factVoice').textContent = voice;
  for (const button of $('preset').children)
    button.setAttribute('aria-pressed', button.textContent === voice);
  node?.port.postMessage([pitch, robot, echo]);
  if (!ctx) preview();
}

/* ---------- preview without a microphone ---------- */
// A short synthesized vowel melody, run through the same Engine the microphone uses.
const RATE = 24000;
const melody = (() => {
  const out = new Float32Array(RATE * 1.9);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const pitch = 165 + 55 * Math.sin(t * 3.1) + 5 * Math.sin(2 * Math.PI * 5 * t);
    phase += pitch / RATE;
    const loud = 0.25 + 0.75 * Math.abs(Math.sin(t * 4.2));
    const open = 0.5 + 0.5 * Math.sin(t * 2.3);
    let s = 0;
    for (let n = 1; n < 22; n++) {
      const hz = n * pitch;
      const formants =
        Math.exp(-(((hz - 350 - 400 * open) / 160) ** 2)) +
        0.6 * Math.exp(-(((hz - 1900 + 700 * open) / 240) ** 2)) +
        0.3 * Math.exp(-(((hz - 2800) / 300) ** 2));
      s += Math.sin(2 * Math.PI * n * phase) * (formants + 0.12 / n);
    }
    out[i] = s * loud * 0.28;
  }
  return out;
})();
function preview() {
  const engine = new Engine(RATE);
  const settings = values();
  const changed = melody.map((x) => engine.sample(x, ...settings));
  terrain.clear();
  const last = melody.length - WINDOW;
  for (let i = 0; i < 44; i++) {
    const start = Math.floor((last * i) / 43);
    const now = spectrum(changed.subarray(start, start + WINDOW), RATE);
    terrain.push(now.row);
    if (i === 43) $('factPitch').textContent = Math.round(now.loudest) + ' Hz';
  }
  terrain.before = spectrum(melody.subarray(last), RATE).row;
  terrain.draw();
  $('caption').textContent =
    'Preview with a synthesized voice. The white line is the voice before the change. Start the microphone to use yours.';
}

/* ---------- microphone ---------- */
async function stop() {
  if (rec?.state === 'recording') rec.stop();
  cancelAnimationFrame(frame);
  stream?.getTracks().forEach((t) => t.stop());
  audio.pause();
  audio.srcObject = null;
  const closing = ctx;
  ctx = stream = node = dest = null;
  await closing?.close();
  $('mic').textContent = 'Start microphone';
  $('record').disabled = $('sink').disabled = true;
  say('Microphone off');
  preview();
}
async function start() {
  starting = true;
  $('mic').disabled = true;
  say('Waiting for the microphone…');
  try {
    if (!navigator.mediaDevices) throw Error('Open this page over HTTPS to use the microphone.');
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    ctx = new AudioContext();
    await ctx.audioWorklet.addModule('./worklet.mjs');
    node = new AudioWorkletNode(ctx, 'shift');
    before = new AnalyserNode(ctx, { fftSize: WINDOW });
    after = new AnalyserNode(ctx, { fftSize: WINDOW });
    dest = ctx.createMediaStreamDestination();
    const source = ctx.createMediaStreamSource(stream);
    source.connect(before);
    source.connect(node).connect(after).connect(dest);
    audio.srcObject = dest.stream;
    await audio.play();
    await ctx.resume();
    update();
    $('sink').replaceChildren(new Option('Default output', ''));
    for (const d of await navigator.mediaDevices.enumerateDevices())
      if (d.kind === 'audiooutput' && d.deviceId !== 'default')
        $('sink').add(new Option(d.label || 'Audio output', d.deviceId));
    $('sink').disabled = !audio.setSinkId;
    $('record').disabled = false;
    $('mic').textContent = 'Stop microphone';
    $('caption').textContent =
      'Your changed voice, newest sound in front. The white line is your voice before the change.';
    say('Live', 'live');
    terrain.clear();
    live();
  } catch (e) {
    await stop();
    say(
      e.name === 'NotAllowedError'
        ? 'Microphone blocked. Allow it in your browser settings, then start again.'
        : e.name === 'NotFoundError'
          ? 'No microphone found. Connect one, then start again.'
          : e.message,
      'error',
    );
  } finally {
    starting = false;
    $('mic').disabled = false;
  }
}
$('mic').onclick = () => {
  if (!starting) ctx ? stop() : start();
};
const samples = new Float32Array(WINDOW);
let pushed = 0;
function live(now = 0) {
  if (!ctx) return;
  frame = requestAnimationFrame(live);
  if (now - pushed < 40) return;
  pushed = now;
  before.getFloatTimeDomainData(samples);
  terrain.before = spectrum(samples, ctx.sampleRate).row;
  after.getFloatTimeDomainData(samples);
  const heard = spectrum(samples, ctx.sampleRate);
  terrain.push(heard.row);
  terrain.draw();
  $('factPitch').textContent = Math.round(heard.loudest) + ' Hz';
}
$('sink').onchange = async () => {
  try {
    await audio.setSinkId($('sink').value);
  } catch (e) {
    say(e.message, 'error');
  }
};

/* ---------- recording ---------- */
let takes = 0;
$('record').onclick = () => {
  if (rec?.state === 'recording') return rec.stop();
  if (!dest) return;
  const chunks = [];
  const name = voice;
  const began = Date.now();
  rec = new MediaRecorder(dest.stream);
  const { mimeType } = rec;
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(chunks, { type: mimeType }));
    a.download = 'voiceshift.' + (mimeType.includes('mp4') ? 'mp4' : 'webm');
    a.textContent = `Download take ${++takes}, ${name}, ${Math.max(1, Math.round((Date.now() - began) / 1000))} s`;
    $('downloads').append(a);
    $('record').textContent = 'Record';
    if (ctx) say('Live', 'live');
  };
  rec.start();
  $('record').textContent = 'Finish recording';
  say('Recording', 'live');
};

/* Focus follows the pointer, as in Hyprland */
const focusTile = (event) => {
  const tile = event.target instanceof Element && event.target.closest('.tile');
  if (!tile) return;
  document.querySelectorAll('.tile.on').forEach((other) => other.classList.remove('on'));
  tile.classList.add('on');
};
document.addEventListener('pointerover', focusTile);
document.addEventListener('focusin', focusTile);

update();
document.fonts?.ready.then(() => terrain.draw());
