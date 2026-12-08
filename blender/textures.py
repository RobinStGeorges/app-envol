"""Textures de plumes procédurales (numpy) : atlas couleur + alpha, normales, rugosité.

Chaque type de plume occupe une tuile de l'atlas. Dans une tuile :
  u (colonnes) : de la barbe intérieure (0) au rachis (0,5) puis à la barbe extérieure (1) ;
  v (lignes)   : de la base / calamus (0) à la pointe (1).
On dessine : silhouette (avec pointe arrondie, échancrure éventuelle), rachis, barbes obliques
avec variation de teinte individuelle, séparations entre barbes (fentes), duvet à la base,
puis le motif de couleur propre au type (bord externe bleu, pointe blanche, etc.).
"""
import math
import numpy as np
from PIL import Image

TILE_W, TILE_H = 256, 512
COLS, ROWS = 8, 4  # atlas 2048 × 2048


def srgb(hexstr):
    h = hexstr.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)], dtype=np.float32)


def hash1(n):
    return (np.sin(n * 127.1 + 311.7) * 43758.5453) % 1.0


def value_noise(shape, scale, seed):
    rng = np.random.default_rng(seed)
    gh, gw = int(shape[0] / scale) + 2, int(shape[1] / scale) + 2
    grid = rng.random((gh, gw)).astype(np.float32)
    yy, xx = np.mgrid[0:shape[0], 0:shape[1]].astype(np.float32) / scale
    y0, x0 = yy.astype(int), xx.astype(int)
    fy, fx = yy - y0, xx - x0
    fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
    a, b = grid[y0, x0], grid[y0, x0 + 1]
    c, d = grid[y0 + 1, x0], grid[y0 + 1, x0 + 1]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


class FeatherStyle:
    """Description d'un type de plume.

    widths : demi-largeurs (intérieure, extérieure) en fraction de la demi-tuile.
    colors : fonction (s, v, rng) -> RGB, où s ∈ [-1, 1] (négatif = barbe intérieure) et v ∈ [0, 1].
    """

    def __init__(self, name, inner=0.8, outer=0.8, tip=0.18, tip_round=1.0, down=0.12, barb_density=55,
                 barb_angle=0.55, splits=0.04, emarg=0.0, colors=None, rachis='#d8d4c8', contour=False, seed=1):
        self.name, self.inner, self.outer, self.tip, self.tip_round = name, inner, outer, tip, tip_round
        self.down, self.barb_density, self.barb_angle, self.splits, self.emarg = down, barb_density, barb_angle, splits, emarg
        self.colors, self.rachis, self.contour, self.seed = colors, srgb(rachis), contour, seed


def render_tile(st: FeatherStyle):
    H, W = TILE_H, TILE_W
    rng = np.random.default_rng(st.seed)
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    v = 1.0 - (yy + 0.5) / H  # 0 = base (bas de l'image), 1 = pointe
    s = (xx + 0.5) / W * 2 - 1  # -1 … 1

    # --- Silhouette : base étroite (calamus), plus large au premier tiers, effilée vers une pointe arrondie ---
    taper = np.clip(v / 0.1, 0, 1) ** 0.55
    body = 1 - 0.18 * np.clip((v - 0.35) / 0.65, 0, 1) ** 1.4          # s'affine doucement
    tipt = np.clip((v - (1 - st.tip)) / st.tip, 0, 1)
    round_f = np.clip(1 - tipt ** (1.0 + 1.0 / max(0.3, st.tip_round)), 0, 1) ** 0.5
    w_in = st.inner * taper * body * round_f
    w_out = st.outer * taper * body * round_f
    # Bord externe légèrement convexe, bord interne légèrement concave vers la pointe (plume naturelle).
    w_out = w_out * (1 + 0.06 * np.sin(np.pi * np.clip(v, 0, 1)))
    if st.emarg > 0:  # échancrure : le vexille intérieur se rétrécit brusquement vers la pointe
        e = np.clip((v - 0.6) / 0.1, 0, 1)
        w_in = w_in * (1 - e * e * (3 - 2 * e) * st.emarg)
    edge_noise = (value_noise((H, W), 16, st.seed + 3) - 0.5) * 0.07 + (value_noise((H, W), 4, st.seed + 4) - 0.5) * 0.025
    inside = ((s < 0) & (-s < w_in + edge_noise)) | ((s >= 0) & (s < w_out + edge_noise))
    inside &= v < 0.999

    # --- Rachis (tige) : effilé vers la pointe ---
    rachis_w = 0.045 * (1 - v * 0.85) + 0.006
    rachis = np.abs(s) < rachis_w

    # --- Barbes : lignes obliques partant du rachis vers la pointe ---
    side_w = np.where(s < 0, np.maximum(w_in, 1e-3), np.maximum(w_out, 1e-3))
    rel_s = np.abs(s) / side_w
    # Barbes courbes : elles partent du rachis puis s'incurvent vers la pointe près du bord.
    phase = v * st.barb_density - (np.abs(s) ** 0.85) * st.barb_density * st.barb_angle * 0.5 - (rel_s ** 2.2) * 0.9
    barb_id = np.floor(phase) + np.where(s < 0, 1000, 0)
    fr = phase - np.floor(phase)
    barb_line = (0.5 + 0.5 * np.cos(fr * 2 * math.pi)) ** 1.5  # 1 au centre d'une barbe
    tint = (hash1(barb_id) - 0.5) * 0.08
    barbule = value_noise((H, W), 1.6, st.seed + 21) - 0.5   # grain très fin des barbules
    tache = value_noise((H, W), 48, st.seed + 22) - 0.5       # variations douces de teinte

    # Fentes entre barbes (vexille séparé par endroits), surtout vers le bord.
    split_on = hash1(barb_id * 1.37 + 7) < st.splits
    rel = rel_s
    split_gap = split_on & (rel > 0.35 + 0.4 * hash1(barb_id * 2.1)) & (fr > 0.75)
    # Duvet à la base : barbes lâches, semi-transparentes.
    down_zone = v < st.down
    fluff = value_noise((H, W), 3, st.seed + 11)
    alpha = inside.astype(np.float32)
    alpha[split_gap & ~rachis] = 0
    # Bord en franges : ce sont les pointes des barbes qui dessinent le contour (pas de bord net).
    fringe_start = 0.72 if st.contour else 0.9
    fringe = (rel_s > fringe_start) & (barb_line < 0.35 + 0.5 * (1 - (rel_s - fringe_start) / (1.05 - fringe_start)))
    alpha[fringe & ~rachis] = 0
    alpha = np.where(down_zone & ~rachis, alpha * (fluff > 0.42), alpha)
    alpha[rachis & (v < 0.995) & (v > 0.0)] = 1

    # --- Couleur ---
    col = np.zeros((H, W, 3), np.float32)
    base = st.colors(s, v, rng)  # (H, W, 3)
    col[:] = base
    contrast = 0.05 if st.contour else 0.09
    col *= (1 - contrast + contrast * barb_line + barbule * 0.05)[..., None]
    col *= (1 + tint + tache * 0.1)[..., None]
    # Duvet plus clair et grisâtre.
    dz = down_zone[..., None]
    col = np.where(dz, col * 0.6 + np.array([0.55, 0.55, 0.55]) * 0.4, col)
    col = np.where(rachis[..., None], st.rachis * (0.9 + 0.1 * v[..., None]), col)
    # Légère usure / ombrage vers le bord.
    col *= (1 - 0.12 * np.clip(rel - 0.7, 0, 1) / 0.3)[..., None]
    col = np.clip(col, 0, 1)

    # --- Hauteur → normales (relief des barbes et du rachis) ---
    height = (barb_line * 0.35 + barbule * 0.25) * inside + rachis * (1.2 - np.abs(s) / np.maximum(rachis_w, 1e-3)) * 1.0
    gy, gx = np.gradient(height.astype(np.float32))
    strength = 2.2
    nx, ny, nz = -gx * strength, gy * strength, np.ones_like(gx)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    normal = np.stack([nx / ln, ny / ln, nz / ln], -1) * 0.5 + 0.5

    # --- Rugosité : barbes mates, rachis plus lisse ---
    rough = 0.62 + 0.12 * (1 - barb_line) + (fluff - 0.5) * 0.08
    rough = np.where(rachis, 0.38, rough)
    rough = np.where(down_zone, 0.85, rough)
    return col, alpha, normal, rough


