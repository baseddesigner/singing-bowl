# The Long Note

A calm singing bowl you can play in your browser. Strike it, circle the rim, and listen until the sound is gone.

![The bowl at rest in daylight, and ringing in slate dusk](docs/preview.jpg)

## Playing it

| | Mouse or touch | Keyboard (bowl focused) |
|---|---|---|
| Strike | Click or tap. Hold before letting go to hit harder | Space or Enter |
| Sing | Press on the rim and keep circling. On touch, use the second screen | Hold the right arrow |

You can also hear each of the bowl's four main notes on its own, or sit for one, three or five minutes while the bowl is struck for you.

## Running it

```sh
npm install
npm run dev
```

`npm run build` writes a static site to `dist/`. Paths are relative, so it can be hosted from any folder.

## How it works

- **Sound** (`src/audio.js`): recordings of a real bowl, not a synthesiser. The rim sound is split into its four main notes, each looped separately, so they fade at their own measured rates when you lift the mallet.
- **Bowl** (`src/bowl.js`): a turned profile with hammer marks and patina painted once on the GPU. The rim bends in the shapes a real bowl's rim does, slowed down enough to see.
- **Water** (`src/water.js`): a small ripple simulation driven by the loudness of each note.
- **Light** (`src/sky.js`, `src/stage.js`): daylight at rest, dusk while it rings.

### Rebuilding the audio

Only needed if you change the processing. It requires Python with NumPy and SciPy, plus ffmpeg.

```sh
python3 tools/audio/prepare.py   # source-audio/ to public/audio/
npx playwright install webkit
npm run test:audio               # pitch, pulse, decay, loop joins, clipping
```

## Credits

- Recordings by Joseph Sardin, BigSoundBank, CC0: [struck](https://bigsoundbank.com/tibetan-bowl-struck-s1110.html) and [circled](https://bigsoundbank.com/tibetan-bowl-singing-s1109.html)
- Type: Amarna, with figures from Ysabeau, both under the SIL Open Font License
- 3D: [three.js](https://threejs.org)
