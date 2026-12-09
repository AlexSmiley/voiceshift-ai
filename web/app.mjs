import { presets } from './dsp.mjs';
const $ = (id) => document.getElementById(id);
let ctx, stream, node, analyser, dest, rec, frame;
const audio = new Audio();
for (const k of Object.keys(presets)) $('preset').add(new Option(k, k));
const update = () =>
  node?.port.postMessage(['pitch', 'robot', 'echo'].map((k) => Number($(k).value)));
$('preset').onchange = () => {
  ['pitch', 'robot', 'echo'].forEach((k, i) => ($(k).value = presets[$('preset').value][i]));
  update();
};
for (const k of ['pitch', 'robot', 'echo']) $(k).oninput = update;
async function stop() {
  if (rec?.state === 'recording') rec.stop();
  cancelAnimationFrame(frame);
  stream?.getTracks().forEach((t) => t.stop());
  audio.pause();
  audio.srcObject = null;
  await ctx?.close();
  ctx = null;
  node = null;
  $('status').textContent = 'Idle';
}
$('start').onclick = async () => {
  if (ctx) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    });
    ctx = new AudioContext();
    await ctx.audioWorklet.addModule('./worklet.mjs');
    node = new AudioWorkletNode(ctx, 'shift');
    analyser = ctx.createAnalyser();
    dest = ctx.createMediaStreamDestination();
    ctx.createMediaStreamSource(stream).connect(node).connect(analyser).connect(dest);
    audio.srcObject = dest.stream;
    await audio.play();
    await ctx.resume();
    update();
    $('sink').replaceChildren(new Option('Default', ''));
    for (const d of await navigator.mediaDevices.enumerateDevices())
      if (d.kind === 'audiooutput')
        $('sink').add(new Option(d.label || 'Audio output', d.deviceId));
    $('status').textContent = 'Live';
    draw();
  } catch (e) {
    await stop();
    $('status').textContent = e.message;
  }
};
$('stop').onclick = stop;
$('sink').onchange = async () => {
  try {
    if (!audio.setSinkId) throw Error('Output selection unsupported');
    await audio.setSinkId($('sink').value);
  } catch (e) {
    $('status').textContent = e.message;
  }
};
function draw() {
  const c = $('wave'),
    g = c.getContext('2d'),
    a = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(a);
  g.clearRect(0, 0, c.width, c.height);
  g.strokeStyle = '#a78bfa';
  g.beginPath();
  a.forEach((v, i) => {
    let x = (i * c.width) / a.length,
      y = ((1 - v) * c.height) / 2;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  });
  g.stroke();
  frame = requestAnimationFrame(draw);
}
$('record').onclick = () => {
  if (!dest || !ctx || rec?.state === 'recording') return;
  const chunks = [];
  rec = new MediaRecorder(dest.stream);
  rec.ondataavailable = (e) => chunks.push(e.data);
  rec.onstop = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(chunks, { type: rec.mimeType }));
    a.download = 'voiceshift.' + (rec.mimeType.includes('mp4') ? 'mp4' : 'webm');
    a.textContent = 'Download recording';
    $('downloads').append(a);
  };
  rec.start();
};
$('finish').onclick = () => {
  if (rec?.state === 'recording') rec.stop();
};
