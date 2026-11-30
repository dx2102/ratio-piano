# %%
import random
import numpy as np
import scipy
import matplotlib.pyplot as plt
%config InlineBackend.figure_format = 'retina'
from IPython.display import Audio

def approx(ratio, edo):
    # approximate a freq ratio to 12 edo
    if edo is None:
        return ratio
    semitone = np.log2(ratio) * edo
    semitone = round(semitone)
    return 2 ** (semitone / edo)
print(approx(3/2, 12))

sample_rate = 44100

base_freq = 329.62
beat_duration = 0.6
edo = None
allow_detune = True

piano = {1: 1}

def build_wavetable():
    # build a wavetable of a single cycle
    duration = 1 / base_freq
    t = np.linspace(0, duration, 2000, endpoint=False)  # no endpoint: the endpoint is point 0 of the next period
    wave = 0 * t
    for harmonic, amp0 in piano.items():
        wave += (1 / harmonic ** 0.1) * amp0 * (
            np.sin(2 * np.pi * base_freq * harmonic * t)
            # triangle
            # scipy.signal.sawtooth(2 * np.pi * base_freq * harmonic * t, 0)
        )
    # some convolution to smooth it
    # kernel_size = 20
    # for _ in range(20):
    #     kernel = np.ones(kernel_size) / kernel_size
    #     wave_pad = np.pad(wave, (kernel_size // 2, kernel_size // 2), mode='wrap')
    #     wave = np.convolve(wave_pad, kernel, mode='valid')
    return wave

def build_wavetable2():
    duration = 1 / base_freq
    t = np.linspace(0, duration, 1000, endpoint=False)
    wave = np.cos(2 * np.pi * base_freq * t) ** 7
    print("mean:", wave.mean())
    wave -= wave.mean()
    return wave


piano = {}
N = 13
for i in range(1, N):
    piano[i] = 0.5 ** i
for i in range(1, N, 2):
    piano[i] += 0.6 ** i
s = sum(piano.values())
for i in piano:
    piano[i] /= s
wavetable1 = build_wavetable()

piano = {}
N = 17
for i in range(1, N):
    piano[i] = 0.5 ** i
# for i in range(3, N, 3):
#     piano[i] *= 0.05
# piano[2] *= 1.5
# piano[4] *= 1.5
s = sum(piano.values())
for i in piano:
    piano[i] /= s
wavetable2 = build_wavetable()
wavetables = [wavetable1, wavetable2]

plt.plot(wavetable1)
plt.show()

# %%
# === Precompute the decay envelope (outside render, once for everything) ===
MAX_DURATION_SEC = 4.0
_decay_len = int(sample_rate * MAX_DURATION_SEC)
_decay_envelope = 0.02 ** np.linspace(0, MAX_DURATION_SEC, _decay_len, endpoint=False)  # shape: (_decay_len,

WAVETABLE_LEN = len(wavetables[0])

def dist_multiple(x, n):
    '''
    the distance between x and a multiple of n
    '''
    remainder = x % n
    return min(remainder, n - remainder)

