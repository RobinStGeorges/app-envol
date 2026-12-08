"""Paramètres du gypaète barbu (Gypaetus barbatus), adulte.

Unités : décimètres (taille réelle : ~1,1 m du bec au bout de la queue, ~2,7 m d'envergure).
Repère Blender : X vers la droite de l'oiseau, Y vers l'avant, Z vers le haut.

Traits retenus :
  - longues ailes étroites et pointues, « doigts » discrets (primaires échancrées) ;
  - longue queue en losange (cunéiforme), 12 rectrices ;
  - tête entièrement emplumée, crème ; bandeau noir du bec à l'œil, « barbe » de soies noires sous le bec ;
  - œil jaune pâle cerclé d'un anneau rouge vif (sclérotique) ;
  - cou, poitrine, ventre et « culottes » roux-orangé (bains de boue ferrugineuse) ;
  - dos et ailes gris ardoise, chaque plume marquée d'une fine strie blanche le long du rachis.
"""
import numpy as np
from textures import FeatherStyle, srgb

NOM = 'Gypaète barbu'

CREME = srgb('#efe3c6')         # tête
CREME_ROUX = srgb('#ecc796')    # nuque, transition vers le roux
ROUX = srgb('#d8884a')          # cou, poitrine, ventre
ROUX_CLAIR = srgb('#e3a066')
ROUX_FONCE = srgb('#b9693a')
NOIR = srgb('#141313')          # bandeau, barbe
ARDOISE = srgb('#41454c')       # dos, couvertures
ARDOISE_CLAIR = srgb('#5b6068')
ARDOISE_FONCE = srgb('#26282d') # rémiges, queue
STRIE = srgb('#e9e5da')         # strie blanche le long du rachis
GRIS_BEC = srgb('#8c877d')
GRIS_PATTE = srgb('#7c7e80')


