"""Paramètres du colibri à gorge rubis (Archilochus colubris), mâle adulte.

Unités : centimètres (taille réelle : ~8,5 cm du bout du bec au bout de la queue, ~11 cm d'envergure).
Repère Blender : X vers la droite de l'oiseau, Y vers l'avant, Z vers le haut.
"""
import numpy as np
from textures import FeatherStyle, srgb

NOM = 'Colibri à gorge rubis'

# Teintes relevées sur photos de référence (sRGB).
VERT = srgb('#467c3b')          # dos, calotte (vert émeraude irisé)
VERT_BRONZE = srgb('#687a3a')   # croupion, nuque
VERT_FONCE = srgb('#2a5a30')
RUBIS = srgb('#c8102e')         # gorge (gorgerin)
RUBIS_FONCE = srgb('#6e0a18')   # bord du gorgerin, plumes vues de biais
NOIR_VELOURS = srgb('#1b1d1a')  # menton, lore, sous l'œil
BLANC = srgb('#eeebe2')         # collier sous la gorge, tache derrière l'œil
GRIS_VERT = srgb('#8e9a7e')     # flancs
GRIS_CLAIR = srgb('#c9ccbf')    # ventre
BRUN_GRIS = srgb('#3b3836')     # rémiges (brun-gris à reflet violacé)
BRUN_FONCE = srgb('#272423')
POURPRE = srgb('#3a2c38')       # reflet des rectrices externes
NOIR = srgb('#141414')