def render(song):
    if edo is not None:
        print(f"==== WITH EDO: {edo} ====")

    audio = np.zeros(int(sample_rate * beat_duration))
    max_end_time = 0
    duration = 1 * beat_duration

    for j, part in enumerate(song):
        now = 0
        detune = 1

        wavetable = wavetables[j % len(wavetables)]

        for i, item in enumerate(part):
            if isinstance(item, list) and len(item) == 1:
                duration = item[0] * beat_duration
                continue
            if isinstance(item, dict):
                if 'detune' in item and allow_detune:
                    detune *= item['detune']
                continue
            if isinstance(item, float) or isinstance(item, int):
                item = [item]
            assert isinstance(item, list)

            for j, ratio in enumerate(item):
                if ratio == 0:
                    continue

                # note_duration = 0.8 * duration
                note_duration = duration + 2 * beat_duration
                freq = base_freq * approx(ratio * detune, edo)
                if freq > 220 * 16:
                    raise ValueError(f"Frequency {freq} is too high")

                n_samples = int(sample_rate * note_duration)

                # === Fast wavetable lookup: integer indexing instead of np.interp ===
                samples_per_cycle = sample_rate / freq
                # position in the wavetable for each sample (float)
                phase = np.arange(n_samples) % samples_per_cycle
                # map to wavetable indices (linear interpolation version)
                idx_f = phase * (WAVETABLE_LEN / samples_per_cycle)
                idx0 = idx_f.astype(np.int32) % WAVETABLE_LEN
                idx1 = (idx0 + 1) % WAVETABLE_LEN
                frac = idx_f - np.floor(idx_f)
                wave = wavetable[idx0] + frac * (wavetable[idx1] - wavetable[idx0])

                # === Use the precomputed decay envelope (a slice, no extra allocation) ===
                wave *= _decay_envelope[:n_samples]

                wave[:50] *= np.linspace(0, 1, 50)
                wave[-1000:] *= np.linspace(1, 0, 1000)

                # === Accented beats ===
                if dist_multiple(now / beat_duration, 8) <= 0.01:
                    wave *= 1.5
                elif dist_multiple(now / beat_duration, 4) <= 0.01:
                    wave *= 1.25

                # write into audio buffer
                start = int(sample_rate * now)
                end = start + n_samples
                max_end_time = max(max_end_time, end)
                if end > len(audio):
                    audio = np.concatenate((audio, np.zeros(end - len(audio) + len(audio))))
                audio[start:end] += wave

            now += duration

    audio[:10000] *= np.linspace(1.01, 1, 10000)
    audio = audio[:max_end_time + int(sample_rate * 0.5)]

    # some reverb (delay)
    # rng = np.random.default_rng(42)
    # audio, audio_copy = audio.copy(), audio.copy()
    # for i in range(1, 32+1):
    #     delay = int(i * 0.5 * beat_duration * sample_rate * rng.uniform(0.96, 0.99))
    #     audio[delay:] += 0.05 * (0.9**i) * audio_copy[:-delay]

    # fade out
    audio[-40000:] *= np.linspace(1, 0, 40000)

    return audio

# %%
# 9/8 * 6/5 = 27/20 = 1.35
# 4/3 * 7/6 = 14/9
# 4/3 * 6/5 = 8/5
# (15/8) / (4/3) = 45/32
# 10/9 * 5/4 = 25/18
# 9/8 * 5/4 = 45/32

# %%

base_freq = 220 * 2**(3/12)
# beat_duration = 0.35
# beat_duration = 0.27
beat_duration = 0.144