def _mix(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + b * t


def _const(c, s):
    return np.ones(s.shape + (3,)) * c


def styles():
    def strie(base, larg=0.07, force=0.9):
        """Plume ardoise avec une strie claire le long du rachis, plus nette vers la pointe."""
        def f(s, v, rng):
            col = _mix(_const(base * 0.85, s), _const(base * 1.12, s), (np.abs(s) - 0.2) / 0.6)
            t = (larg - np.abs(s)) / (larg * 0.6) * np.clip((v - 0.15) / 0.4, 0, 1) * force
            return _mix(col, _const(STRIE, s), t)
        return f

    def primaire(s, v, rng):
        col = _mix(_const(ARDOISE_FONCE * 0.85, s), _const(ARDOISE_FONCE * 1.1, s), (s + 0.1) / 0.5)
        return _mix(col, _const(ARDOISE_FONCE * 0.8, s), (v - 0.75) / 0.25)

    def rectrice(s, v, rng):
        col = _mix(_const(ARDOISE_FONCE * 1.05, s), _const(ARDOISE * 1.05, s), (np.abs(s) - 0.15) / 0.5)
        t = (0.05 - np.abs(s)) / 0.03 * np.clip((v - 0.2) / 0.5, 0, 1) * 0.55
        return _mix(col, _const(STRIE * 0.85, s), t)

    def sous_alaire(s, v, rng):
        return _mix(_const(ARDOISE_CLAIR * 0.9, s), _const(ARDOISE * 0.9, s), (0.5 - v) / 0.5)

    def contour(s, v, rng):
        return _mix(_const(0.82, s), _const(0.97, s), (v - 0.05) / 0.15)

    return [
        FeatherStyle('primaire', inner=0.68, outer=0.38, tip=0.3, tip_round=1.0, down=0.04, barb_density=150, barb_angle=0.75, splits=0.03, emarg=0.0, colors=primaire, rachis='#55524e', seed=51),
        FeatherStyle('primaire_doigt', inner=0.62, outer=0.34, tip=0.38, tip_round=1.2, down=0.04, barb_density=150, barb_angle=0.8, splits=0.03, emarg=0.5, colors=primaire, rachis='#55524e', seed=52),
        FeatherStyle('secondaire', inner=0.8, outer=0.52, tip=0.18, tip_round=0.7, down=0.05, barb_density=130, barb_angle=0.6, splits=0.04, colors=strie(ARDOISE_FONCE * 1.1, 0.04, 0.3), rachis='#8a867f', seed=53),
        FeatherStyle('tertiaire', inner=0.8, outer=0.7, tip=0.24, tip_round=0.9, down=0.06, barb_density=110, splits=0.04, colors=strie(ARDOISE, 0.06, 0.6), rachis='#c9c5bc', seed=54),
        FeatherStyle('couverture', inner=0.82, outer=0.72, tip=0.3, tip_round=0.95, down=0.12, barb_density=90, splits=0.05, colors=strie(ARDOISE * 0.95, 0.06, 0.75), rachis='#d9d5cc', seed=55),
        FeatherStyle('couverture_fine', inner=0.85, outer=0.8, tip=0.42, tip_round=0.8, down=0.15, barb_density=70, splits=0.06, colors=strie(ARDOISE_CLAIR, 0.1), rachis='#efece4', seed=56),
        FeatherStyle('rectrice', inner=0.78, outer=0.62, tip=0.3, tip_round=1.1, down=0.05, barb_density=130, barb_angle=0.6, splits=0.03, colors=rectrice, rachis='#d9d5cb', seed=57),
        FeatherStyle('sous_alaire', inner=0.85, outer=0.85, tip=0.35, tip_round=1.0, down=0.3, barb_density=50, splits=0.08, colors=sous_alaire, rachis='#b5b5b0', seed=58),
        FeatherStyle('dos', inner=0.9, outer=0.9, tip=0.45, tip_round=0.85, down=0.18, barb_density=60, barb_angle=0.5, splits=0.06, colors=strie(ARDOISE, 0.09), rachis='#efece4', contour=True, seed=59),
        FeatherStyle('contour', inner=0.9, outer=0.9, tip=0.62, tip_round=0.7, down=0.22, barb_density=50, barb_angle=0.5, splits=0.07, colors=contour, rachis='#f0eee8', contour=True, seed=60),
        FeatherStyle('lancéolée', inner=0.75, outer=0.75, tip=0.75, tip_round=0.45, down=0.15, barb_density=45, barb_angle=0.45, splits=0.08, colors=contour, rachis='#f4efe6', contour=True, seed=61),
    ]


# ---------------------------------------------------------------------------------------------
# Silhouette : corps long et fuselé, cou épais (plumes lancéolées), tête assez petite.
PROFIL = [
    (-3.1, 0.25, 0.25, 0.22),
    (-2.7, 0.16, 0.7, 0.6),
    (-2.0, 0.06, 1.1, 0.95),
    (-1.0, 0.0, 1.3, 1.15),
    (0.0, -0.05, 1.32, 1.2),
    (0.8, 0.0, 1.2, 1.1),
    (1.5, 0.22, 0.95, 0.9),
    (2.0, 0.48, 0.74, 0.74),
    (2.4, 0.68, 0.64, 0.64),
    (2.8, 0.82, 0.6, 0.58),
    (3.15, 0.84, 0.52, 0.5),
    (3.42, 0.8, 0.32, 0.32),
    (3.56, 0.78, 0.0, 0.0),
]
TETE = np.array([0.0, 2.95, 0.84])
R_TETE = 0.6
OEIL = np.array([0.4, 3.13, 0.97])
R_OEIL = 0.14
BEC = (3.3, 4.4, 0.78)  # départ, pointe (y), hauteur (z)


def masque(p):
    """Bandeau noir : de la base du bec à l'œil, prolongé un peu derrière l'œil."""
    h = (p - TETE) / R_TETE
    if np.linalg.norm(h) > 1.5 or abs(h[0]) < 0.25:
        return False
    return -0.1 < h[2] - 0.12 * (h[1] - 0.3) < 0.3 and h[1] > -0.25


def couleur_zone(p, n, dos=True):
    x, y, z = p
    ax = abs(x)
    h = (p - TETE) / R_TETE
    if y > 2.3 and np.linalg.norm(h) < 1.5:
        if masque(p):
            return NOIR
        if h[2] < -0.45 and h[1] > 0.3 and ax < 0.35:
            return NOIR * 1.2  # menton, naissance de la barbe
        return CREME if y > 2.55 else CREME_ROUX
    # Corps : dessus ardoise (texture « dos »), cou et dessous roux.
    up = np.clip((n[2] - 0.15) / 0.4, 0, 1)
    if y > 1.4:
        up *= np.clip((1.9 - y) / 0.5, 0, 1)  # le cou est roux tout autour
    dessous = ROUX if y > -1.0 else ROUX_CLAIR
    if y < -2.4 and n[2] < 0:
        dessous = ROUX_FONCE
    # Plume « dos » : la texture porte déjà l'ardoise et la strie (couleur blanche) ; sinon ardoise unie.
    return dessous * (1 - up) + (np.array([1.0, 1.0, 1.0]) if dos else ARDOISE) * up


def style_zone(p, n):
    """Type de plume de contour : tête (fines), cou (lancéolées), dos (ardoise striée), dessous."""
    h = (p - TETE) / R_TETE
    if p[1] > 2.3 and np.linalg.norm(h) < 1.5:
        return 'contour'
    if p[1] > 1.3:
        return 'lancéolée'
    up = (n[2] - 0.15) / 0.4
    return 'dos' if up > 0.5 else 'contour'


def taille_contour(p, n):
    if p[1] > 2.3:
        d = np.linalg.norm((p - TETE) / R_TETE)
        if d < 1.5:
            return 0.24 if p[1] > 3.2 else 0.3
    if p[1] > 1.3:
        return 0.55  # plumes lancéolées du cou
    if n[2] < -0.4:
        return 0.75
    if p[1] < -2.3:
        return 0.6
    return 0.8
