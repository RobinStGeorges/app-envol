"""Sculpture par champs de distance signée (SDF), en numpy : formes douces réunies par « min lissé »,
creusées par « max lissé », puis maillées (marching cubes). Sert aux personnages (build_humain.py).

Chaque forme connaît sa distance signée (négative à l'intérieur) et sa boîte englobante : on n'évalue
une forme que dans sa boîte (agrandie du rayon de lissage), ce qui garde le calcul rapide sur de grandes grilles.
Chaque forme porte une étiquette (matière : peau, veste, chemise…) : la couleur de la surface vient de la
forme la plus proche, ce qui donne des bords nets entre deux tissus.
Unités : mètres. Repère : celui de Blender (X droite, Y avant, Z haut).
"""
import math

import numpy as np
from skimage.measure import marching_cubes

F = np.float32


def _v(x):
    return np.asarray(x, dtype=F)


def rot(ax=0.0, ay=0.0, az=0.0):
    """Matrice de rotation (radians) : d'abord X, puis Y, puis Z."""
    cx, sx, cy, sy, cz, sz = math.cos(ax), math.sin(ax), math.cos(ay), math.sin(ay), math.cos(az), math.sin(az)
    rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return (rz @ ry @ rx).astype(F)


class Shape:
    """Forme de base : `d(P)` distance signée pour des points (N, 3), `box()` = (min, max)."""

    label = 0

    def d(self, P):
        raise NotImplementedError

    def box(self):
        raise NotImplementedError


class Sphere(Shape):
    def __init__(self, c, r):
        self.c, self.r = _v(c), float(r)

    def d(self, P):
        return np.linalg.norm(P - self.c, axis=1) - self.r

    def box(self):
        return self.c - self.r, self.c + self.r


class Ellipsoid(Shape):
    """Ellipsoïde (rayons r, tourné par R) ; distance approchée (Quilez), juste près de la surface."""

    def __init__(self, c, r, R=None):
        self.c, self.r = _v(c), _v(r)
        self.R = R if R is not None else np.eye(3, dtype=F)

    def d(self, P):
        q = (P - self.c) @ self.R
        k0 = np.linalg.norm(q / self.r, axis=1)
        k1 = np.linalg.norm(q / (self.r * self.r), axis=1)
        return k0 * (k0 - 1.0) / np.maximum(k1, 1e-9)

    def box(self):
        e = np.abs(self.R) @ self.r
        return self.c - e, self.c + e


class RoundCone(Shape):
    """Segment a → b de rayon ra → rb (cône arrondi, exact) : membres, doigts, cou."""

    def __init__(self, a, b, ra, rb=None):
        self.a, self.b = _v(a), _v(b)
        self.ra, self.rb = float(ra), float(ra if rb is None else rb)

    def d(self, P):
        ba = self.b - self.a
        l2 = float(ba @ ba)
        rr = self.ra - self.rb
        a2 = l2 - rr * rr
        il2 = 1.0 / l2
        pa = P - self.a
        y = pa @ ba
        z = y - l2
        xv = pa * l2 - np.outer(y, ba)
        x2 = np.einsum('ij,ij->i', xv, xv)
        y2 = y * y * l2
        z2 = z * z * l2
        k = np.sign(rr) * rr * rr * x2
        out = np.empty(len(P), dtype=F)
        m1 = np.sign(z) * a2 * z2 > k
        m2 = (~m1) & (np.sign(y) * a2 * y2 < k)
        m3 = ~(m1 | m2)
        out[m1] = np.sqrt(x2[m1] + z2[m1]) * il2 - self.rb
        out[m2] = np.sqrt(x2[m2] + y2[m2]) * il2 - self.ra
        out[m3] = (np.sqrt(x2[m3] * a2 * il2) + y[m3] * rr) * il2 - self.ra
        return out

    def box(self):
        r = max(self.ra, self.rb)
        return np.minimum(self.a, self.b) - r, np.maximum(self.a, self.b) + r


class RoundBox(Shape):
    """Boîte aux arêtes arrondies (demi-tailles `h`, rayon d'arrondi `r`), tournée par R."""

    def __init__(self, c, h, r=0.0, R=None):
        self.c, self.h, self.r = _v(c), _v(h), float(r)
        self.R = R if R is not None else np.eye(3, dtype=F)

    def d(self, P):
        q = np.abs((P - self.c) @ self.R) - (self.h - self.r)
        return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(axis=1), 0) - self.r

    def box(self):
        e = np.abs(self.R) @ self.h
        return self.c - e, self.c + e


