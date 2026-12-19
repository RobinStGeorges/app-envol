"""Texture « cuite » des personnages : chaque texel de l'atlas retrouve son point 3D sur le maillage allégé
(rasterisation des triangles en coordonnées UV), puis reçoit la couleur de sa matière et de motifs procéduraux
(tissu, dentelle, matelassé, mèches, barbe, iris…) évalués en ce point. Bords nets, indépendants du maillage."""
import numpy as np
from PIL import Image
from scipy import ndimage


def rasterize(uv, pos, nor, tri, size):
    """uv (N,2) en 0..1, pos/nor (N,3) par coin, tri (T,3) indices de coins → (texels, points, normales, n° triangle)."""
    S = size
    U = uv * S - 0.5
    out_idx, out_p, out_n, out_t = [], [], [], []
    for t, (a, b, c) in enumerate(tri):
        ua, ub, uc = U[a], U[b], U[c]
        x0, x1 = int(np.floor(min(ua[0], ub[0], uc[0]))), int(np.ceil(max(ua[0], ub[0], uc[0])))
        y0, y1 = int(np.floor(min(ua[1], ub[1], uc[1]))), int(np.ceil(max(ua[1], ub[1], uc[1])))
        x0, y0 = max(x0, 0), max(y0, 0)
        x1, y1 = min(x1, S - 1), min(y1, S - 1)
        if x1 < x0 or y1 < y0:
            continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        px, py = xs.ravel().astype(np.float64), ys.ravel().astype(np.float64)
        d = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1])
        if abs(d) < 1e-12:
            continue
        w0 = ((ub[1] - uc[1]) * (px - uc[0]) + (uc[0] - ub[0]) * (py - uc[1])) / d
        w1 = ((uc[1] - ua[1]) * (px - uc[0]) + (ua[0] - uc[0]) * (py - uc[1])) / d
        w2 = 1 - w0 - w1
        m = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
        if not m.any():
            continue
        w = np.stack([w0[m], w1[m], w2[m]], axis=1)
        w = np.clip(w, 0, None)
        w /= w.sum(axis=1, keepdims=True)
        out_idx.append(ys.ravel()[m] * S + xs.ravel()[m])
        out_p.append(w @ pos[[a, b, c]])
        n = w @ nor[[a, b, c]]
        out_n.append(n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9))
        out_t.append(np.full(m.sum(), t))
    return np.concatenate(out_idx), np.concatenate(out_p), np.concatenate(out_n), np.concatenate(out_t)


def dilate(img, filled, px=6):
    """Étend les couleurs au-delà des îlots UV (pas de liseré aux coutures avec le filtrage des textures)."""
    out = img.copy()
    mask = filled.copy()
    for _ in range(px):
        if mask.all():
            break
        acc = np.zeros_like(out)
        cnt = np.zeros(mask.shape, np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)):
            sm = np.roll(np.roll(mask, dy, 0), dx, 1)
            si = np.roll(np.roll(out, dy, 0), dx, 1)
            acc += si * sm[..., None]
            cnt += sm
        new = (~mask) & (cnt > 0)
        out[new] = acc[new] / cnt[new][:, None]
        mask = mask | new
    out[~mask] = out[mask].mean(axis=0)
    return out


def save(img, path):
    Image.fromarray((np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGB').transpose(Image.FLIP_TOP_BOTTOM).save(path)


def blur(img, filled, sigma):
    """Léger flou à l'intérieur des îlots (adoucit les motifs trop fins pour la taille de la texture)."""
    if sigma <= 0:
        return img
    w = ndimage.gaussian_filter(filled.astype(np.float32), sigma)
    out = np.stack([ndimage.gaussian_filter(img[..., i] * filled, sigma) for i in range(3)], axis=-1)
    return np.where(filled[..., None], out / np.maximum(w, 1e-6)[..., None], img)
