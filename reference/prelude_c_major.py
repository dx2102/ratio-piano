# %%
import random
import numpy as np
import scipy
import matplotlib.pyplot as plt
%config InlineBackend.figure_format = 'retina'
from IPython.display import Audio, display

def approx(ratio, edo):
    # approximate a freq ratio to 12 edo
    if edo is None:
        return ratio
    semitone = np.log2(ratio) * edo
    semitone = round(semitone)
    return 2 ** (semitone / edo)

print(approx(3/2, None))
print(approx(3/2, 12))
print(approx(3/2, 31))

# %%

base_freq = 261.63
beat_duration = 0.2
sample_rate = 44100

song = [
    1, 5/4, 3/2, 2, 5/2, 3/2, 2, 5/2,
    1, 5/4, 3/2, 2, 5/2, 3/2, 2, 5/2,
    1, 9/8, 5/3, 9/4, 8/3, 5/3, 9/4, 8/3,
    1, 9/8, 5/3, 9/4, 8/3, 5/3, 9/4, 8/3,
    15/16, 9/8, 3/2, 9/4, 8/3, 3/2, 9/4, 8/3,
    15/16, 9/8, 3/2, 9/4, 8/3, 3/2, 9/4, 8/3,
    1, 5/4, 3/2, 2, 5/2, 3/2, 2, 5/2,
    1, 5/4, 3/2, 2, 5/2, 3/2, 2, 5/2,

    1, 5/4, 5/3, 5/2, 10/3, 5/3, 5/2, 10/3,
    1, 5/4, 5/3, 5/2, 10/3, 5/3, 5/2, 10/3,
    1, 9/8, 7/5, 5/3, 9/4, 7/5, 5/3, 9/4,
    1, 9/8, 7/5, 5/3, 9/4, 7/5, 5/3, 9/4,
    15/16, 9/8, 3/2, 9/4, 3, 3/2, 9/4, 3,
    15/16, 9/8, 3/2, 9/4, 3, 3/2, 9/4, 3,
    15/16, 1, 5/4, 3/2, 2, 5/4, 3/2, 2,
    15/16, 1, 5/4, 3/2, 2, 5/4, 3/2, 2,

    5/6, 1, 5/4, 3/2, 2, 5/4, 3/2, 2,
    5/6, 1, 5/4, 3/2, 2, 5/4, 3/2, 2,
    9/16, 5/6, 9/8, 7/5, 2, 9/8, 7/5, 2,
    9/16, 5/6, 9/8, 7/5, 2, 9/8, 7/5, 2,
    3/4, 15/16, 9/8, 3/2, 15/8, 9/8, 3/2, 15/8,
    3/4, 15/16, 9/8, 3/2, 15/8, 9/8, 3/2, 15/8,

    3/4, 9/10, 5/4, 3/2, 21/10, 5/4, 3/2, 21/10,
    3/4, 9/10, 5/4, 3/2, 21/10, 5/4, 3/2, 21/10,
    2/3, 5/6, 9/8, 5/3, 9/4, 9/8, 5/3, 9/4,
    2/3, 5/6, 9/8, 5/3, 9/4, 9/8, 5/3, 9/4,
    2/3, 4/5, 9/8, 4/3, 15/8, 9/8, 4/3, 15/8,
    2/3, 4/5, 9/8, 4/3, 15/8, 9/8, 4/3, 15/8,
    5/8, 3/4, 1, 3/2, 2, 1, 3/2, 2,
    5/8, 3/4, 1, 3/2, 2, 1, 3/2, 2,

    5/8, 2/3, 5/6, 1, 4/3, 5/6, 1, 4/3,
    5/8, 2/3, 5/6, 1, 4/3, 5/6, 1, 4/3,
    5/9, 2/3, 5/6, 1, 4/3, 5/6, 1, 4/3,
    5/9, 2/3, 5/6, 1, 4/3, 5/6, 1, 4/3,
    3/8, 9/16, 3/4, 15/16, 4/3, 3/4, 15/16, 4/3,
    3/8, 9/16, 3/4, 15/16, 4/3, 3/4, 15/16, 4/3,
    1/2, 5/8, 3/4, 1, 5/4, 3/4, 1, 5/4,
    1/2, 5/8, 3/4, 1, 5/4, 3/4, 1, 5/4,

    1/2, 3/4, 9/10, 1, 5/4, 9/10, 1, 5/4,
    1/2, 3/4, 9/10, 1, 5/4, 9/10, 1, 5/4,
    1/3, 2/3, 5/6, 1, 5/4, 5/6, 1, 5/4,
    1/3, 2/3, 5/6, 1, 5/4, 5/6, 1, 5/4,
    7/20, 1/2, 5/6, 1, 6/5, 5/6, 1, 6/5,
    7/20, 1/2, 5/6, 1, 6/5, 5/6, 1, 6/5,
    2/5, 2/3, 15/16, 1, 9/8, 15/16, 1, 9/8,
    2/5, 2/3, 15/16, 1, 9/8, 15/16, 1, 9/8,

    3/8, 2/3, 3/4, 15/16, 9/8, 3/4, 15/16, 9/8,
    3/8, 2/3, 3/4, 15/16, 9/8, 3/4, 15/16, 9/8,
    3/8, 5/8, 3/4, 1, 5/4, 3/4, 1, 5/4,
    3/8, 5/8, 3/4, 1, 5/4, 3/4, 1, 5/4,
    3/8, 9/16, 3/4, 1, 4/3, 3/4, 1, 4/3,
    3/8, 9/16, 3/4, 1, 4/3, 3/4, 1, 4/3,
    3/8, 9/16, 3/4, 15/16, 4/3, 3/4, 15/16, 4/3,
    3/8, 9/16, 3/4, 15/16, 4/3, 3/4, 15/16, 4/3,

    3/8, 3/5, 5/6, 1, 7/5, 5/6, 1, 7/5,
    3/8, 3/5, 5/6, 1, 7/5, 5/6, 1, 7/5,
    3/8, 5/8, 3/4, 1, 3/2, 3/4, 1, 3/2,
    3/8, 5/8, 3/4, 1, 3/2, 3/4, 1, 3/2,
    3/8, 9/16, 3/4, 1, 4/3, 3/4, 1, 4/3,
    3/8, 9/16, 3/4, 1, 4/3, 3/4, 1, 4/3,
    3/8, 9/16, 3/4, 15/16, 4/3, 3/4, 15/16, 4/3,
    3/8, 9/16, 3/4, 15/16, 4/3, 3/4, 15/16, 4/3,

    1/4, 1/2, 3/4, 9/10, 5/4, 3/4, 9/10, 5/4,
    1/4, 1/2, 3/4, 9/10, 5/4, 3/4, 9/10, 5/4,
    1/4, 1/2, 2/3, 5/6, 1, 4/3, 1, 5/6,
    1, 5/6, 2/3, 5/6, 2/3, 5/9, 2/3, 5/9,
    1/4, 15/32, 3/2, 15/8, 9/4, 8/3, 9/4, 15/8,
    9/4, 15/8, 3/2, 15/8, 9/8, 4/3, 5/4, 9/8,
    1,
]

