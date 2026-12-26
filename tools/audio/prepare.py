"""Rebuild from the CC0 BigSoundBank recordings (Joseph Sardin, #1109/1110).
Run with Python + NumPy + SciPy and ffmpeg on PATH, from any directory.
"""
from pathlib import Path
import subprocess

import numpy as np
from scipy import signal

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/audio'
FS = 24000
# Measured over the stable segment after contact ends. Each row gives the two
# modes in Hz, their joint loss in dB/s and the extraction passband.
PAIRS = [
    (302.08, 304.99, 1.27, (260, 360)),
    (865.703, 875.263, 1.41, (805, 930)),
    (1628.603, 1644.28, 2.5, (1570, 1700)),
    (2551.68, 2572.07, 4.55, (2520, 2600)),
]


def read(number):
    data = subprocess.check_output([
        'ffmpeg', '-v', 'error', '-i', str(ROOT / f'source-audio/{number}.flac'),
        '-ac', '1', '-ar', str(FS), '-f', 'f32le', '-'])
    return np.frombuffer(data, '<f4').astype(float)


def filtered(x, freq, kind, order=4):
    sos = signal.butter(order, freq, btype=kind, fs=FS, output='sos')
    return signal.sosfiltfilt(sos, x)


def rms(x):
    return np.sqrt(np.mean(x ** 2))


def db(x):
    return 20 * np.log10(x + 1e-12)


def write(name, x):
    assert max(abs(x)) < 1
    pcm = np.rint(x * 32767).astype('<i2')
    # FLAC keeps every sample, so loop points survive; it is about a third the size.
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(FS), '-ac', '1', '-i', '-',
                    '-c:a', 'flac', '-compression_level', '12', str(OUT / (name + '.flac'))],
                   input=pcm.astype('<i2').tobytes(), check=True)
    return pcm.astype(float) / 32768


def strike():
    x = filtered(read(1110), 165, 'highpass')[round(.089 * FS):]
    # Keep the attack and its upper modes, soften the sharp top of the knock.
    x = .58 * x + .42 * filtered(x, 3600, 'lowpass', 2)
    x[:144] *= np.sin(np.linspace(0, np.pi/2, 144)) ** 2
    x[-FS//4:] *= np.cos(np.linspace(0, np.pi/2, FS//4)) ** 2
    x = write('strike', x * (.88 / max(abs(x))))
    print(f'strike {len(x)/FS:.3f}s peak {db(max(abs(x))):.2f} dBFS')


def wrap(x, n, overlap, coherent):
    # The join lies INSIDE the audio. The wrap itself is a contiguous pair
    # of samples from the original recording, with a matching first derivative.
    y = x[overlap:n+overlap].copy()
    a = np.linspace(0, np.pi / 2, overlap)
    power = 2 if coherent else 1
    y[-overlap:] = x[n:n+overlap] * np.cos(a)**power + x[:overlap] * np.sin(a)**power
    # Place the wrap at a stationary point to minimise any residual
    # from fractional-rate interpolation in a device's sample-rate converter.
    k = 1 + np.argmin(np.abs(np.diff(y[:FS//3])))
    return np.roll(y, -k)


def report(name, y):
    x = write(name, y)
    delta = abs(x[-1] - x[0])
    diff = rms(np.diff(x))
    print(f'{name} {len(x)/FS:.6f}s seam step {delta:.7f} ({delta/diff:.3f}x RMS step)')
    assert delta < diff


def rub():
    source = read(1109)
    for i, (low, high, rate, band) in enumerate(PAIRS):
        # Find a common near-integer cycle count without touching pitch.
        lengths = np.arange(round(3.55*FS), round(4.36*FS))
        seconds = lengths / FS
        error = np.sin(np.pi * np.outer([low, high], seconds)) ** 2
        n = lengths[np.argmin(error.sum(axis=0) + .005 * (seconds - 4.1)**2)]
        start = round(5.15 * FS)
        overlap = round(.72 * FS)
        x = filtered(source, band, 'bandpass')[start:start+n+overlap]
        t = np.arange(len(x)) / FS
        # Fit average energy without flattening the beats inside each pair.
        times = np.arange(0, 3.9, .1)
        levels = [db(rms(x[round(s*FS):round((s+.69)*FS)])) for s in times]
        print(f'{band} source {np.polyfit(times, levels, 1)[0]:.2f} dB/s')
        y = wrap(x * 10**(rate*t/20), n, overlap, True)
        # Preserve extra PCM resolution in the quiet modes. Runtime gains
        # restore the balance, separately for the full mix and solo listening.
        report(f'rim-{i}', y * (.8 / max(abs(y))))

    # Real stick noise during the build. Reject pitched squeals and the four
    # resonances so that lifting the stick leaves only free-ringing modes.
    x = filtered(source, (460, 6000), 'bandpass', 8)[FS:round(4.35 * FS)]
    for band in [(775, 975), (1510, 1760), (2430, 2700), (3490, 3750), (4650, 4900)]:
        x = filtered(x, band, 'bandstop')
    # Soften isolated scratches and even out the original crescendo.
    env = np.sqrt(np.maximum(0, filtered(x*x, 3, 'lowpass', 2)))
    x = np.tanh(x / (4 * (env + .0007)))
    report('stick', wrap(x, 3*FS, round(.35*FS), False) * .74)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    strike()
    rub()
    size = sum(p.stat().st_size for p in OUT.glob('*.flac'))
    print(f'{size:,} bytes')
    assert size < 2_500_000
