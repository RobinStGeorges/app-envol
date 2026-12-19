"""Couleurs et motifs des personnages, évalués en chaque point de la surface (texture cuite, humain_texture.py).

`peindre(perso, P, part, X, N, lab)` → couleurs sRGB (0..1) pour des points X (n, 3) de normales N, de matière lab.
Les motifs sont à l'échelle réelle (mètres) : tissu, coutures, surpiqûres, dentelle, matelassé, mèches, barbe, iris.
"""
import math

import numpy as np

import humain_formes as HF
from textures import srgb


def _h(*xs):
    """Hachage entier → 0..1 (vectorisé)."""
    h = np.zeros_like(xs[0], dtype=np.int64)
    for i, x in enumerate(xs):
        h ^= (x.astype(np.int64) * (73856093, 19349663, 83492791, 2654435761)[i]) & 0x7FFFFFFF
        h = (h * 1103515245 + 12345) & 0x7FFFFFFF
    return (h & 0xFFFFFF) / float(0xFFFFFF)


def noise3(X, scale):
    """Bruit de valeur 3D lissé (trilinéaire), 0..1."""
    P = X * scale
    i = np.floor(P).astype(np.int64)
    f = P - i
    f = f * f * (3 - 2 * f)
    out = np.zeros(len(X))
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out += w * _h(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz)
    return out


def fbm(X, scale, octaves=3):
    s, a, tot = 0.0, 1.0, 0.0
    for o in range(octaves):
        s = s + a * noise3(X + o * 17.3, scale * 2 ** o)
        tot += a
        a *= 0.5
    return s / tot


def noise2(a, b, sa, sb):
    """Bruit 2D anisotrope (mèches : très fin en travers, long dans le sens du cheveu)."""
    X = np.stack([a * sa, b * sb, np.zeros_like(a)], axis=1)
    return noise3(X, 1.0)