def build_atlas(styles, path_prefix):
    """Dessine toutes les tuiles et écrit couleur (RGBA, sRGB), normales et rugosité.

    Renvoie {nom: (u0, v0, u1, v1)} en coordonnées UV Blender (v vers le haut).
    """
    A = np.zeros((ROWS * TILE_H, COLS * TILE_W, 4), np.float32)
    N = np.zeros((ROWS * TILE_H, COLS * TILE_W, 3), np.float32)
    N[..., 2] = 1
    N = N * 0.5 + 0.5
    R = np.full((ROWS * TILE_H, COLS * TILE_W), 0.7, np.float32)
    uv = {}
    for i, st in enumerate(styles):
        r, c = divmod(i, COLS)
        col, alpha, normal, rough = render_tile(st)
        y0, x0 = r * TILE_H, c * TILE_W
        A[y0:y0 + TILE_H, x0:x0 + TILE_W, :3] = col
        A[y0:y0 + TILE_H, x0:x0 + TILE_W, 3] = alpha
        N[y0:y0 + TILE_H, x0:x0 + TILE_W] = normal
        R[y0:y0 + TILE_H, x0:x0 + TILE_W] = rough
        # Image : ligne 0 en haut ; UV Blender : v = 0 en bas.
        H, W = ROWS * TILE_H, COLS * TILE_W
        uv[st.name] = (x0 / W, 1 - (y0 + TILE_H) / H, (x0 + TILE_W) / W, 1 - y0 / H)
    # Débordement de couleur sous les zones transparentes (évite les liserés au mip-mapping).
    Image.fromarray((np.clip(A, 0, 1) * 255).astype(np.uint8), 'RGBA').save(path_prefix + '_couleur.png')
    Image.fromarray((N * 255).astype(np.uint8), 'RGB').save(path_prefix + '_normales.png')
    Image.fromarray((R * 255).astype(np.uint8), 'L').save(path_prefix + '_rugosite.png')
    return uv


def iris_texture(path, iris='#3a2414', size=256, seed=5, pupil=0.42):
    """Œil : iris brun à fibres radiales, anneau limbique sombre, pupille noire."""
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    cx = cy = size / 2
    r = np.hypot(xx - cx, yy - cy) / (size / 2)
    a = np.arctan2(yy - cy, xx - cx)
    base = srgb(iris)
    fib = 0.75 + 0.25 * np.sin(a * 90 + value_noise((size, size), 6, seed) * 6) * (0.5 + 0.5 * value_noise((size, size), 14, seed + 1))
    col = base[None, None, :] * fib[..., None] * (0.7 + 0.5 * r[..., None])
    col = np.where((r > 0.86)[..., None], col * 0.35, col)  # anneau limbique
    col = np.where((r < pupil)[..., None], np.array([0.01, 0.01, 0.012]), col)  # pupille
    col = np.where((r > 0.98)[..., None], np.array([0.02, 0.02, 0.02]), col)
    Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8), 'RGB').save(path)