class Torus(Shape):
    """Tore d'axe `axis` (rayon du cercle R1, épaisseur r)."""

    def __init__(self, c, R1, r, axis=(0, 0, 1)):
        self.c, self.R1, self.r = _v(c), float(R1), float(r)
        a = _v(axis)
        self.n = a / np.linalg.norm(a)

    def d(self, P):
        q = P - self.c
        h = q @ self.n
        rad = np.linalg.norm(q - np.outer(h, self.n), axis=1) - self.R1
        return np.sqrt(rad * rad + h * h) - self.r

    def box(self):
        e = self.R1 + self.r
        return self.c - e, self.c + e


class HalfSpace(Shape):
    """Demi-espace : dedans du côté opposé à la normale n (plan passant par c). Sert à couper (intersection)."""

    def __init__(self, c, n):
        self.c = _v(c)
        n = _v(n)
        self.n = n / np.linalg.norm(n)

    def d(self, P):
        return (P - self.c) @ self.n

    def box(self):
        return np.full(3, -1e3, F), np.full(3, 1e3, F)


class Warp(Shape):
    """Forme déformée : les points sont déplacés par `fn(P) -> P'` avant d'interroger `inner`.
    `pad` agrandit la boîte (déformation maximale)."""

    def __init__(self, inner, fn, pad=0.0):
        self.inner, self.fn, self.pad = inner, fn, float(pad)

    def d(self, P):
        return self.inner.d(self.fn(P))

    def box(self):
        lo, hi = self.inner.box()
        return lo - self.pad, hi + self.pad


class Cut(Shape):
    """Intersection lissée de deux formes (ex. : une veste coupée à l'ourlet)."""

    def __init__(self, a, b, k=0.0):
        self.a, self.b, self.k = a, b, float(k)

    def d(self, P):
        return smax(self.a.d(P), self.b.d(P), self.k)

    def box(self):
        la, ha = self.a.box()
        lb, hb = self.b.box()
        return np.maximum(la, lb), np.minimum(ha, hb)


class Shell(Shape):
    """Coque d'épaisseur t autour de la surface d'une forme (tissu, cheveux)."""

    def __init__(self, inner, t):
        self.inner, self.t = inner, float(t)

    def d(self, P):
        return np.abs(self.inner.d(P)) - self.t

    def box(self):
        lo, hi = self.inner.box()
        return lo - self.t, hi + self.t


def smin(a, b, k):
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0.0) / k
    return np.minimum(a, b) - h * h * k * 0.25


def smax(a, b, k):
    return -smin(-a, -b, k)


class Lambda(Shape):
    """Distance quelconque `fn(P)` dans la boîte (lo, hi)."""

    def __init__(self, fn, lo, hi):
        self.fn, self.lo, self.hi = fn, _v(lo), _v(hi)

    def d(self, P):
        return self.fn(P)

    def box(self):
        return self.lo, self.hi


def patch(base, region, lift, k=0.0015):
    """Relief posé sur une forme : la surface de `base` soulevée de `lift` (m, constant ou fonction des points)
    là où `region(P) < 0` (revers, poches, cheveux courts, barbe…)."""
    lo, hi = base.box()
    m = lift if not callable(lift) else 0.03

    def fn(P):
        L = lift(P) if callable(lift) else lift
        return smax(base.d(P) - L, region(P), k)

    return Lambda(fn, lo - m, hi + m)


def recess(base, region, depth):
    """Volume à retirer pour creuser la surface de `base` de `depth` (m) là où `region(P) < 0`
    (ouverture d'une veste, d'un gilet) : à utiliser avec Sculpt.sub."""
    lo, hi = base.box()

    def fn(P):
        return np.maximum(region(P), -(base.d(P) + depth))

    return Lambda(fn, lo, hi)