def sm(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    t = np.asarray(t)[..., None] if np.ndim(t) else t
    return a * (1 - t) + b * t


def line(d, w):
    """Trait de largeur w (m) centré sur d = 0 (1 sur le trait, 0 ailleurs, bords doux)."""
    return 1 - sm(w * 0.5, w, np.abs(d))


def C(hexa):
    return np.asarray(srgb(hexa), dtype=np.float64)


# =============================================================================================

def peindre(perso, P, part, X, N, lab, extra):
    robin = perso == 'robin'
    n = len(X)
    out = np.tile(C('#e6b99c' if robin else '#efc6ad'), (n, 1))
    x, y, z = X[:, 0], X[:, 1], X[:, 2]
    grain = fbm(X, 90, 3)  # marbrure douce des tissus et de la peau
    fine = noise3(X, 900)

    def put(mask, col):
        if mask.any():
            out[mask] = col[mask] if np.ndim(col) == 2 else col

    # --- Peau --------------------------------------------------------------------------------
    m = lab == HF.PEAU
    if m.any():
        sk = np.tile(C('#e3b497' if robin else '#ebbb9f'), (n, 1))
        sk = mix(sk, C('#d9a088' if robin else '#e9ad9a'), 0.35 * (grain - 0.5) + 0.0)
        if part == 'tete':
            Hc = P.tete_c
            q = X - Hc
            blush = np.zeros(n)
            for s in (1, -1):
                blush += np.exp(-(((q[:, 0] - s * 0.045) / 0.022) ** 2 + ((q[:, 1] - 0.05) / 0.03) ** 2 + ((q[:, 2] + 0.03) / 0.02) ** 2))
            blush += 0.6 * np.exp(-((q[:, 0] / 0.012) ** 2 + ((q[:, 1] - 0.105) / 0.012) ** 2 + ((q[:, 2] + 0.04) / 0.015) ** 2))  # bout du nez
            ears = sm(0.06, 0.075, np.abs(q[:, 0])) * sm(-0.06, -0.02, -np.abs(q[:, 1] + 0.005)) * 0 + sm(0.066, 0.08, np.abs(q[:, 0]))
            sk = mix(sk, C('#d98a7e' if robin else '#ee9a92'), np.clip(0.4 * blush + 0.35 * ears, 0, 0.6))
            # Creux des yeux plus sombres, paupière supérieure soulignée (cils), sous l'œil un peu ombré.
            for s in (1, -1):
                e, r = HF.oeil_centre(P, s)
                e = np.asarray(e, np.float64)
                up = np.asarray(HF.norm((s * 0.06, 0.12, 1.0)), np.float64)
                qe = X - e
                rho = np.linalg.norm(qe, axis=1)
                hgt = (qe @ up) / r
                fwd = qe[:, 1] / r
                near = sm(r + 0.012, r + 0.004, rho)
                sk = mix(sk, C('#c98f78' if robin else '#d69c88'), 0.32 * near * sm(-0.2, 0.6, fwd))
                haut, bas = (0.4, -0.6) if robin else (0.46, -0.6)
                lash = (rho < r + 0.0048) & (fwd > 0.15) & (hgt > haut - 0.06) & (hgt < haut + 0.3)
                sk[lash] = C('#2a1d16' if robin else '#1e1410')
                low = (rho < r + 0.0038) & (fwd > 0.3) & (hgt < bas + 0.08) & (hgt > bas - 0.18)
                sk[low] = mix(sk[low], C('#b97f6e'), 0.5)
            # Ombre de barbe naissante autour de la barbe (Robin).
            if robin and 'beard_region' in extra:
                d = extra['beard_region'](X.astype(np.float32))
                stub = sm(0.009, 0.0, d) * (d > 0)
                sk = mix(sk, C('#a88472'), 0.45 * stub)
            # Front et arête du nez un peu plus clairs.
            sk = mix(sk, C('#f0c8ae' if robin else '#f6d4be'), 0.25 * np.exp(-((q[:, 0] / 0.02) ** 2 + ((q[:, 2] - 0.0) / 0.05) ** 2)) * sm(0.06, 0.09, q[:, 1]))
        if part.startswith('main'):
            # Ongles clairs au bout des doigts (côté dos de la main), jointures un peu rosées.
            sk = mix(sk, C('#d9978a'), 0.18 * fine)
        put(m, sk)

    # --- Lèvres --------------------------------------------------------------------------------
    m = lab == HF.LEVRES
    if m.any():
        q = X - P.tete_c
        mid = -0.0768 if robin else -0.0682
        lip = np.tile(C('#b06f62' if robin else '#c25a66'), (n, 1))
        lip = mix(lip, C('#7e4a44' if robin else '#8f3d48'), line(q[:, 2] - mid, 0.0016))
        lip = mix(lip, C('#c98a7c' if robin else '#d9808a'), 0.35 * sm(0.006, 0.0, np.abs(q[:, 2] - mid - 0.004)) * sm(0.015, 0.0, np.abs(q[:, 0])))
        put(m, lip)

    # --- Cheveux, barbe, sourcils ----------------------------------------------------------------
    for L in (HF.CHEVEUX, HF.BARBE, HF.SOURCIL):
        m = lab == L
        if not m.any():
            continue
        q = X - P.tete_c
        if L == HF.CHEVEUX and robin:
            # Mèches courtes rayonnant depuis l'arrière du crâne (épi), plus claires sur le dessus.
            c0 = np.array([0.0, -0.05, 0.07])
            v = q - c0
            az = np.arctan2(v[:, 0], v[:, 1])
            el = np.linalg.norm(v, axis=1)
            s = noise2(az, el, 70, 90)
            base = mix(C('#2e2118'), C('#5a4231'), 0.55 * s + 0.25 * sm(0.0, 0.1, q[:, 2]))
        elif L == HF.CHEVEUX:
            az = np.arctan2(q[:, 0], q[:, 1] + 0.02)
            s = noise2(az, X[:, 2], 85, 6) * 0.7 + noise2(az, X[:, 2], 260, 14) * 0.3
            hi = sm(0.55, 0.9, s)
            base = mix(C('#3f271c'), C('#6e4632'), 0.6 * s)
            base = mix(base, C('#8a5a3e'), 0.35 * hi * sm(1.3, 1.6, X[:, 2]))
        elif L == HF.BARBE:
            az = np.arctan2(q[:, 0], q[:, 1])
            s = noise2(az, q[:, 2], 160, 160) * 0.6 + noise2(az, q[:, 2], 420, 300) * 0.4
            base = mix(C('#3a2820'), C('#6a4c3a'), 0.6 * s)
            if 'beard_region' in extra:
                d = extra['beard_region'](X.astype(np.float32))
                base = mix(base, C('#8c6a58'), 0.5 * sm(-0.004, 0.0, d))  # bord : poils plus clairsemés
        else:
            s = noise2(q[:, 0], q[:, 2], 600, 120)
            base = mix(C('#2b1e17' if robin else '#3a271d'), C('#4d382b' if robin else '#5b3f2f'), 0.5 * s)
        put(m, base)

    # --- Yeux ----------------------------------------------------------------------------------
    if part.startswith('oeil'):
        s = 1 if part.endswith('R') else -1
        e, r = HF.oeil_centre(P, s)
        e = np.asarray(e, np.float64)
        g = np.asarray(extra['gaze'], np.float64)
        qe = (X - e) / r
        pol = np.arccos(np.clip(qe @ g, -1, 1))
        ref = np.cross(g, [0, 0, 1.0])
        ref /= np.linalg.norm(ref)
        up2 = np.cross(ref, g)
        az = np.arctan2(qe @ up2, qe @ ref)
        R_IR, R_PU = 0.5, 0.2
        iris_c = C('#6a4a2e' if robin else '#5a3c24')
        fib = noise2(az, pol, 9, 60)
        iris = mix(iris_c * 0.75, iris_c * 1.25, fib)
        iris = mix(iris, C('#2a1d12'), sm(R_IR - 0.08, R_IR, pol))       # anneau limbique
        iris = mix(iris, C('#a8834e'), 0.35 * sm(R_PU + 0.12, R_PU, pol))  # collerette autour de la pupille
        sclera = mix(C('#f3efe9'), C('#e7c9c0'), 0.4 * sm(1.0, 1.6, pol))
        col = np.where((pol < R_IR)[:, None], iris, sclera)
        col = np.where((pol < R_PU)[:, None], C('#0b0806'), col)
        # Reflet peint (en haut, côté extérieur) : l'œil paraît humide et vivant.
        hl = np.exp(-(((pol - 0.27) / 0.06) ** 2 + ((az - (2.3 if s > 0 else 0.84)) / 0.28) ** 2))
        col = mix(col, np.ones(3), np.clip(hl * 1.4, 0, 0.95))
        out[:] = col
        return np.clip(out, 0, 1)

    # --- Robin : costume, chemise, nœud, chaussures --------------------------------------------
    if robin:
        nav = mix(C('#203b75'), C('#2a4a8a'), 0.55 * grain)
        m = (lab == HF.VESTE) | (lab == HF.REVERS) | (lab == HF.PANTALON) | (lab == HF.COL)
        if m.any():
            col = nav.copy()
            # Coutures : côtés du torse, dos, épaules, emmanchures, côtés des jambes.
            seam = np.zeros(n)
            torso = (z > 0.86) & (z < 1.5) & (np.abs(x) < 0.17)
            seam += line(y + 0.02 - 0.0 * x, 0.0018) * torso * (np.abs(x) > 0.1)
            seam += line(x, 0.0016) * torso * (y < -0.04)
            for s in (1, -1):
                d_arm = np.linalg.norm(X - np.asarray(P.epaule) * np.array([s, 1, 1]), axis=1) - 0.082
                seam += line(d_arm, 0.0018) * (np.abs(x) > 0.12) * (z > 1.38)
                leg = (z < 0.85) & (s * x > 0)
                seam += line(y + 0.0 - 0.0, 0.0016) * leg * (np.abs(np.abs(x) - 0.17) < 0.06) * 0
            col = mix(col, C('#152a58'), np.clip(seam, 0, 1) * 0.8)
            # Pli du pantalon plus clair, ourlet de la veste souligné.
            col = mix(col, C('#33569a'), 0.35 * (lab[:, None] == HF.PANTALON)[:, 0] * sm(0.85, 1.0, N[:, 1]) * (z < 0.82))
            col = mix(col, C('#162b5a'), line(z - 0.856, 0.003) * (z > 0.84))
            put(m, col)
        m = lab == HF.REVERS
        if m.any():
            col = mix(C('#1b3369'), C('#24427e'), 0.5 * grain)
            # Surpiqûre claire le long du bord du revers.
            col = mix(col, C('#4b6aa6'), 0.5 * (fine > 0.5) * line(np.abs(x) - 0.0, 1.0) * 0)
            put(m, col)
        m = lab == HF.CHEMISE
        if m.any():
            col = mix(C('#9fbfe6'), C('#b8d2f0'), 0.6 * grain)
            col = mix(col, C('#8aaad4'), 0.25 * (noise2(x, z, 2500, 2500) > 0.6))
            put(m, col)
        put(lab == HF.BOUTON, mix(C('#0f1528'), C('#2c3a5e'), sm(0.9, 0.98, N[:, 1])))
        put(lab == HF.POCHETTE, mix(C('#e9edf4'), C('#ffffff'), grain))
        m = lab == HF.BOIS
        if m.any():
            g = np.sin(x * 900 + 6 * fbm(X, 60, 2)) * 0.5 + 0.5
            col = mix(C('#8f5a30'), C('#c08850'), 0.55 * g + 0.2 * grain)
            put(m, col)
        put(lab == HF.NOEUD, mix(C('#25509a'), C('#3466b8'), grain))
        m = lab == HF.CHAUSSURE
        if m.any():
            col = mix(C('#8a5534'), C('#b07a4c'), 0.45 * grain + 0.25 * sm(0.4, 0.9, N[:, 2]))
            put(m, col)
        put(lab == HF.LACET, C('#efe3cf'))
        m = lab == HF.SEMELLE
        if m.any():
            col = mix(C('#e6dfd3'), C('#f6f2ea'), grain)
            col = mix(col, C('#7a5a42'), line(z - 0.031, 0.0015))
            put(m, col)
        return np.clip(out, 0, 1)

    # --- Justine : gilet matelassé, dentelle, robe, escarpins ------------------------------------
    m = lab == HF.GILET
    if m.any():
        side = np.abs(N[:, 0]) > np.abs(N[:, 1])
        a = np.where(side, y, x)
        per = 0.036
        u1 = (a + z) / per
        u2 = (a - z) / per
        d1 = np.abs(u1 - np.round(u1)) * per
        d2 = np.abs(u2 - np.round(u2)) * per
        dl = np.minimum(d1, d2)
        puff = sm(0.0, 0.012, dl)
        col = mix(C('#ddd7cd'), C('#fbf9f5'), 0.35 + 0.65 * puff)
        col = mix(col, C('#c9c1b4'), line(dl, 0.0014) * 0.8)
        col = mix(col, C('#ebe6dd'), 0.2 * grain)
        put(m, col)
    m = lab == HF.DENTELLE
    if m.any():
        # Dentelle florale : petites fleurs (pétales en cercles) sur un réseau hexagonal, fond plus foncé.
        per = 0.011
        a, b = x / per, z / per
        bb = np.round(b)
        aa = np.round(a - 0.5 * (bb % 2)) + 0.5 * (bb % 2)
        da, db = a - aa, b - bb
        r = np.sqrt(da * da + db * db)
        ang = np.arctan2(db, da)
        petal = r - (0.32 + 0.1 * np.cos(ang * 5))
        lace = sm(0.06, -0.02, petal) * (r > 0.08)
        col = mix(C('#d97f93'), C('#f6b8c5'), lace)
        col = mix(col, C('#c9687e'), 0.5 * line(r - 0.44, 0.06 * per) * 0 + 0.0)
        put(m, col)
    m = lab == HF.ROBE
    if m.any():
        ang = np.arctan2(x, y)
        pleat = 0.5 + 0.5 * np.cos(ang * 14)
        col = mix(C('#cf8394'), C('#eba3b2'), 0.25 + 0.6 * pleat * sm(0.95, 0.6, z))
        col = mix(col, C('#c27084'), line(z - 0.448, 0.006) * 0.6)
        put(m, col)
    m = (lab == HF.CHAUSSURE) | (lab == HF.TALON) | (lab == HF.BRIDE) | (lab == HF.SEMELLE)
    if m.any():
        col = mix(C('#151418'), C('#3a3840'), 0.45 * sm(0.5, 0.95, N[:, 2]) + 0.2 * grain)
        put(m, col)
    put(lab == HF.PERLE, mix(C('#e8e2d8'), C('#ffffff'), sm(0.3, 0.9, N[:, 2])))
    return np.clip(out, 0, 1)
