"""Paramètres de la mésange bleue (Cyanistes caeruleus) : couleurs, styles de plumes, zones du plumage.

Unités : centimètres. Repère Blender : X vers la droite de l'oiseau, Y vers l'avant, Z vers le haut.
"""
import numpy as np
from textures import FeatherStyle, srgb

NOM = 'Mésange bleue'

# Teintes relevées sur photos de référence (sRGB).
BLEU = srgb('#1c58b8')       # calotte, couvertures
BLEU_FONCE = srgb('#2a5aa0')  # rémiges (bord externe)
BLEU_GRIS = srgb('#5f86b8')
MARINE = srgb('#141c40')      # bandeau oculaire, collier
BLANC = srgb('#f3f2ec')
JAUNE = srgb('#f2cf1f')       # dessous
VERT = srgb('#7f9437')        # dos
VERT_JAUNE = srgb('#a7b04c')  # croupion
GRIS_FONCE = srgb('#363a42')  # vexille interne des rémiges
GRIS = srgb('#7d8590')
NOIR = srgb('#141414')


def _mix(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + b * t


def _web(inner, outer, s, v, edge=None, edge_w=0.12):
    """Vexille intérieur / extérieur avec liseré éventuel sur le bord intérieur."""
    col = np.where((s >= 0)[..., None], outer, inner) * np.ones(s.shape + (3,))
    # Transition douce près du rachis.
    col = _mix(inner * np.ones(s.shape + (3,)), outer * np.ones(s.shape + (3,)), (s + 0.08) / 0.16)
    if edge is not None:
        col = np.where(((s < 0) & (-s > 0.82 - edge_w))[..., None], _mix(col, edge * np.ones_like(col), 0.6), col)
    return col


def styles():
    def primaire(s, v, rng):
        col = _web(GRIS_FONCE, BLEU_FONCE * 1.05, s, v, edge=GRIS)
        return _mix(col, GRIS_FONCE * 0.8 * np.ones_like(col), (v - 0.85) / 0.15)  # pointe sombre

    def secondaire(s, v, rng):
        col = _web(GRIS_FONCE, BLEU_FONCE, s, v, edge=GRIS)
        return _mix(col, BLANC * 0.85 * np.ones_like(col), (v - 0.94) / 0.06 * (np.abs(s) > 0.2))

    def tertiaire(s, v, rng):
        col = _web(GRIS_FONCE * 1.1, BLEU_GRIS, s, v)
        tip = (v > 0.86 - 0.05 * np.abs(s))
        col = np.where(tip[..., None], BLANC, col)
        return np.where((s > 0.55)[..., None], _mix(col, BLANC * np.ones_like(col), 0.55), col)

    def grande_couv(s, v, rng):
        col = _web(BLEU_FONCE * 0.9, BLEU, s, v)
        # Pointe blanche : forme la barre alaire.
        return np.where((v > 0.72 + 0.04 * np.abs(s))[..., None], BLANC, col)

    def couv_primaire(s, v, rng):
        return _web(MARINE * 1.2, BLEU_FONCE, s, v)

    def moyenne_couv(s, v, rng):
        return _web(BLEU * 0.85, BLEU, s, v)

    def alule(s, v, rng):
        return _web(MARINE, BLEU_FONCE * 0.9, s, v)

    def rectrice(s, v, rng):
        col = _web(GRIS_FONCE * 1.1, BLEU_FONCE * 1.08, s, v)
        return _mix(col, GRIS_FONCE * np.ones_like(col), (v - 0.9) / 0.1 * 0.6)

    def rectrice_ext(s, v, rng):
        col = rectrice(s, v, rng)
        return np.where((s > 0.35)[..., None], _mix(col, BLANC * np.ones_like(col), 0.85), col)

    def sous_alaire(s, v, rng):
        return _mix(BLANC * 0.93 * np.ones(s.shape + (3,)), GRIS * np.ones(s.shape + (3,)), (0.3 - v) / 0.3)

    def contour(s, v, rng):
        # Plume de contour neutre (teintée ensuite par la couleur de zone) : base grise duveteuse, bout clair.
        # Couleur uniforme (la base duveteuse, plus grise, reste cachée sous les plumes voisines).
        light = np.ones(s.shape + (3,)) * 0.95
        return _mix(np.ones(s.shape + (3,)) * 0.8, light, (v - 0.04) / 0.12)

    return [
        FeatherStyle('primaire', inner=0.86, outer=0.36, tip=0.42, tip_round=1.6, down=0.06, barb_density=110, barb_angle=0.7, splits=0.035, colors=primaire, rachis='#59647a', seed=11),
        FeatherStyle('primaire_ext', inner=0.8, outer=0.3, tip=0.45, tip_round=1.8, down=0.06, barb_density=110, barb_angle=0.75, splits=0.035, emarg=0.35, colors=primaire, rachis='#59647a', seed=12),
        FeatherStyle('secondaire', inner=0.84, outer=0.55, tip=0.24, tip_round=0.8, down=0.07, barb_density=100, barb_angle=0.6, splits=0.04, colors=secondaire, rachis='#5a6680', seed=13),
        FeatherStyle('tertiaire', inner=0.82, outer=0.72, tip=0.16, tip_round=0.9, down=0.08, barb_density=95, splits=0.04, colors=tertiaire, rachis='#7d8696', seed=14),
        FeatherStyle('grande_couverture', inner=0.8, outer=0.66, tip=0.2, tip_round=1.0, down=0.12, barb_density=70, splits=0.05, colors=grande_couv, rachis='#9db7dc', seed=15),
        FeatherStyle('couverture_primaire', inner=0.78, outer=0.5, tip=0.22, tip_round=1.1, down=0.1, barb_density=72, splits=0.05, colors=couv_primaire, rachis='#7f95b8', seed=16),
        FeatherStyle('moyenne_couverture', inner=0.8, outer=0.75, tip=0.3, tip_round=1.0, down=0.2, barb_density=80, splits=0.06, colors=moyenne_couv, rachis='#8faad2', seed=17),
        FeatherStyle('alule', inner=0.7, outer=0.42, tip=0.25, tip_round=1.2, down=0.08, barb_density=80, splits=0.04, colors=alule, rachis='#6d7fa0', seed=18),
        FeatherStyle('rectrice', inner=0.78, outer=0.52, tip=0.22, tip_round=0.8, down=0.06, barb_density=95, barb_angle=0.6, splits=0.04, colors=rectrice, rachis='#55617a', seed=19),
        FeatherStyle('rectrice_ext', inner=0.78, outer=0.45, tip=0.24, tip_round=0.8, down=0.06, barb_density=95, barb_angle=0.6, splits=0.04, colors=rectrice_ext, rachis='#6a7488', seed=20),
        FeatherStyle('sous_alaire', inner=0.8, outer=0.8, tip=0.35, tip_round=1.0, down=0.3, barb_density=36, splits=0.08, colors=sous_alaire, rachis='#e8e6e0', seed=21),
        FeatherStyle('contour', inner=0.9, outer=0.9, tip=0.62, tip_round=0.7, down=0.22, barb_density=46, barb_angle=0.5, splits=0.07, colors=contour, rachis='#e6e6e0', contour=True, seed=22),
        FeatherStyle('contour_fin', inner=0.9, outer=0.9, tip=0.65, tip_round=0.65, down=0.18, barb_density=38, barb_angle=0.45, splits=0.05, colors=contour, rachis='#f2f2ee', contour=True, seed=23),
    ]


# ---------------------------------------------------------------------------------------------
# Silhouette du corps : profil (y, centre z, demi-largeur, demi-hauteur), de la queue au front.
PROFIL = [
    (-3.40, 0.36, 0.38, 0.32),
    (-2.95, 0.26, 0.86, 0.74),
    (-2.25, 0.10, 1.26, 1.14),
    (-1.25, 0.00, 1.56, 1.48),
    (-0.25, -0.06, 1.68, 1.60),
    (0.65, -0.06, 1.64, 1.62),
    (1.30, 0.12, 1.46, 1.48),
    (1.82, 0.52, 1.22, 1.24),
    (2.30, 0.92, 1.23, 1.18),
    (2.80, 1.04, 1.18, 1.12),
    (3.22, 1.00, 0.96, 0.90),
    (3.52, 0.95, 0.58, 0.56),
    (3.66, 0.93, 0.0, 0.0),
]
TETE = np.array([0.0, 2.62, 1.03])  # centre de la tête
R_TETE = 1.2
OEIL = np.array([0.93, 2.98, 1.14])  # œil droit (symétrique)
R_OEIL = 0.2


def couleur_zone(p, n):
    """Couleur du plumage au point p (normale n) : calotte, joues, bandeau, collier, bavette, dos, ventre…"""
    x, y, z = p
    ax = abs(x)
    h = (p - TETE) / R_TETE
    hx, hy, hz = abs(h[0]), h[1], h[2]
    head = y > 1.75 and np.linalg.norm(h) < 1.35
    if head:
        # Bavette noire sous le bec.
        if hz < -0.45 and hy > 0.05 and hx < 0.38:
            return NOIR
        # Collier marine qui ceinture la joue blanche par le bas et rejoint la nuque.
        if -1.05 < hz < -0.58 and not (hy > 0.2 and hx < 0.4):
            return MARINE
        # Bandeau oculaire marine : du bec à la nuque, à hauteur de l'œil.
        eye_z = (OEIL[2] - TETE[2]) / R_TETE
        if abs(hz - eye_z + 0.02 - 0.12 * max(0, -hy)) < 0.16 and hx > 0.22:
            return MARINE
        # Calotte bleue, cerclée de blanc (front et sourcil blancs).
        if hz > 0.33:
            if hy > 0.62:
                return BLANC  # front
            return BLEU
        if hz > 0.2 and hx > 0.2:
            return BLANC  # bandeau blanc entre calotte et bandeau oculaire
        if hy < -0.45 and hz > -0.62:
            return MARINE if hz < 0.2 else BLEU  # nuque
        if hz > -0.62:
            return BLANC  # joue
        return MARINE
    # Corps : dos vert, croupion vert-jaune, dessous jaune avec trait ventral, sous-caudales blanches.
    up = np.clip((n[2] - 0.15) / 0.4, 0, 1)  # dos vert, flancs et ventre jaunes
    if y < -2.6 and n[2] < 0:
        return BLANC
    dos = VERT_JAUNE if y < -1.6 else VERT
    dessous = JAUNE * (0.96 if ax < 0.14 and -1.4 < y < 0.9 else 1.0)
    if ax < 0.12 and -1.4 < y < 0.9 and n[2] < -0.3:
        dessous = _mix(JAUNE, GRIS * 0.9, np.array(0.45))
    col = dessous * (1 - up) + dos * up
    # Bleu-gris sur les épaules près de l'attache des ailes.
    if ax > 1.0 and z > 0.4 and -0.5 < y < 1.2:
        col = col * 0.6 + BLEU_GRIS * 0.4
    return col


# Taille des plumes de contour (longueur en cm) selon la zone.
def taille_contour(p, n):
    x, y, z = p
    if y > 1.8:
        d = np.linalg.norm((p - TETE) / R_TETE)
        if d < 1.3:
            return 0.26 if p[1] > 3.0 else 0.33  # front et face très fins, calotte un peu plus longue
        return 0.45
    if y > 1.2:
        return 0.55
    if n[2] < -0.4:
        return 0.82  # ventre
    if abs(x) > 1.2 and abs(n[0]) > 0.6:
        return 0.98  # flancs
    if y < -2.2:
        return 0.75
    return 0.82
