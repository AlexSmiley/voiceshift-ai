package com.voiceshift;

import android.app.*;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.media.*;
import android.os.*;
import android.view.*;
import android.widget.*;

public class MainActivity extends Activity {
  volatile boolean running;
  volatile int pitch;
  volatile float robot, echo;
  volatile short[] waveform = new short[256];
  Thread worker;
  Wave wave;
  Button microphone;
  final Button[] voices = new Button[NAMES.length];

  static final String[] NAMES = {
    "Original", "Male", "Female", "Deep", "Robot", "Alien", "Cartoon", "Demon"
  };
  static final int[] PITCH = {0, -4, 5, -8, 0, 7, 10, -10};
  static final float[] ROBOT = {0, 0, 0, 0, 1, .6f, 0, .4f};
  static final float[] ECHO = {0, 0, 0, 0, 0, .2f, 0, .3f};

  static final int INK = 0xff060a10;
  static final int PANEL = 0xff0f1722;
  static final int WELL = 0xff1a2736;
  static final int LINE = 0x2ba0d0f5;
  static final int DEEP = 0xff3c7fb4;
  static final int SKY = 0xff93d3ff;
  static final int ICE = 0xffe3f4ff;
  static final int TEXT = 0xffe9f3fb;
  static final int MUTED = 0xff92a9bc;

  int dp(float value) {
    return Math.round(value * getResources().getDisplayMetrics().density);
  }

  GradientDrawable fill(int color, float radius) {
    GradientDrawable shape = new GradientDrawable();
    shape.setColor(color);
    shape.setCornerRadius(dp(radius));
    return shape;
  }

  /** A gapped tile. The focused one wears a light blue gradient border, the rest a hairline. */
  LinearLayout tile(LinearLayout parent, boolean focused, float weight) {
    GradientDrawable border;
    if (focused) {
      border = new GradientDrawable(GradientDrawable.Orientation.BL_TR, new int[] {DEEP, SKY, ICE});
      border.setCornerRadius(dp(12));
    } else {
      border = fill(LINE, 12);
    }
    int edge = focused ? dp(2) : Math.max(1, dp(1));
    LayerDrawable background = new LayerDrawable(new Drawable[] {border, fill(PANEL, 11)});
    background.setLayerInset(1, edge, edge, edge, edge);
    LinearLayout tile = new LinearLayout(this);
    tile.setOrientation(LinearLayout.VERTICAL);
    tile.setBackground(background);
    tile.setPadding(dp(16), dp(14), dp(16), dp(16));
    LinearLayout.LayoutParams params =
        new LinearLayout.LayoutParams(-1, weight > 0 ? 0 : -2, weight);
    params.bottomMargin = dp(8);
    parent.addView(tile, params);
    return tile;
  }

  TextView text(String value, int color, float size, String family) {
    TextView view = new TextView(this);
    view.setText(value);
    view.setTextColor(color);
    view.setTextSize(size);
    view.setTypeface(Typeface.create(family, Typeface.NORMAL));
    return view;
  }

  Button button(String label) {
    Button view = new Button(this);
    view.setText(label);
    view.setAllCaps(false);
    view.setTextSize(15);
    view.setStateListAnimator(null);
    view.setMinHeight(dp(48));
    return view;
  }

  void paint(Button view, boolean active) {
    view.setTextColor(active ? 0xff06131f : TEXT);
    view.setBackground(
        new RippleDrawable(ColorStateList.valueOf(0x4493d3ff), fill(active ? SKY : WELL, 8), null));
  }

  public void onCreate(Bundle b) {
    super.onCreate(b);
    getWindow().setStatusBarColor(INK);
    getWindow().setNavigationBarColor(INK);
    LinearLayout l = new LinearLayout(this);
    l.setOrientation(LinearLayout.VERTICAL);
    l.setBackground(
        new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[] {0xff14304c, INK, INK}));
    l.setPadding(dp(8), dp(8), dp(8), 0);
    // Android 15 draws apps behind the system bars, so keep the tiles clear of them.
    l.setOnApplyWindowInsetsListener(
        (v, insets) -> {
          v.setPadding(
              dp(8) + insets.getSystemWindowInsetLeft(),
              dp(8) + insets.getSystemWindowInsetTop(),
              dp(8) + insets.getSystemWindowInsetRight(),
              insets.getSystemWindowInsetBottom());
          return insets;
        });
    setContentView(l);

    LinearLayout stage = tile(l, true, 1);
    stage.addView(text("Change your voice", ICE, 30, "sans-serif-thin"));
    wave = new Wave();
    stage.addView(wave, new LinearLayout.LayoutParams(-1, 0, 1));
    stage.addView(
        text(
            "Use headphones, or the speaker will feed back into the microphone.",
            MUTED,
            14,
            "sans-serif"));

