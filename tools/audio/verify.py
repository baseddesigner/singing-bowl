"""Run: python tools/audio/verify.py [chromium|webkit] [sample-rate].
Requires Node + Playwright, Python + NumPy + SciPy. Optional BROWSER_PATH.
"""
import subprocess
import sys
import numpy as np
from scipy import signal

from prepare import PAIRS, OUT, ROOT, db, filtered, read, rms

browser = sys.argv[1] if len(sys.argv) > 1 else 'chromium'
fs = int(sys.argv[2]) if len(sys.argv) > 2 else 48000
raw = subprocess.check_output(['node', 'tools/audio/render.mjs', browser, str(fs)],
                              cwd=ROOT, timeout=50)
stereo = np.frombuffer(raw, '<f4').reshape(2, 28*fs).astype(float)
x = stereo.mean(axis=0)


def cut(a, b):
    return x[round(a*fs):round(b*fs)]


def spectrum(x, rate, bins):
    return np.abs(np.fft.rfft(x * np.hanning(len(x)), n=round(rate*bins))) * 4 / len(x)


def slope(x, rate):
    points = np.arange(0, 5.5, .15)
    levels = [db(rms(x[round(t*rate):round((t+.69)*rate)])) for t in points]
    return np.polyfit(points, levels, 1)[0]


def check():
    print(browser, fs)
    peak = np.max(np.abs(stereo))
    true_peak = max(np.max(np.abs(signal.resample_poly(ch, 4, 1))) for ch in stereo[:, 23*fs:27*fs])
    print(f'peak {peak:.4f}, 4x oversampled stress peak {true_peak:.4f}')
    assert peak < 1 and true_peak < 1
    print('attack, choke, 2.5s rub, sustained rub, muted, final damp RMS dBFS',
          *[round(db(rms(cut(a, b))), 2) for a, b in [
              (.02, .10), (1.45, 1.59), (3.93, 4.27), (7, 10.5), (26.68, 26.78), (27.8, 28)]])
    assert rms(cut(1.45, 1.59)) < .001 and rms(cut(26.68, 26.78)) < .00001
    assert rms(cut(.02, .1)) > .05 and rms(cut(27.8, 28)) < .001
    rub = cut(3.1, 10.6)
    spec = spectrum(rub, fs, 50)
    source = read(1109)
    for i, (low, high, _, band) in enumerate(PAIRS):
        peaks = []
        for f in [low, high]:
            start = round(50*f)-40
            k = start + np.argmax(spec[start:start+81])
            peaks.append(float(k/50))
            assert abs(f - k/50) < .1
        ref = filtered(source, band, 'bandpass')
        ref_rate = slope(ref[round(5.3*24000):], 24000)
        sos = signal.butter(5, band, btype='bandpass', fs=fs, output='sos')
        out = signal.sosfiltfilt(sos, x)
        tail_rate = slope(out[round(10.75*fs):], fs)
        solo = 18.55 + i*.8
        seg = slice(round((solo+.29)*fs), round((solo+.77)*fs))
        purity = db(rms(out[seg])/rms(x[seg]))
        print(f'{peaks} Hz, source {ref_rate:.2f} vs release {tail_rate:.2f} dB/s, '
              f'solo {db(rms(x[seg])):.1f} dBFS ({purity:.2f} dB in band)')
        assert abs(ref_rate-tail_rate) < .25 and abs(purity) < 1
        if not i:
            env = abs(signal.hilbert(out[round(3.1*fs):round(10.6*fs)]))
            beat = spectrum(env-env.mean(), fs, 100)
            hz = (np.argmax(beat[200:400])+200)/100
            print(f'envelope beat {hz:.2f} Hz')
            assert abs(hz-2.91) < .04
    print('release full mix', round(slope(cut(10.75, 17.45), fs), 2), 'dB/s')
    # Look for extra broadband transients at the actual device-rate wraps.
    # Only the faint contact texture should have much output above 7 kHz.
    high = signal.sosfiltfilt(signal.butter(8, 7000, fs=fs, btype='highpass', output='sos'), x)
    baseline = np.quantile(abs(high[3*fs:10*fs]), .999)
    wrap_peaks = []
    for path in sorted(OUT.glob('*.flac')):
        if path.stem == 'strike':
            continue
        rate = 24000
        pcm = np.frombuffer(subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(path), '-f', 's16le', '-']), '<i2')
        # Compare third differences spanning the wrap to internal curvature.
        samples = pcm.astype(float)/32768
        step = abs(samples[0] - samples[-1])
        edge = np.max(abs(np.diff(np.r_[samples[-3:], samples[:3]], n=3)))
        ratio = edge / rms(np.diff(samples, n=3))
        print(f'{path.stem}: wrap Δ {step:.7f}, third difference {ratio:.2f}x RMS')
        assert step < .0002 and ratio < 6
        for repeat in (1, 2):
            time = 1.6 + repeat*len(samples)/rate
            wrap_peaks.append(max(abs(high[round((time-.005)*fs):round((time+.005)*fs)])))
    print(f'7 kHz+ peak near rendered wraps {db(max(wrap_peaks)):.1f} dBFS, '
          f'overall 99.9th percentile {db(baseline):.1f} dBFS')
    assert max(wrap_peaks) < 3*baseline


check()
