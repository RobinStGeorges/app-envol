"""Paramètres de la chouette hulotte (Strix aluco), forme brune.

Unités : même échelle que le gypaète (le jeu ramène le modèle à l'envergure du catalogue, 0,95 m) ;
rapport longueur / envergure ≈ 0,4. Repère Blender : X vers la droite de l'oiseau, Y vers l'avant, Z vers le haut.

Traits retenus :
  - grosse tête ronde sans aigrettes, à peine plus étroite que le corps ;
  - disque facial gris-roux bordé d'un liseré sombre, plumes rayonnant autour de chaque œil ;
  - « sourcils » clairs en X entre les yeux, au-dessus du bec ;
  - grands yeux noirs tournés vers l'avant ;
  - petit bec crochu jaune corne, en partie caché par les soies ;
  - dessus brun roux marbré de stries sombres, rangée de taches blanches sur les scapulaires ;
  - dessous chamois strié en long et finement barré ;
  - ailes larges et arrondies, rémiges et queue courte barrées de brun sombre ;
  - pattes et doigts emplumés jusqu'aux serres.
"""
import numpy as np
from textures import FeatherStyle, srgb

NOM = 'Chouette hulotte'

BRUN = srgb('#7a5638')          # dos
BRUN_ROUX = srgb('#8e6440')
BRUN_FONCE = srgb('#3f2a1b')    # stries, barres
CHAMOIS = srgb('#c99f72')       # dessous
CHAMOIS_CLAIR = srgb('#d8b78e')
DISQUE = srgb('#8f7860')        # disque facial
LISERE = srgb('#4a3222')        # bord du disque
SOURCIL = srgb('#c9b598')       # X clair entre les yeux
BLANC = srgb('#efe6d6')         # taches des scapulaires
CORNE = srgb('#d9c48f')
GRIFFE = srgb('#2a2420')