class Sculpt(Shape):
    """Suite d'opérations ('add' | 'sub' | 'inter', forme, k, étiquette) ; c'est aussi une forme (groupe),
    qu'on peut réunir à une autre sculpture : ses étiquettes internes sont gardées si on n'en impose pas."""

    def __init__(self):
        self.ops = []

    def add(self, s, k=0.0, label=None):
        self.ops.append(('add', s, float(k), None if label is None else int(label)))
        return self

    def sub(self, s, k=0.0, label=None):
        self.ops.append(('sub', s, float(k), None if label is None else int(label)))
        return self

    def inter(self, s, k=0.0):
        self.ops.append(('inter', s, float(k), None))
        return self

    # --- comme forme ---------------------------------------------------------------------------
    def box(self):
        lo = np.full(3, 1e9, F)
        hi = np.full(3, -1e9, F)
        for kind, s, k, _ in self.ops:
            if kind != 'add':
                continue
            a, b = s.box()
            lo, hi = np.minimum(lo, a - k), np.maximum(hi, b + k)
        return lo, hi

    def eval(self, P):
        """Distance et étiquette en des points quelconques."""
        P = _v(P)
        best = np.full(len(P), 1e3, F)
        lab = np.full(len(P), -1, np.int16)
        for kind, s, k, l in self.ops:
            if kind == 'inter':
                best = smax(best, s.d(P), k)
                continue
            a, b = s.box()
            inside = np.all((P >= a - k - 0.004) & (P <= b + k + 0.004), axis=1)
            if not inside.any():
                continue
            Pi = P[inside]
            if l is None and isinstance(s, Sculpt):
                di, li = s.eval(Pi)
            else:
                di = s.d(Pi)
                li = np.full(len(Pi), -1 if l is None else l, np.int16)
            d = np.full(len(P), 1e3, F)
            d[inside] = di
            ll = np.full(len(P), -1, np.int16)
            ll[inside] = li
            if kind == 'add':
                m = d < best
                lab[m] = ll[m]
                best = smin(best, d, k)
            else:
                if l is not None:
                    m = -d > best
                    lab[m] = l
                best = smax(best, -d, k)
        return best, lab

    def d(self, P):
        return self.eval(P)[0]

    def labels(self, P):
        return self.eval(P)[1]

    # --- maillage -------------------------------------------------------------------------------
    def bounds(self, pad=0.02):
        lo, hi = self.box()
        return lo - pad, hi + pad

    def field(self, lo, h, shape):
        """Distance sur la grille (origine lo, pas h), forme par forme dans sa boîte."""
        D = np.full(shape, 1e3, F)
        axes = [lo[i] + h * np.arange(shape[i], dtype=F) for i in range(3)]
        for kind, s, k, _ in self.ops:
            if kind == 'inter':
                i0, i1 = [0, 0, 0], list(shape)
            else:
                a, b = s.box()
                pad = k + 2 * h
                i0 = [max(0, int(math.floor((a[i] - pad - lo[i]) / h))) for i in range(3)]
                i1 = [min(shape[i], int(math.ceil((b[i] + pad - lo[i]) / h)) + 1) for i in range(3)]
            if any(i1[i] <= i0[i] for i in range(3)):
                continue
            X, Y, Z = np.meshgrid(axes[0][i0[0]:i1[0]], axes[1][i0[1]:i1[1]], axes[2][i0[2]:i1[2]], indexing='ij')
            P = np.stack([X.ravel(), Y.ravel(), Z.ravel()], axis=1)
            d = s.d(P).reshape(X.shape).astype(F)
            blk = (slice(i0[0], i1[0]), slice(i0[1], i1[1]), slice(i0[2], i1[2]))
            cur = D[blk]
            if kind == 'add':
                D[blk] = smin(cur, d, k)
            elif kind == 'sub':
                D[blk] = smax(cur, -d, k)
            else:
                D[blk] = smax(cur, d, k)
        return D

    def mesh(self, h, pad=0.02):
        """Maillage de la surface (sommets en mètres, triangles tournés vers l'extérieur)."""
        lo, hi = self.bounds(pad)
        shape = tuple(int(math.ceil((hi[i] - lo[i]) / h)) + 1 for i in range(3))
        D = self.field(lo, h, shape)
        verts, faces, _, _ = marching_cubes(D, level=0.0, spacing=(h, h, h))
        return verts.astype(F) + lo, faces.astype(np.int64)


def poly2d(pts):
    """Distance signée à un polygone 2D (liste de (a, b)) ; renvoie fn(A, B) sur des tableaux."""
    V = np.asarray(pts, dtype=F)

    def fn(A, B):
        P = np.stack([A, B], axis=1)
        d = np.full(len(P), 1e9, F)
        s = np.ones(len(P), F)
        n = len(V)
        for i in range(n):
            a, b = V[i], V[i - 1]
            e = b - a
            w = P - a
            t = np.clip((w @ e) / (e @ e), 0, 1)
            q = w - np.outer(t, e)
            d = np.minimum(d, np.einsum('ij,ij->i', q, q))
            c1 = P[:, 1] >= a[1]
            c2 = P[:, 1] < b[1]
            c3 = e[0] * w[:, 1] > e[1] * w[:, 0]
            flip = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3)
            s = np.where(flip, -s, s)
        return s * np.sqrt(d)

    return fn


def largest_component(verts, faces):
    """Garde la plus grande pièce d'un maillage (les miettes du marching cubes partent)."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    n = len(verts)
    e = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
    g = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n))
    k, lab = connected_components(g, directed=False)
    if k <= 1:
        return verts, faces
    big = np.argmax(np.bincount(lab[faces[:, 0]], minlength=k))
    keep_f = lab[faces[:, 0]] == big
    used = np.zeros(n, bool)
    used[faces[keep_f].ravel()] = True
    remap = -np.ones(n, np.int64)
    remap[used] = np.arange(used.sum())
    return verts[used], remap[faces[keep_f]]