    LinearLayout choices = tile(l, false, 0);
    choices.addView(text("Voice", TEXT, 16, "sans-serif"));
    LinearLayout row = null;
    for (int i = 0; i < NAMES.length; i++) {
      if (i % 2 == 0) {
        row = new LinearLayout(this);
        choices.addView(row);
      }
      final int index = i;
      voices[i] = button(NAMES[i]);
      voices[i].setOnClickListener(v -> choose(index));
      LinearLayout.LayoutParams cell = new LinearLayout.LayoutParams(0, dp(48), 1);
      cell.topMargin = dp(8);
      if (i % 2 == 0) cell.rightMargin = dp(8);
      row.addView(voices[i], cell);
    }
    choose(0);

    LinearLayout session = tile(l, false, 0);
    microphone = button("Start microphone");
    paint(microphone, true);
    session.addView(microphone, new LinearLayout.LayoutParams(-1, dp(52)));
    microphone.setOnClickListener(
        v -> {
          if (running) {
            running = false;
          } else if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO)
              != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] {android.Manifest.permission.RECORD_AUDIO}, 1);
          } else {
            start();
          }
        });
  }

  public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
    if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) start();
  }

  void choose(int index) {
    pitch = PITCH[index];
    robot = ROBOT[index];
    echo = ECHO[index];
    for (int i = 0; i < voices.length; i++) {
      paint(voices[i], i == index);
      voices[i].setSelected(i == index);
    }
  }

  void start() {
    if (worker != null && worker.isAlive()) return;
    running = true;
    microphone.setText("Stop microphone");
    worker =
        new Thread(
            () -> {
              AudioRecord in = null;
              AudioTrack out = null;
              try {
                int rate = 48000;
                int n = Math.max(2048, AudioRecord.getMinBufferSize(rate, 16, 2));
                in = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, 16, 2, n);
                out =
                    new AudioTrack.Builder()
                        .setAudioAttributes(
                            new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_MEDIA)
                                .build())
                        .setAudioFormat(
                            new AudioFormat.Builder()
                                .setSampleRate(rate)
                                .setEncoding(2)
                                .setChannelMask(4)
                                .build())
                        .setBufferSizeInBytes(Math.max(n, AudioTrack.getMinBufferSize(rate, 4, 2)))
                        .setTransferMode(AudioTrack.MODE_STREAM)
                        .build();
                in.startRecording();
                out.play();
                short[] a = new short[256];
                float[] ring = new float[8192], delay = new float[8640];
                int w = 0, e = 0, t = 0;
                double phase = 0;
                while (running) {
                  int count = in.read(a, 0, a.length);
                  if (count <= 0) break;
                  for (int i = 0; i < count; i++) {
                    float x = a[i] / 32768f;
                    ring[w] = x;
                    phase = (phase + 1025 - Math.pow(2, pitch / 12.0)) % 1024;
                    double q = phase / 1024;
                    float y =
                        pitch == 0
                            ? x
                            : (float)
                                (tap(ring, w, 32 + phase) * Math.pow(Math.sin(Math.PI * q), 2)
                                    + tap(ring, w, 32 + (phase + 512) % 1024)
                                        * Math.pow(Math.cos(Math.PI * q), 2));
                    w = (w + 1) % ring.length;
                    y *= 1 - robot + robot * Math.sin(2 * Math.PI * 65 * t++ / rate);
                    float z = delay[e];
                    delay[e] = y + z * .25f;
                    e = (e + 1) % delay.length;
                    a[i] = (short) (32767 * Math.max(-1, Math.min(1, y + echo * z)));
                  }
                  waveform = a.clone();
                  wave.postInvalidate();
                  out.write(a, 0, count);
                }
              } catch (Exception ex) {
                runOnUiThread(() -> Toast.makeText(this, ex.toString(), Toast.LENGTH_LONG).show());
              } finally {
                running = false;
                if (in != null) in.release();
                if (out != null) out.release();
                waveform = new short[256];
                wave.postInvalidate();
                runOnUiThread(() -> microphone.setText("Start microphone"));
              }
            });
    worker.start();
  }

  static float tap(float[] b, int w, double d) {
    double a = (w - d + b.length) % b.length;
    int i = (int) a;
    return (float) (b[i] * (1 - a + i) + b[(i + 1) % b.length] * (a - i));
  }

  protected void onStop() {
    running = false;
    super.onStop();
  }

  class Wave extends View {
    Paint p = new Paint();

    Wave() {
      super(MainActivity.this);
    }

    protected void onDraw(Canvas c) {
      short[] a = waveform;
      int bars = Math.max(1, getWidth() / dp(5));
      float middle = getHeight() / 2f;
      p.setStrokeWidth(dp(2));
      for (int i = 0; i < bars; i++) {
        float loud = 0;
        int from = i * a.length / bars;
        int to = Math.max(from + 1, (i + 1) * a.length / bars);
        for (int j = from; j < to && j < a.length; j++)
          loud = Math.max(loud, Math.abs(a[j]) / 32768f);
        float half = Math.max(dp(1), (float) Math.sqrt(loud) * getHeight() * .46f);
        p.setColor(loud > .25f ? ICE : loud > .002f ? SKY : DEEP);
        float x = (i + .5f) * getWidth() / bars;
        c.drawLine(x, middle - half, x, middle + half, p);
      }
    }
  }
}