def _mix(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + b * t


def _web(inner, outer, s, v):
    return _mix(inner * np.ones(s.shape + (3,)), outer * np.ones(s.shape + (3,)), (s + 0.08) / 0.16)


def styles():
    def primaire(s, v, rng):
        col = _web(BRUN_FONCE, BRUN_GRIS * 1.05, s, v)
        return _mix(col, BRUN_FONCE * np.ones_like(col), (v - 0.8) / 0.2 * 0.5)

    def secondaire(s, v, rng):
        return _web(BRUN_FONCE, BRUN_GRIS, s, v)

    def couverture(s, v, rng):
        return _web(BRUN_GRIS * 0.95, BRUN_GRIS * 1.1, s, v)

    def rectrice_centrale(s, v, rng):
        col = _web(VERT_FONCE, VERT * 0.95, s, v)
        return _mix(col, BRUN_FONCE * np.ones_like(col), (v - 0.75) / 0.25)

    def rectrice(s, v, rng):
        col = _web(BRUN_FONCE, POURPRE, s, v)
        return _mix(col, NOIR * np.ones_like(col), (v - 0.6) / 0.4 * 0.7)

    def sous_alaire(s, v, rng):
        return _mix(GRIS_CLAIR * 0.8 * np.ones(s.shape + (3,)), BRUN_GRIS * np.ones(s.shape + (3,)), (0.4 - v) / 0.4)

    def contour(s, v, rng):
        light = np.ones(s.shape + (3,)) * 0.95
        return _mix(np.ones(s.shape + (3,)) * 0.8, light, (v - 0.04) / 0.12)

    def gorge(s, v, rng):
        # Plume « écaille » du gorgerin : base grise cachée, disque coloré net, liseré plus sombre au bout.
        light = np.ones(s.shape + (3,)) * 0.97
        col = _mix(np.ones(s.shape + (3,)) * 0.55, light, (v - 0.25) / 0.2)
        return _mix(col, np.ones_like(col) * 0.62, (v - 0.9) / 0.1)

    return [
        # Rémiges primaires de colibri : étroites, rigides, en lame de sabre (rachis épais, peu de fentes).
        FeatherStyle('primaire', inner=0.62, outer=0.26, tip=0.3, tip_round=1.3, down=0.04, barb_density=120, barb_angle=0.8, splits=0.01, colors=primaire, rachis='#4a4440', seed=31),
        FeatherStyle('primaire_ext', inner=0.55, outer=0.2, tip=0.34, tip_round=1.5, down=0.04, barb_density=120, barb_angle=0.85, splits=0.01, colors=primaire, rachis='#4a4440', seed=32),
        FeatherStyle('secondaire', inner=0.8, outer=0.5, tip=0.2, tip_round=0.8, down=0.06, barb_density=90, barb_angle=0.6, splits=0.02, colors=secondaire, rachis='#4c4642', seed=33),
        FeatherStyle('couverture', inner=0.8, outer=0.68, tip=0.24, tip_round=1.0, down=0.12, barb_density=70, splits=0.04, colors=couverture, rachis='#5a544e', seed=34),
        FeatherStyle('rectrice_centrale', inner=0.76, outer=0.62, tip=0.2, tip_round=0.9, down=0.06, barb_density=90, barb_angle=0.6, splits=0.03, colors=rectrice_centrale, rachis='#3a4a36', seed=35),
        FeatherStyle('rectrice', inner=0.66, outer=0.4, tip=0.42, tip_round=1.7, down=0.06, barb_density=95, barb_angle=0.65, splits=0.02, colors=rectrice, rachis='#3a3434', seed=36),
        FeatherStyle('sous_alaire', inner=0.8, outer=0.8, tip=0.35, tip_round=1.0, down=0.3, barb_density=36, splits=0.08, colors=sous_alaire, rachis='#d0d0c8', seed=37),
        FeatherStyle('contour', inner=0.9, outer=0.9, tip=0.62, tip_round=0.7, down=0.22, barb_density=46, barb_angle=0.5, splits=0.07, colors=contour, rachis='#e6e6e0', contour=True, seed=38),
        FeatherStyle('contour_fin', inner=0.9, outer=0.9, tip=0.65, tip_round=0.65, down=0.18, barb_density=38, barb_angle=0.45, splits=0.05, colors=contour, rachis='#f2f2ee', contour=True, seed=39),
        FeatherStyle('gorge', inner=0.95, outer=0.95, tip=0.55, tip_round=0.55, down=0.2, barb_density=30, barb_angle=0.35, splits=0.0, colors=gorge, rachis='#eeeeea', contour=True, seed=40),
    ]


# ---------------------------------------------------------------------------------------------
# Silhouette du corps : profil (y, centre z, demi-largeur, demi-hauteur), de la queue au front.
# Poitrine profonde (muscles du vol), cou très court, grosse tête ronde.
PROFIL = [
    (-2.05, 0.24, 0.22, 0.2),
    (-1.78, 0.16, 0.5, 0.46),
    (-1.3, 0.06, 0.74, 0.7),
    (-0.6, -0.02, 0.88, 0.9),
    (0.1, -0.06, 0.9, 0.96),
    (0.62, -0.02, 0.84, 0.9),
    (0.98, 0.2, 0.7, 0.72),
    (1.22, 0.5, 0.6, 0.6),
    (1.5, 0.72, 0.62, 0.6),
    (1.8, 0.78, 0.56, 0.53),
    (2.04, 0.77, 0.38, 0.36),
    (2.16, 0.76, 0.0, 0.0),
]
TETE = np.array([0.0, 1.55, 0.78])  # centre de la tête
R_TETE = 0.62
OEIL = np.array([0.47, 1.68, 0.86])  # œil droit (grand, noir)
R_OEIL = 0.15
BEC = (2.0, 3.85, 0.8)  # bec : départ, pointe (y), hauteur (z)


def zone_gorge(p):
    """Le gorgerin : sous le bec, de la base du bec au haut de la poitrine, jusqu'au bas des joues."""
    h = (p - TETE) / R_TETE
    return h[2] < -0.12 and h[1] > -0.55 and abs(h[0]) < 0.92 - 0.35 * max(0, h[2] + 0.12) and p[1] > 0.9 and np.linalg.norm(h) < 1.45


def couleur_zone(p, n):
    """Couleur du plumage : calotte et dos verts, gorgerin rubis, menton noir, collier blanc, flancs gris-vert."""
    x, y, z = p
    ax = abs(x)
    h = (p - TETE) / R_TETE
    hx, hy, hz = abs(h[0]), h[1], h[2]
    if y > 0.9 and np.linalg.norm(h) < 1.45:
        # Tache blanche derrière l'œil.
        e = (p - OEIL * np.array([np.sign(x) or 1, 1, 1])) / R_TETE
        if -0.55 < e[1] < -0.28 and abs(e[2] - 0.02) < 0.12 and hx > 0.5:
            return BLANC
        # Lore et zone sous l'œil noir velours, jusqu'au menton.
        if hy > 0.32 and -0.28 < hz < 0.08 and hx > 0.36:
            return NOIR_VELOURS
        if zone_gorge(p):
            if hy > 0.62 and hz > -0.42:
                return NOIR_VELOURS  # menton
            # Bord du gorgerin plus sombre (vu de biais), cœur rubis.
            edge = hx > 0.72 - 0.3 * max(0, h[2] + 0.12) or hy < -0.35
            return RUBIS_FONCE if edge else RUBIS
        if hz < -0.15 and hy < -0.2:
            return BLANC  # collier blanc sous le gorgerin
        if hz < 0.2 and hy < -0.5:
            return VERT_BRONZE  # nuque
        return VERT
    # Corps : dos vert, flancs gris-vert, ventre gris clair, collier blanc en haut de la poitrine.
    up = np.clip((n[2] - 0.05) / 0.45, 0, 1)
    if y < -1.6 and n[2] < 0:
        return BLANC * 0.95  # sous-caudales
    dos = VERT_BRONZE if y < -1.2 else VERT
    centre = np.clip((0.5 - ax) / 0.3, 0, 1) * np.clip((-n[2] + 0.1) / 0.4, 0, 1)
    dessous = GRIS_VERT * (1 - centre) + GRIS_CLAIR * centre
    if y > 0.8 and n[2] < 0.1 and ax < 0.62:
        dessous = BLANC  # étroit collier blanc sous le gorgerin
    return dessous * (1 - up) + dos * up


def irise(p, n):
    """Zones à reflets métalliques (iridescence) : gorgerin, calotte, dos."""
    if p[1] > 0.9 and zone_gorge(p):
        return True
    col = couleur_zone(p, n)
    return bool(np.allclose(col, VERT) or np.allclose(col, VERT_BRONZE))


def taille_contour(p, n):
    """Longueur des plumes de contour (cm) selon la zone."""
    if p[1] > 0.9:
        d = np.linalg.norm((p - TETE) / R_TETE)
        if d < 1.45:
            if zone_gorge(p):
                return 0.2
            return 0.13 if p[1] > 1.85 else 0.17
        return 0.24
    if n[2] < -0.4:
        return 0.36
    if abs(p[0]) > 0.7 and abs(n[0]) > 0.6:
        return 0.42  # flancs
    if p[1] < -1.4:
        return 0.32
    return 0.36