def _mix(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + b * t


def _const(c, s):
    return np.ones(s.shape + (3,)) * c


def _bandes(v, n, phase=0.0, larg=0.32):
    """1 dans les barres sombres (n barres le long de la plume), 0 ailleurs, bords doux."""
    x = (v * n + phase) % 1.0
    return np.clip((larg - np.abs(x - 0.5) * 2 + 0.2) / 0.2, 0, 1) * (1 - np.clip((0.06 - v) / 0.06, 0, 1))


def styles():
    def marbre(base, strie=0.6):
        """Plume brune à strie centrale sombre et petites vermiculures (marbrure de la hulotte)."""
        def f(s, v, rng):
            col = _mix(_const(base * 0.88, s), _const(base * 1.12, s), (np.abs(s) - 0.15) / 0.6)
            vermi = 0.5 + 0.5 * np.sin(s * 23 + v * 31 + np.sin(v * 17) * 2.5)
            col = _mix(col, _const(BRUN_FONCE, s), (vermi - 0.78) / 0.22 * 0.6)
            t = (0.11 - np.abs(s)) / 0.06 * np.clip((v - 0.1) / 0.3, 0, 1) * strie
            return _mix(col, _const(BRUN_FONCE * 0.9, s), t)
        return f

    def dessous(s, v, rng):
        col = _mix(_const(CHAMOIS * 0.95, s), _const(CHAMOIS_CLAIR, s), (v - 0.2) / 0.6)
        strie = (0.09 - np.abs(s)) / 0.05 * np.clip((v - 0.15) / 0.3, 0, 1)
        barre = _bandes(v, 3.0, 0.3, 0.12) * np.clip((np.abs(s) - 0.12) / 0.2, 0, 1) * 0.55
        return _mix(col, _const(BRUN_FONCE, s), np.maximum(strie, barre))

    def scapulaire(s, v, rng):
        col = marbre(BRUN_ROUX, 0.7)(s, v, rng)
        # grande tache blanche sur la vexille externe, vers la pointe
        tache = np.clip((0.22 - np.hypot((s - 0.45) * 1.3, (v - 0.68) * 1.1)) / 0.08, 0, 1)
        return _mix(col, _const(BLANC, s), tache)

    def remige(base, n):
        def f(s, v, rng):
            col = _mix(_const(base * 0.95, s), _const(base * 1.15, s), (s + 0.2) / 0.8)
            col = _mix(col, _const(BRUN_FONCE, s), _bandes(v, n, 0.15) * 0.55)
            return _mix(col, _const(CHAMOIS * 0.9, s), (v - 0.93) / 0.07)  # liseré clair au bout
        return f

    def disque(s, v, rng):
        """Neutre (la couleur de la zone vient des sommets) ; fines barres concentriques plus sombres."""
        col = _mix(_const(0.86, s), _const(1.0, s), v)
        fines = 0.5 + 0.5 * np.sin(v * 22)
        return col * (1 - np.clip((fines - 0.85) / 0.15, 0, 1) * 0.3)[..., None]

    def sous_alaire(s, v, rng):
        return _mix(_const(CHAMOIS_CLAIR, s), _const(CHAMOIS, s), v) * (1 - 0.25 * _bandes(v, 2.5, 0.2, 0.15))[..., None]

    def blanc(s, v, rng):
        return _mix(_const(0.85, s), _const(0.98, s), (v - 0.05) / 0.2)

    return [
        FeatherStyle('primaire', inner=0.72, outer=0.42, tip=0.34, tip_round=1.3, down=0.05, barb_density=120, barb_angle=0.7, splits=0.03, emarg=0.0, colors=remige(BRUN_ROUX, 5.5), rachis='#5a4430', seed=71),
        FeatherStyle('primaire_doigt', inner=0.68, outer=0.4, tip=0.4, tip_round=1.4, down=0.05, barb_density=120, barb_angle=0.75, splits=0.03, emarg=0.3, colors=remige(BRUN_ROUX, 5.5), rachis='#5a4430', seed=72),
        FeatherStyle('secondaire', inner=0.82, outer=0.6, tip=0.22, tip_round=1.1, down=0.06, barb_density=110, barb_angle=0.6, splits=0.04, colors=remige(BRUN, 4.5), rachis='#6a503a', seed=73),
        FeatherStyle('tertiaire', inner=0.85, outer=0.75, tip=0.28, tip_round=1.0, down=0.08, barb_density=90, splits=0.04, colors=marbre(BRUN_ROUX, 0.7), rachis='#6a503a', seed=74),
        FeatherStyle('couverture', inner=0.85, outer=0.78, tip=0.32, tip_round=1.0, down=0.14, barb_density=80, splits=0.05, colors=marbre(BRUN_ROUX), rachis='#5a4430', seed=75),
        FeatherStyle('scapulaire', inner=0.88, outer=0.85, tip=0.36, tip_round=0.95, down=0.15, barb_density=70, splits=0.05, colors=scapulaire, rachis='#5a4430', seed=76),
        FeatherStyle('rectrice', inner=0.8, outer=0.7, tip=0.3, tip_round=1.3, down=0.05, barb_density=110, barb_angle=0.6, splits=0.03, colors=remige(BRUN_ROUX, 5.0), rachis='#6a503a', seed=77),
        FeatherStyle('sous_alaire', inner=0.88, outer=0.88, tip=0.38, tip_round=1.0, down=0.35, barb_density=45, splits=0.08, colors=sous_alaire, rachis='#d8c8b0', seed=78),
        FeatherStyle('dos', inner=0.92, outer=0.92, tip=0.5, tip_round=0.85, down=0.22, barb_density=55, barb_angle=0.5, splits=0.06, colors=marbre(BRUN), rachis='#5a4430', contour=True, seed=79),
        FeatherStyle('dessous', inner=0.92, outer=0.92, tip=0.55, tip_round=0.75, down=0.3, barb_density=45, barb_angle=0.45, splits=0.08, colors=dessous, rachis='#8a6a4a', contour=True, seed=80),
        FeatherStyle('disque', inner=0.88, outer=0.88, tip=0.45, tip_round=0.95, down=0.25, barb_density=40, barb_angle=0.4, splits=0.1, colors=disque, rachis='#9a8064', contour=True, seed=81),
        FeatherStyle('contour', inner=0.9, outer=0.9, tip=0.62, tip_round=0.7, down=0.25, barb_density=50, barb_angle=0.5, splits=0.07, colors=blanc, rachis='#f0eee8', contour=True, seed=82),
    ]


# ---------------------------------------------------------------------------------------------
# Silhouette : corps trapu, pas de cou visible, très grosse tête ronde à face aplatie.
# (y, z du centre, demi-largeur, demi-hauteur)
PROFIL = [
    (-2.9, 0.3, 0.3, 0.25),
    (-2.5, 0.22, 0.95, 0.8),
    (-1.8, 0.1, 1.45, 1.25),
    (-0.9, 0.05, 1.72, 1.5),
    (0.0, 0.08, 1.75, 1.55),
    (0.8, 0.2, 1.62, 1.5),
    (1.4, 0.4, 1.55, 1.48),
    (2.0, 0.55, 1.62, 1.55),
    (2.6, 0.62, 1.6, 1.53),
    (3.05, 0.6, 1.44, 1.4),
    (3.35, 0.55, 1.12, 1.15),
    (3.5, 0.52, 0.55, 0.6),
    (3.55, 0.5, 0.0, 0.0),
]
TETE = np.array([0.0, 2.4, 0.6])
R_TETE = 1.65
OEIL = np.array([0.62, 3.28, 0.82])
R_OEIL = 0.36
AXE_OEIL = (0.32, 1.0, 0.04)    # yeux tournés vers l'avant (vision binoculaire)
BEC = (3.32, 3.9, 0.3)        # départ, pointe (y), hauteur (z)


def face(p, n):
    """Point du disque facial : avant de la tête, normale tournée vers l'avant."""
    return p[1] > 2.75 and n[1] > 0.35 and np.linalg.norm((p - TETE) / R_TETE) < 1.35


def centre_disque(p):
    """Centre du demi-disque (l'œil du même côté)."""
    return OEIL * np.array([1 if p[0] >= 0 else -1, 1, 1])


def couleur_zone(p, n, style='dos'):
    x, y, z = p
    if face(p, n):
        c = centre_disque(p)
        d = np.linalg.norm(p - c)
        # X clair : bande entre les yeux, de la base du bec vers le haut des yeux
        if abs(x) < 0.32 and z > 0.15 and z < 1.45:
            return SOURCIL
        if abs(x) < 0.75 and 1.0 < z < 1.35 and abs(x) > 0.15:
            return SOURCIL * 0.95
        if d > 1.05:
            return LISERE   # liseré sombre du disque
        return DISQUE
    if style in ('dos', 'dessous'):
        return np.array([1.0, 1.0, 1.0])  # la texture porte la couleur
    return BRUN


def style_zone(p, n):
    if face(p, n):
        return 'disque'
    up = (n[2] - 0.05) / 0.45
    if p[1] > 2.2:
        return 'dos' if n[2] > -0.2 else 'dessous'   # calotte et nuque marbrées, gorge chamois
    return 'dos' if up > 0.5 else 'dessous'


def taille_contour(p, n):
    if face(p, n):
        return 0.3
    if p[1] > 2.2:
        return 0.48
    if n[2] < -0.4:
        return 0.85
    if p[1] < -2.2:
        return 0.65
    return 0.8