# [part1, part2, part1, part2, ...], alternate for each sentence
song = [[
    [1],
    2, 6/5, 9/8, 6/5, 1, 6/5, 9/8, 6/5,
    2, 6/5, 9/8, 6/5, 1, 6/5, 9/8, 6/5,
    8/5, 4/3, 5/4, 4/3, 1, 4/3, 5/4, 4/3,
    8/5, 4/3, 5/4, 4/3, 1, 4/3, 5/4, 4/3,
    15/8, 4/3, 6/5, 4/3, 9/8, 4/3, 6/5, 4/3,
    15/8, 4/3, 6/5, 4/3, 9/8, 4/3, 6/5, 4/3,
    2, 3/2, 4/3, 3/2, 6/5, 3/2, 4/3, 3/2,
    2, 3/2, 4/3, 3/2, 6/5, 3/2, 4/3, 3/2,

    12/5, 8/5, 3/2, 8/5, 6/5, 8/5, 3/2, 8/5,
    12/5, 8/5, 3/2, 8/5, 6/5, 8/5, 3/2, 8/5,
    9/4, 7/5, 5/4, 7/5, 9/8, 7/5, 5/4, 7/5,
    9/4, 7/5, 5/4, 7/5, 9/8, 7/5, 5/4, 7/5,
    9/4, 3/2, 7/5, 3/2, 9/8, 3/2, 7/5, 3/2,
    9/4, 3/2, 7/5, 3/2, 9/8, 3/2, 7/5, 3/2,
    2, 5/4, 9/8, 5/4, 1, 5/4, 9/8, 5/4,
    2, 5/4, 9/8, 5/4, 1, 5/4, 9/8, 5/4,

    2, 4/3, 5/4, 4/3, 1, 4/3, 5/4, 4/3,
    2, 4/3, 5/4, 4/3, 1, 4/3, 5/4, 4/3,
    16/9, 4/3, 6/5, 4/3, 9/8, 4/3, 6/5, 4/3,
    16/9, 4/3, 6/5, 4/3, 9/8, 4/3, 6/5, 4/3,
    9/5, 3/2, 4/3, 3/2, 6/5, 3/2, 4/3, 3/2,
    9/5, 3/2, 4/3, 3/2, 6/5, 3/2, 4/3, 3/2,
    8/5, 3/2, 4/3, 3/2, 6/5, 3/2, 4/3, 3/2,
    8/5, 3/2, 4/3, 3/2, 6/5, 3/2, 4/3, 3/2,

    8/5, 10/9, 1, 10/9, 8/9, 10/9, 1, 10/9,
    8/5, 10/9, 1, 10/9, 8/9, 10/9, 1, 10/9,
    3/2, 9/10, 4/5, 9/10, 6/5, 9/10, 4/5, 9/10,
    3/2, 9/10, 4/5, 9/10, 6/5, 9/10, 4/5, 9/10,
    4/3, 1, 14/15, 1, 5/6, 1, 14/15, 1,
    4/3, 1, 14/15, 1, 5/6, 1, 14/15, 1,
    4/3, 10/9, 1, 10/9, 14/15, 10/9, 1, 10/9,
    4/3, 10/9, 1, 10/9, 14/15, 10/9, 1, 10/9,

    4/3, 10/9, 1, 10/9, 14/15, 10/9, 1, 10/9,
    4/3, 10/9, 1, 10/9, 14/15, 10/9, 1, 10/9,
    6/5, 1, 15/16, 1, 3/4, 1, 15/16, 1,
    6/5, 1, 15/16, 1, 3/4, 1, 15/16, 1,
    2/3, 7/6, 10/9, 7/6, 4/3, 7/6, 10/9, 7/6,
    2/3, 7/6, 10/9, 7/6, 4/3, 7/6, 10/9, 7/6,
    7/10, 1, 14/15, 1, 7/6, 1, 14/15, 1,
    7/10, 1, 14/15, 1, 7/6, 1, 14/15, 1,

    6/5, 1, 15/16, 1, 3/4, 1, 15/16, 1,
    6/5, 1, 15/16, 1, 3/4, 1, 15/16, 1,
    17/12, 1, 15/16, 1, 5/6, 1, 15/16, 1,
    17/12, 1, 15/16, 1, 5/6, 1, 15/16, 1,
    3/2, 1, 15/16, 1, 9/8, 1, 15/16, 1,
    3/2, 1, 15/16, 1, 9/8, 1, 15/16, 1,
    8/5, 1, 15/16, 1, 9/8, 1, 15/16, 1,
    8/5, 1, 15/16, 1, 9/8, 1, 15/16, 1,

    3/8, 15/32, 9/16, 2/3, 4/5, 2/3, 5/8, 2/3,
    15/16, 2/3, 9/8, 15/16, 4/5, 2/3, 5/8, 2/3,
    3/8, 1/2, 3/5, 3/4, 1, 3/4, 7/10, 3/4,
    6/5, 1, 3/2, 6/5, 1, 5/6, 3/4, 5/6,
    3/8, 5/12, 5/7, 1, 6/5, 1, 15/16, 1,
    10/7, 1, 5/3, 10/7, 6/5, 1, 15/16, 1,

    [4], 3/8, [1], 9/4, 2, 9/4, 12/5,
    2, 15/8, 2, 5/3, 2, 15/8, 2, 9/4,
    15/8, 5/3, 15/8, 3/2, 15/8, 5/3, 15/8, 2,
    5/3, 3/2, 5/3, 10/7, 5/3, 3/2, 5/3, 15/8,
    3/2, 7/5, 3/2, 9/8, 3/2, 4/3, 3/2, 8/5,

    4/3, 6/5, 4/3, 9/8, 4/3, 6/5, 4/3, 3/2,
    6/5, 9/8, 6/5, 1, 6/5, 9/8, 6/5, 4/3,
    9/8, 1, 9/8, 15/16, 9/8, 1, 9/8, 6/5,
    1, 15/16, 1, 3/4, 1, 15/16, 1, 4/5,

    4/3, 6/5, 4/3, 3/4, 6/5, 9/8, 6/5, 2/3,
    9/8, 1, 9/8, 3/5, 1, 15/16, 1, 4/5,
    2/3, 3/5, 2/3, 3/4, 3/5, 9/16, 3/5, 2/3,
    9/16, 1/2, 9/16, [1/4], 1/4, 3/8, 7/8, 1, [4], 5/4,

    [8], 0,
    [4], 1, [2], 9/8, 5/4, [1], 4/3, 3/2, 8/5, 9/5,
    [1/2], 2, 9/5, 8/5, 3/2, [4], 4/3,
    [2], 3/2, 5/4, [1/2], 4/3, 5/4, [5], 4/3,

    [4], 3/2, 4/3,
    [4], 5/4, 0,
    [4], 4/3, 3/2,
    [2], 8/5, 3/2, 4/3, 6/5,
    [1], 9/8, 6/5, 4/3, 9/8, 6/5, 4/3, [4], 20/21,

    [1], 0, 1/2, 15/16, 9/8, 4/3, 8/5, 3/2, 4/3,
    [1], 15/8, 4/3, 20/9, 4/3, 15/8, 8/5, 3/2, 4/3,
    [1], 5/4, 21/10, 9/5, 3/2, 2, 8/5, 4/3, 8/5,
    [1], 3/2, 9/5, 3/2, 5/4, 8/5, 4/3, 10/9, 4/3,
    [1], 5/4, 3/2, 5/4, 1, 4/3, 9/8, 15/16, 9/8,

    [1], 1/4, 3/8, 1/2, 9/16, 5/8, 3/4, 7/8, 3/4,
    [1], 4/5, 1, 4/3, 10/9, 4/3, 8/5, 2, 15/8,
    [2], 2, 3/2, 4/3, 10/9,
    [8], 5/4,



], [
    [1],
    1, 3/2, 4/3, 3/2, 6/5, 3/2, 4/3, 3/2,
    1, 3/2, 4/3, 3/2, 6/5, 3/2, 4/3, 3/2,
    1, 8/5, 3/2, 8/5, 4/3, 8/5, 3/2, 8/5,
    1, 8/5, 3/2, 8/5, 4/3, 8/5, 3/2, 8/5,
    1, 8/5, 3/2, 8/5, 4/3, 8/5, 3/2, 8/5,
    1, 8/5, 3/2, 8/5, 4/3, 8/5, 3/2, 8/5,
    1, 6/5, 9/8, 6/5, 3/2, 6/5, 9/8, 6/5,
    1, 6/5, 9/8, 6/5, 3/2, 6/5, 9/8, 6/5,

    1, 2, 9/5, 2, 8/5, 2, 9/5, 2,
    1, 2, 9/5, 2, 8/5, 2, 9/5, 2,
    1, 5/3, 3/2, 5/3, 17/12, 5/3, 3/2, 5/3,
    1, 5/3, 3/2, 5/3, 17/12, 5/3, 3/2, 5/3,
    9/10, 9/5, 5/3, 9/5, 3/2, 9/5, 5/3, 9/5,
    9/10, 9/5, 5/3, 9/5, 3/2, 9/5, 5/3, 9/5,
    8/9, 3/2, 4/3, 3/2, 5/4, 3/2, 4/3, 3/2,
    8/9, 3/2, 4/3, 3/2, 5/4, 3/2, 4/3, 3/2,

    4/5, 8/5, 3/2, 8/5, 4/3, 8/5, 3/2, 8/5,
    4/5, 8/5, 3/2, 8/5, 4/3, 8/5, 3/2, 8/5,
    4/5, 10/9, 1, 10/9, 4/3, 10/9, 1, 10/9,
    4/5, 10/9, 1, 10/9, 4/3, 10/9, 1, 10/9,
    3/4, 6/5, 9/8, 6/5, 3/2, 6/5, 9/8, 6/5,
    3/4, 6/5, 9/8, 6/5, 3/2, 6/5, 9/8, 6/5,
    1, 6/5, 9/8, 6/5, 8/5, 6/5, 9/8, 6/5,
    1, 6/5, 9/8, 6/5, 8/5, 6/5, 9/8, 6/5,

    10/9, 4/3, 6/5, 4/3, 8/5, 4/3, 6/5, 4/3,
    10/9, 4/3, 6/5, 4/3, 8/5, 4/3, 6/5, 4/3,
    6/5, 3/2, 4/3, 3/2, 8/5, 3/2, 4/3, 3/2,
    6/5, 3/2, 4/3, 3/2, 8/5, 3/2, 4/3, 3/2,
    6/5, 5/3, 3/2, 5/3, 4/3, 5/3, 3/2, 5/3,
    6/5, 5/3, 3/2, 5/3, 4/3, 5/3, 3/2, 5/3,
    10/9, 4/3, 6/5, 4/3, 8/5, 4/3, 6/5, 4/3,
    10/9, 4/3, 6/5, 4/3, 8/5, 4/3, 6/5, 4/3,

    1, 4/3, 5/4, 4/3, 8/5, 4/3, 5/4, 4/3,
    1, 4/3, 5/4, 4/3, 8/5, 4/3, 5/4, 4/3,
    1, 6/5, 10/9, 6/5, 4/3, 6/5, 10/9, 6/5,
    8/9, 6/5, 10/9, 6/5, 4/3, 6/5, 10/9, 6/5,
    4/5, 1, 9/10, 1, 9/8, 1, 9/10, 1,
    4/5, 1, 9/10, 1, 9/8, 1, 9/10, 1,
    5/6, 7/6, 9/8, 7/6, 1, 7/6, 9/8, 7/6,
    5/6, 7/6, 9/8, 7/6, 1, 7/6, 9/8, 7/6,

    3/4, 6/5, 9/8, 6/5, 3/2, 6/5, 9/8, 6/5,
    3/4, 6/5, 9/8, 6/5, 3/2, 6/5, 9/8, 6/5,
    3/4, 6/5, 9/8, 6/5, 1, 6/5, 9/8, 6/5,
    3/4, 6/5, 9/8, 6/5, 1, 6/5, 9/8, 6/5,
    3/4, 6/5, 9/8, 6/5, 4/3, 6/5, 9/8, 6/5,
    3/4, 6/5, 9/8, 6/5, 4/3, 6/5, 9/8, 6/5,
    3/4, 6/5, 9/8, 6/5, 4/3, 6/5, 9/8, 6/5,
    3/4, 6/5, 9/8, 6/5, 4/3, 6/5, 9/8, 6/5,
]]

replace_dict = {
    # 4/3: 27/20,
}
def try_replace(x):
    return replace_dict.get(x, x)
for part in song:
    for i in range(len(part)):
        if type(part[i]) in (int, float):
            part[i] = try_replace(part[i])
        elif isinstance(part[i], list) and len(part[i]) >= 2:
            part[i] = [try_replace(x) for x in part[i]]

part = song[1]
for i in range(len(part)):
    k = 1/2
    if type(part[i]) in (int, float):
        part[i] = part[i] * k
    elif isinstance(part[i], list) and len(part[i]) >= 2:
        part[i] = [x * k for x in part[i]]

edo = None
audio = render(song)

Audio(audio, rate=sample_rate)
