# I love you, in tulips

A paper-wrapped bouquet of 15 red tulips on black, drawn entirely from equations. Everything in it is painted with tiny text that says "I love you" in 57 languages, and the petals carry it in larger letters.

**Live:** https://mohavii.github.io/test/tulips/

![The bouquet](preview.png)

Open `index.html` in any modern browser. Drag to turn, scroll or pinch to zoom, or use the arrow keys and +/-.

## The maths

| Part | Equation |
| --- | --- |
| Petal radius | `r(v) = A (1 - (1 - v)^3.1) (1 - c v^2.4)` |
| Petal width | `W(v) = 1.85 A v^0.42 (1 - v)^0.56` |
| Flower positions | `ρ = 1.84 √((k + ¼)/15)`, `θ = k π(3 - √5)` (sunflower spiral) |
| Paper wrap | `r(q) = 0.4 + 3.2 q^0.76`, plus sine pleats |
| Stems | cubic Bézier curves swept by a circle |
| Bow | `x = sin πt`, `z = sin 2πt` |
| Letters | Fourier series, `z(t) = Σ cₖ e^(2πikt)` |

## The text effect

The scene is drawn off-screen, then split into small cells. Each cell takes the average colour beneath it and shows a slice of the running text. Depth differences between cells give the dark outlines.

The look is inspired by `tulip_bouquet.py` from diamondart.dev; the code here is written from scratch.

## FFT smoothing

One hand-written radix-2 FFT in `tulips.js` does all the smoothing:

- **Letters:** each outline is stored as low-passed Fourier coefficients, rebuilt with an inverse FFT, and the large ones are softened with a 2D FFT Gaussian filter. A wider filter makes the glow.
- **Petals, leaves and stems:** white noise is low-passed into gentle ruffles and bends.
- **Petal grain:** 2D noise is filtered more along one axis than the other, so the streaks run up the petal.

There are no images, 3D models, fonts or libraries. The letter outlines were derived from the Noto fonts (SIL Open Font License) by `tools/bake_letters.py`.
