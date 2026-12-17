"""Matières procédurales du mode Max (public/textures/matiere-*.webp), sans aucun téléchargement.

Chaque texture est carrée, raccordable (elle se répète sans couture) et regroupe dans ses 4 canaux :
  R : variation de la couleur (0,5 = couleur de la maquette inchangée)
  G : rugosité (0 lisse, 1 mat)
  B, A : normale (x, y) dans le plan de la surface (0,5 = à plat)

Les couleurs restent celles de la maquette : la matière n'apporte que le relief, le grain et les nuances.
Usage : python scripts/matieres.py   (numpy, pillow)
"""
import os

import numpy as np
from PIL import Image

S = 1024
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'textures')
rng = np.random.default_rng(20261218)


def vnoise(cells, size=S):
    """Bruit de valeur périodique (cells × cells cases sur la texture)."""
    g = rng.random((cells, cells))
    x = np.arange(size) * cells / size
    i0 = np.floor(x).astype(int) % cells
    i1 = (i0 + 1) % cells
    f = x - np.floor(x)
    f = f * f * (3 - 2 * f)
    a = g[np.ix_(i0, i0)]
    b = g[np.ix_(i0, i1)]
    c = g[np.ix_(i1, i0)]
    d = g[np.ix_(i1, i1)]
    fx = f[None, :]
    fy = f[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def vnoise2(cx, cy, size=S):
    """Bruit de valeur périodique étiré : cx cases en largeur, cy en hauteur."""
    g = rng.random((cy, cx))
    def axis(cells):
        x = np.arange(size) * cells / size
        i0 = np.floor(x).astype(int) % cells
        f = x - np.floor(x)
        return i0, (i0 + 1) % cells, f * f * (3 - 2 * f)
    x0, x1, fx = axis(cx)
    y0, y1, fy = axis(cy)
    a = g[np.ix_(y0, x0)]
    b = g[np.ix_(y0, x1)]
    c = g[np.ix_(y1, x0)]
    d = g[np.ix_(y1, x1)]
    fx = fx[None, :]
    fy = fy[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm2(cx, cy, octaves, gain=0.5):
    out = np.zeros((S, S))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += vnoise2(cx * 2 ** o, cy * 2 ** o) * amp
        tot += amp
        amp *= gain
    return out / tot


def fbm(base, octaves, gain=0.5):
    out = np.zeros((S, S))
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        out += vnoise(base * 2 ** o) * amp
        tot += amp
        amp *= gain
    return out / tot


def voronoi(cells, jitter=0.85):
    """Distances au germe le plus proche et au second (cellules périodiques), et identifiant de cellule."""
    pts = rng.random((cells, cells, 2)) * jitter + (1 - jitter) / 2
    ys, xs = np.mgrid[0:S, 0:S] * (cells / S)
    ci = np.floor(xs).astype(int)
    cj = np.floor(ys).astype(int)
    d1 = np.full((S, S), 9.0)
    d2 = np.full((S, S), 9.0)
    ident = np.zeros((S, S))
    for dj in (-1, 0, 1):
        for di in (-1, 0, 1):
            ni = ci + di
            nj = cj + dj
            p = pts[nj % cells, ni % cells]
            px = ni + p[..., 0]
            py = nj + p[..., 1]
            d = np.hypot(xs - px, ys - py)
            closer = d < d1
            d2 = np.where(closer, d1, np.minimum(d2, d))
            ident = np.where(closer, (nj % cells) * cells + (ni % cells), ident)
            d1 = np.where(closer, d, d1)
    return d1, d2, ident


def cell_rand(ident, seed):
    r = np.random.default_rng(seed).random(int(ident.max()) + 1)
    return r[ident.astype(int)]


def normal_from_height(h, strength):
    """Normale (x, y) d'un champ de hauteur périodique ; `strength` en pixels de pente."""
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * 0.5 * strength
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * 0.5 * strength
    nz = 1 / np.sqrt(1 + dx * dx + dy * dy)
    # Repère de la texture : x vers la droite, y vers le haut de l'image.
    return -dx * nz, dy * nz


def save(name, albedo, rough, h, strength):
    nx, ny = normal_from_height(h, strength)
    img = np.stack([
        np.clip(albedo, 0, 1),
        np.clip(rough, 0, 1),
        np.clip(nx * 0.5 + 0.5, 0, 1),
        np.clip(ny * 0.5 + 0.5, 0, 1),
    ], axis=-1)
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, f'matiere-{name}.webp')
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGBA').save(path, 'WEBP', quality=84, alpha_quality=88, method=6)
    print(name, os.path.getsize(path) // 1024, 'Ko')


def crepi():
    # Enduit projeté : gros grains arrondis, petites aspérités, quelques taches d'humidité.
    d1, d2, ident = voronoi(90, 0.9)
    grains = np.clip(1 - d1 * 1.6, 0, 1) ** 1.5 * (0.6 + 0.4 * cell_rand(ident, 1))
    fine = fbm(128, 3)
    h = grains * 0.7 + fine * 0.3
    stains = fbm(3, 4)
    albedo = 0.5 + (fine - 0.5) * 0.12 + (h - 0.5) * 0.1 - np.clip(stains - 0.6, 0, 1) * 0.35
    rough = 0.82 + (1 - h) * 0.15
    save('crepi', albedo, rough, h, 9)


def tuiles():
    # Tuiles mécaniques : 4 tuiles de large, 3 rangs ; chaque tuile plus épaisse en bas (recouvrement),
    # deux côtes en relief, une couleur légèrement différente par tuile, joints sombres.
    ys, xs = np.mgrid[0:S, 0:S] / S
    cols, rows = 4, 3
    u = xs * cols
    v = ys * rows
    row = np.floor(v)
    u = u + (row % 2) * 0.5  # rangs décalés d'une demi-tuile
    fu = u - np.floor(u)
    fv = v - row
    tid = (np.floor(u) % cols) + row * cols
    slope = fv  # monte du haut (0) vers le bas de la tuile (1) : bord épais en bas
    ribs = np.exp(-((fu - 0.33) ** 2) / 0.002) + np.exp(-((fu - 0.67) ** 2) / 0.002)
    edge = np.minimum(np.minimum(fu, 1 - fu) * 18, 1) * np.minimum((1 - fv) * 25, 1)
    h = (slope * 0.6 + ribs * 0.25) * edge + fbm(64, 3) * 0.12
    per = cell_rand(tid, 7)
    moss = np.clip(fbm(6, 4) - 0.62, 0, 1) * 1.6
    albedo = 0.36 + per * 0.3 + (fbm(96, 2) - 0.5) * 0.12 - (1 - edge) * 0.32 - moss * 0.15 + slope * 0.1
    rough = 0.62 + (1 - edge) * 0.3 + moss * 0.2
    save('tuiles', albedo, rough, h, 34)


def bois():
    # Lames verticales (clôtures, volets, balcon) : 8 lames, veinage étiré, nœuds, joints sombres.
    ys, xs = np.mgrid[0:S, 0:S] / S
    n = 8
    u = xs * n
    fu = u - np.floor(u)
    lid = np.floor(u)
    per = cell_rand(lid, 11)
    # Veines : bruit très étiré dans le sens des lames (y).
    veins = np.sin((xs * 90 + fbm(8, 3) * 3 + per * 10) * np.pi) * 0.5 + 0.5
    stretched = fbm2(64, 4, 4)
    gap = np.minimum(np.minimum(fu, 1 - fu) * 40, 1)
    h = (veins * 0.25 + stretched * 0.35) * gap + gap * 0.4
    albedo = 0.44 + per * 0.14 + (veins - 0.5) * 0.12 + (stretched - 0.5) * 0.16 - (1 - gap) * 0.3
    rough = 0.6 + (1 - stretched) * 0.25 + (1 - gap) * 0.2
    save('bois', albedo, rough, h, 16)


def dalles():
    # Dalles / carrelage de terrasse : 3 × 3 par mètre, joints creux, chaque dalle un peu différente.
    ys, xs = np.mgrid[0:S, 0:S] / S
    n = 3
    u = xs * n
    v = ys * n
    fu = u - np.floor(u)
    fv = v - np.floor(v)
    tid = np.floor(u) % n + (np.floor(v) % n) * n
    per = cell_rand(tid, 13)
    joint = np.minimum(np.minimum(np.minimum(fu, 1 - fu), np.minimum(fv, 1 - fv)) * 60, 1)
    grain = fbm(64, 4)
    h = joint * (0.8 + per * 0.06) + grain * 0.1
    albedo = 0.46 + per * 0.1 + (grain - 0.5) * 0.18 - (1 - joint) * 0.3 - np.clip(fbm(4, 4) - 0.6, 0, 1) * 0.3
    rough = 0.7 + (1 - joint) * 0.25 + (grain - 0.5) * 0.1
    save('dalles', albedo, rough, h, 14)


def bitume():
    # Enrobé : granulats clairs et sombres serrés, quelques réparations plus sombres.
    d1, d2, ident = voronoi(160, 1.0)
    stones = np.clip(1 - d1 * 2.2, 0, 1) * cell_rand(ident, 17)
    fine = fbm(256, 2)
    h = stones * 0.6 + fine * 0.4
    patches = np.clip(fbm(3, 4) - 0.58, 0, 1) * 2
    albedo = 0.5 + (stones - 0.3) * 0.28 + (fine - 0.5) * 0.12 - patches * 0.2
    rough = 0.85 + (fine - 0.5) * 0.1
    save('bitume', albedo, rough, h, 6)


def herbe():
    # Gazon vu de près : brins (bruit étiré dans plusieurs directions), touffes, zones plus sèches.
    blades = (fbm2(256, 24, 2) + fbm2(24, 256, 2) + fbm2(200, 40, 2)) / 3
    clumps = fbm(12, 4)
    dry = np.clip(fbm(4, 4) - 0.55, 0, 1) * 2
    h = blades * 0.7 + clumps * 0.3
    albedo = 0.42 + (blades - 0.5) * 0.5 + (clumps - 0.5) * 0.25 + dry * 0.15
    rough = 0.9 + (blades - 0.5) * 0.1
    save('herbe', albedo, rough, h, 10)


if __name__ == '__main__':
    crepi()
    tuiles()
    bois()
    dalles()
    bitume()
    herbe()
