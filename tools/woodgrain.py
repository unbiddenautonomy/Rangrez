# Generates public/wood.jpg, the tileable grayscale wood grain used by the Wood theme.
# Grain lines are level sets of a phase field: rings (N*y) warped by periodic noise,
# with Gaussian bumps that close the lines into knots. Run: python3 tools/woodgrain.py
import numpy as np
from PIL import Image, ImageFilter
rng = np.random.default_rng(7)
W, H = 768, 512
x = np.arange(W)/W; y = np.arange(H)/H
X, Y = np.meshgrid(x, y)
TAU = 2*np.pi
def fbm(octaves, kx_max, ky_max, amp_decay=.55):
    # periodic noise: sum of plane waves with integer wave numbers so the tile wraps
    out = np.zeros_like(X); a = 1.0
    for o in range(octaves):
        for _ in range(6):
            kx = rng.integers(0, kx_max*(o+1)+1); ky = rng.integers(-ky_max*(o+1), ky_max*(o+1)+1)
            if kx == 0 and ky == 0: continue
            out += a*np.sin(TAU*(kx*X + ky*Y) + rng.uniform(0, TAU))/6
        a *= amp_decay
    return out
N = 20                                  # growth rings across the tile height
phase = N*Y
phase += 2.2*fbm(4, 1, 1)              # long, slow undulation of the grain
phase += 0.35*fbm(3, 3, 2) + 0.06*fbm(3, 12, 6)             # smaller wobble
# knots: Gaussian bumps in the phase field. Grain lines are level sets of phase,
# so a strong bump closes them into nested ovals around the knot and bends the
# neighbouring lines around it, as in real wood.
knots = [(.24, .32, 4.0, .04, 2.4), (.70, .76, 5.0, .032, 2.0)]
core = np.zeros_like(X)
for cx, cy, A, s, stretch in knots:
    dx = (X - cx + .5) % 1 - .5; dy = (Y - cy + .5) % 1 - .5
    d2 = (dx/stretch*W/H)**2 + dy**2
    phase += A*np.exp(-d2/(2*s*s))
    core += np.exp(-d2/(2*(s*.35)**2))
t = phase % 1.0
# earlywood light, latewood dark with a sharp edge: asymmetric ring profile
ring = 1 - 0.35*t**3 - 0.22*np.exp(-((t-.93)/.06)**2)
tone = 0.10*fbm(3, 2, 1)               # slow light/dark streaks along the board
# fine secondary lines between the rings
fine = 0.035*np.sin(TAU*(N*7*Y + 7*(phase-N*Y)) )
# pores: random specks stretched along the grain
n = rng.random((H, W))
k = 41
n = sum(np.roll(n, s, axis=1) for s in range(-k//2, k//2+1))/k
n = (n - n.mean())/n.std()
n2 = rng.random((H, W)); n2 = sum(np.roll(n2, s, axis=1) for s in range(-6, 7))/13; n2 = (n2-n2.mean())/n2.std()
pores = 0.06*n + 0.035*n2
v = ring + fine + pores + tone - 0.3*np.clip(core, 0, 1)
v = (v - v.min())/(v.max()-v.min())
v = 0.5 + 0.5*v                       # keep it in a mid range so it tints well
img = Image.fromarray((v*255).astype(np.uint8), 'L')
import os
img.save(os.path.join(os.path.dirname(__file__), '..', 'public', 'wood.jpg'), quality=82, optimize=True)
