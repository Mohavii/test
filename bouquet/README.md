# I love you, in lilies

A paper-wrapped bouquet of 9 pink lilies on black, drawn entirely from equations. Everything in it is painted with tiny text that says "I love you" in 57 languages.

**Live:** https://mohavii.github.io/test/bouquet/

![The bouquet](preview.png)

Open `index.html` in any modern browser. Drag to turn, scroll or pinch to zoom, or use the arrow keys and +/-. Double-click, or press R, to replay the intro.

## The maths

| Part | Equation |
| --- | --- |
| Lily petals | the midrib's angle from the flower axis is `φ(v) = a + b v^1.4`, so each petal curls back |
| Petal width | `W(v) ∝ v^0.62 (1 - v)^0.62` |
| Flower positions | `ρ = 1.72 √((k + ¼)/9)`, `θ = k π(3 - √5)` (sunflower spiral) |
| Paper wrap | `r(q) = 0.4 + 3.2 q^0.76`, plus sine pleats |
| Stems | cubic Bézier curves swept by a circle |
| Bow | `x = sin πt`, `z = sin 2πt` |
| Letters | Fourier series, `z(t) = Σ cₖ e^(2πikt)` |

## The text effect

The scene is drawn off-screen, then split into small cells. Each cell takes the average colour beneath it and shows a slice of the running text. Depth differences between cells give the dark outlines. A line of text is two cells tall, so the letters stay readable while the flowers stay detailed.

## The intro

Every point also stores its position in the closed bud. The page blends from bud to flower while the stems grow, the paper folds round, and a ribbon ties itself into a bow.

The bow is one ribbon, simulated as cloth. Its shape is a heading that turns with arc length `s`:

- **Wrap:** the heading turns by `s / r`, a circle round the paper.
- **Loop:** the heading is `c(-d + (pi + 2d) S(q))`, where `S` is a smoothstep. As `c` goes from 0 to 1, a straight end curls into a closed teardrop. `d` is found by bisection so that the loop closes.
- **Tail:** the heading falls towards gravity.

That moving shape pulls on a grid of points that move by Verlet integration. Distance constraints keep the weave from stretching, which gives the swing and flutter.

The glowing dust is about 5,000 points. Each one is a formula of its random seed and the time: a double helix round the stems, a puff from each lily, a ring that follows the ribbon, and a burst when the knot tightens.

The look is inspired by `tulip_bouquet.py` from diamondart.dev; the code here is written from scratch.

## FFT smoothing

One hand-written radix-2 FFT in `bouquet.js` does all the smoothing:

- **Letters:** each outline is stored as low-passed Fourier coefficients and rebuilt with an inverse FFT.
- **Petals, leaves and stems:** white noise is low-passed into gentle ruffles and bends.
- **Petal grain:** 2D noise is filtered more along one axis than the other, so the streaks run up the petal.

There are no images, 3D models, fonts or libraries. The letter outlines were derived from the Noto fonts (SIL Open Font License) by `tools/bake_letters.py`.
