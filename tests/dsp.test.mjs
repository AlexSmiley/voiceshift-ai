import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, presets } from '../web/dsp.mjs';
test('original passthrough', () => {
  let e = new Engine(48000);
  assert.equal(e.sample(0.3), 0.3);
});
for (const [name, p] of Object.entries(presets))
  test(name, () => {
    let e = new Engine(48000);
    for (let i = 0; i < 20000; i++) {
      let y = e.sample(Math.sin(i * 0.1), ...p);
      assert.ok(Number.isFinite(y) && Math.abs(y) <= 1);
    }
  });

// Pitch regression: a 220 Hz tone through each preset should come out near 220*2^(semitones/12).
function measure(out, rate) {
  const x = out.slice(out.length / 2),
    ac = [];
  for (let lag = 0; lag < 1000; lag++) {
    let s = 0;
    for (let i = 0; i < 8000; i++) s += x[i] * x[i + lag];
    ac.push(s);
  }
  const mx = Math.max(...ac.slice(40));
  for (let lag = 41; lag < 999; lag++)
    if (ac[lag] > 0.85 * mx && ac[lag] >= ac[lag - 1] && ac[lag] >= ac[lag + 1]) return rate / lag;
  return 0;
}
for (const [name, [semis]] of Object.entries(presets))
  test(`${name} pitch shift`, () => {
    const rate = 48000,
      f = 220,
      e = new Engine(rate),
      out = [];
    for (let i = 0; i < rate; i++)
      out.push(e.sample(0.5 * Math.sin((2 * Math.PI * f * i) / rate), semis, 0, 0));
    const want = f * 2 ** (semis / 12),
      got = measure(out, rate);
    assert.ok(
      Math.abs(got - want) / want < 0.12,
      `${name}: got ${got.toFixed(1)} Hz, want ~${want.toFixed(1)} Hz`,
    );
  });