replace_dict = {
    # 9/10: 7/8,
    # 9/8: 10/9,
    # 9/4: 20/9,
    # 9/16: 5/9,
}
for i in range(len(song)):
    if song[i] in replace_dict:
        song[i] = replace_dict[song[i]]

piano = {}
N = 16
for i in range(1, N):
    piano[i] = 0.3 ** i
for i in range(1, N, 2):
    piano[i] += 0.5 ** i
# for i in range(1, N):
#     piano[i] = 0.5 ** i
# for i in range(3, N, 3):
#     piano[i] *= 0


print(piano)

def render(song, edo=None):
    audio = np.zeros(int(sample_rate * beat_duration * (len(song) + 9)))

    for i, ratio in enumerate(song):
        note_duration = 6 * beat_duration
        t = np.linspace(0, note_duration, int(sample_rate * note_duration), endpoint=False)
        waves = 0 * t

        ratio = approx(ratio, edo)

        if ratio == 0:
            continue

        freq = base_freq * ratio
        # freq = base_freq * (1 / ratio)

        for harmonic, amp0 in piano.items():
            # phase = np.random.uniform(0, 0.25 * np.pi)
            phase = 0
            f = freq * harmonic
            if f > 261 * 80:
                raise ValueError(f"Frequency too high.")

            wave = amp0 * np.sin(2 * np.pi * f * t + phase)
            # triangle
            # wave = amp0 * scipy.signal.sawtooth(2 * np.pi * f * t + phase, 0.5)

            attack = int(sample_rate / freq * 0.5)
            decay = int(4 * beat_duration * sample_rate)
            wave[:attack] *= np.linspace(0, 1, attack)
            wave[-decay:] *= np.linspace(1, 0, decay)
            waves += wave
        waves *= 0.16 ** t

        dist = (len(song) - i) / 16
        if dist <= 1:
            waves *= (dist + 0.7) / 2

        start = int(i * sample_rate * beat_duration)
        end = start + len(waves)
        audio[start:end] += waves
    return audio

audio = render(song, edo=None)
display(Audio(audio, rate=sample_rate))
