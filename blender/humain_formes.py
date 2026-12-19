"""Formes de Robin et Justine (champs de distance, sdf.py) : corps habillé, tête, mains, chaussures, cheveux.

Repère Blender : X = droite du personnage, Y = avant, Z = haut ; pieds sur z = 0 ; mètres, taille réelle.
Pose de repos : bras en « A » (28° du corps), légèrement fléchis, paumes vers les cuisses ; jambes droites.
Le jeu tourne les os à partir de cette pose (gltfHumain.ts).
"""
import math

import numpy as np

from sdf import (Ellipsoid, HalfSpace, Lambda, RoundBox, RoundCone, Sculpt, Shell, Sphere, Torus, patch, poly2d,
                 recess, rot, smax, smin)

V = lambda *a: np.array(a, dtype=np.float32)  # noqa: E731

# Matières (étiquettes) ------------------------------------------------------------------------
PEAU, VESTE, CHEMISE, PANTALON, REVERS, BOUTON, POCHETTE, CHEVEUX, BARBE, LEVRES = 1, 2, 3, 4, 5, 6, 7, 8, 9, 10
SEMELLE, CHAUSSURE, SOURCIL, BOIS, NOEUD, COL, LACET = 11, 12, 13, 14, 15, 16, 17
DENTELLE, GILET, ROBE, PERLE, TALON, BRIDE, ONGLE = 20, 21, 22, 23, 24, 25, 26
NOMS = {v: k for k, v in dict(PEAU=PEAU, VESTE=VESTE, CHEMISE=CHEMISE, PANTALON=PANTALON, REVERS=REVERS, BOUTON=BOUTON,
                               POCHETTE=POCHETTE, CHEVEUX=CHEVEUX, BARBE=BARBE, LEVRES=LEVRES, SEMELLE=SEMELLE,
                               CHAUSSURE=CHAUSSURE, SOURCIL=SOURCIL, BOIS=BOIS, NOEUD=NOEUD, COL=COL, LACET=LACET,
                               DENTELLE=DENTELLE, GILET=GILET, ROBE=ROBE, PERLE=PERLE, TALON=TALON, BRIDE=BRIDE,
                               ONGLE=ONGLE).items()}


def norm(v):
    v = np.asarray(v, dtype=np.float32)
    return v / np.linalg.norm(v)


class Perso:
    """Repères anatomiques d'un personnage (calculés à partir de quelques mesures)."""

    def __init__(self, nom):
        self.nom = nom
        robin = nom == 'robin'
        self.H = 1.85 if robin else 1.65
        k = self.H / 1.85
        # Articulations (côté droit, x > 0) -------------------------------------------------------
        self.epaule = V(0.18, -0.012, 1.485) if robin else V(0.158, -0.012, 1.338)
        self.alpha = math.radians(28)  # bras écartés du corps (pose en A)
        ua = V(math.sin(self.alpha), 0, -math.cos(self.alpha))
        self.L_bras = 0.335 if robin else 0.292
        self.L_avbras = 0.27 if robin else 0.236
        self.L_main = 0.19 if robin else 0.168
        self.coude = self.epaule + ua * self.L_bras
        self.dir_avbras = norm(V(math.sin(self.alpha), 0.16, -math.cos(self.alpha)))
        self.poignet = self.coude + self.dir_avbras * self.L_avbras
        self.hanche = V(0.092, 0.0, 0.93) if robin else V(0.088, 0.0, 0.835)
        self.genou = V(0.098, 0.012, 0.505) if robin else V(0.085, 0.012, 0.452)
        self.cheville = V(0.103, -0.018, 0.085) if robin else V(0.082, -0.016, 0.082)
        self.pied_len = 0.275 if robin else 0.24
        # Tronc, cou, tête ------------------------------------------------------------------------
        self.taille = 1.12 if robin else 0.99   # tour de taille (z)
        self.cou_bas = 1.51 if robin else 1.35
        self.menton = 1.622 if robin else 1.445
        self.tete_c = V(0, 0.0, 1.745) if robin else V(0, 0.0, 1.553)
        self.k = k


# =============================================================================================
# Robin
# =============================================================================================

def robin_corps(P: Perso):
    """Corps habillé : veste croisée bleu marine, chemise bleu ciel dans le V, pantalon à pli."""
    J = Sculpt()  # la veste (torse et manches), coupée à l'ourlet
    J.add(Ellipsoid((0, 0.004, 1.335), (0.168, 0.124, 0.165)), 0, VESTE)           # cage thoracique
    J.add(Ellipsoid((0, 0.036, 1.385), (0.148, 0.094, 0.098)), 0.03, VESTE)        # pectoraux
    for s in (1, -1):
        J.add(RoundCone((s * 0.06, -0.016, 1.49), (s * 0.168, -0.014, 1.452), 0.056, 0.054), 0.045, VESTE)  # ligne d'épaules en pente
    for s in (1, -1):
        J.add(Ellipsoid((s * 0.17, -0.012, 1.448), (0.06, 0.064, 0.054)), 0.035, VESTE)  # épaulettes
        J.add(Ellipsoid((s * 0.082, -0.09, 1.372), (0.068, 0.034, 0.085)), 0.03, VESTE)   # omoplates
    J.add(Ellipsoid((0, -0.016, 1.5), (0.092, 0.074, 0.05)), 0.035, VESTE)          # trapèzes
    J.add(Ellipsoid((0, 0.012, 1.13), (0.149, 0.108, 0.16)), 0.07, VESTE)          # taille
    J.add(Ellipsoid((0, 0.0, 0.982), (0.17, 0.118, 0.13)), 0.07, VESTE)            # bassin sous la veste
    # Manches (à partir de l'épaule, jusqu'au poignet), coude un peu marqué.
    for s in (1, -1):
        m = V(s, 1, 1)
        J.add(RoundCone(P.epaule * m + V(0, 0, -0.005), P.coude * m, 0.06, 0.053), 0.04, VESTE)
        J.add(RoundCone(P.coude * m, (P.poignet - P.dir_avbras * 0.012) * m, 0.055, 0.047), 0.02, VESTE)
    J.inter(HalfSpace((0, 0, 0.852), (0, 0, -1)), 0.004)                           # ourlet de la veste
    # Ouverture en V devant (chemise), creusée de 4 mm, et revers relevés de part et d'autre.
    base = Sculpt().add(Ellipsoid((0, 0.004, 1.335), (0.168, 0.124, 0.165))).add(Ellipsoid((0, 0.036, 1.385), (0.148, 0.094, 0.098)), 0.03) \
        .add(Ellipsoid((0, 0.012, 1.13), (0.149, 0.108, 0.16)), 0.07)
    vee = poly2d([(-0.0, 1.16), (0.064, 1.43), (0.04, 1.52), (-0.04, 1.52), (-0.064, 1.43)])
    J.sub(recess(base, lambda P3: np.maximum(vee(P3[:, 0], P3[:, 2]), 0.04 - P3[:, 1]), 0.005), 0.0015, CHEMISE)
    lap = [poly2d([(0.0, 1.17), (0.062, 1.425), (0.098, 1.40), (0.106, 1.445), (0.07, 1.485), (0.04, 1.5), (0.068, 1.43), (0.0, 1.2)])]
    lap.append(poly2d([(-x, z) for x, z in [(0.0, 1.17), (0.062, 1.425), (0.098, 1.40), (0.106, 1.445), (0.07, 1.485), (0.04, 1.5), (0.068, 1.43), (0.0, 1.2)]]))
    for f in lap:
        reg = lambda P3, f=f: np.maximum(f(P3[:, 0], P3[:, 2]), 0.04 - P3[:, 1])  # noqa: E731
        J.add(patch(base, reg, 0.0045), 0.0, REVERS)
    # Poche de poitrine (gauche du personnage = x < 0) avec pochette, poches basses à rabat.
    poche = poly2d([(-0.125, 1.34), (-0.06, 1.345), (-0.06, 1.352), (-0.125, 1.347)])
    J.add(patch(base, lambda P3: np.maximum(poche(P3[:, 0], P3[:, 2]), 0.03 - P3[:, 1]), 0.003), 0, VESTE)
    pochette = poly2d([(-0.118, 1.349), (-0.1, 1.372), (-0.086, 1.356), (-0.074, 1.369), (-0.066, 1.349)])
    J.add(patch(base, lambda P3: np.maximum(pochette(P3[:, 0], P3[:, 2]), 0.03 - P3[:, 1]), 0.004), 0, POCHETTE)
    hips = Sculpt().add(Ellipsoid((0, 0.012, 1.13), (0.149, 0.108, 0.16))).add(Ellipsoid((0, 0.0, 0.982), (0.17, 0.118, 0.13)), 0.07)
    for s in (1, -1):
        rabat = poly2d([(s * 0.06, 1.035), (s * 0.15, 1.03), (s * 0.15, 1.06), (s * 0.06, 1.065)])
        J.add(patch(hips, lambda P3, r=rabat: np.maximum(r(P3[:, 0], P3[:, 2]), 0.02 - P3[:, 1]), 0.0035), 0, VESTE)
    # Boutons (deux, sous le V).
    for z in (1.125, 1.05):
        J.add(Ellipsoid((0.004, 0.124 if z > 1.1 else 0.122, z), (0.0085, 0.004, 0.0085)), 0.002, BOUTON)

    B = Sculpt()
    B.add(J)
    # Pantalon : bassin sous l'ourlet, jambes droites tombantes, pli devant.
    B.add(Ellipsoid((0, -0.004, 0.935), (0.163, 0.112, 0.11)), 0.02, PANTALON)
    for s in (1, -1):
        B.add(Ellipsoid((s * 0.07, -0.055, 0.925), (0.082, 0.062, 0.085)), 0.03, PANTALON)  # fessiers
    for s in (1, -1):
        m = V(s, 1, 1)
        h, g, c = P.hanche * m, P.genou * m, P.cheville * m
        leg = Sculpt()
        leg.add(RoundCone(h + V(0, 0, 0.01), g, 0.092, 0.068), 0, PANTALON)
        leg.add(Ellipsoid(g + V(0, 0.02, 0.0), (0.052, 0.042, 0.052)), 0.03, PANTALON)  # genou
        leg.add(RoundCone(g, c + V(0, 0.004, -0.02), 0.066, 0.059), 0.03, PANTALON)
        leg.inter(HalfSpace((0, 0, 0.052), (0, 0, -1)), 0.003)  # ourlet sur la chaussure
        # Pli du pantalon : arête fine devant chaque jambe.
        ax = norm(c - h)

        def pli(P3, h=h, ax=ax, s=s):
            q = P3 - h
            t = q @ ax
            r = q - np.outer(t, ax)
            return np.maximum(np.abs(r[:, 0]) - 0.0035, 0.02 - r[:, 1])
        leg.add(patch(Sculpt().add(RoundCone(h + V(0, 0, 0.01), g, 0.092, 0.068)).add(RoundCone(g, c + V(0, 0.004, -0.02), 0.066, 0.059), 0.03),
                      pli, 0.0016, 0.003), 0, PANTALON)
        B.add(leg, 0.025)
    # Cou (cœur caché sous le cou de la tête) et col de chemise.
    B.add(RoundCone((0, -0.006, 1.47), (0, 0.004, 1.6), 0.054, 0.05), 0.02, PEAU)
    col = Sculpt().add(RoundCone((0, -0.006, 1.49), (0, 0.004, 1.57), 0.068, 0.064))
    B.add(Sculpt().add(Shell(col, 0.0045)).inter(HalfSpace((0, 0, 1.555), norm((0, -0.25, 1)))).inter(HalfSpace((0, 0, 1.495), (0, 0, -1))), 0.0, CHEMISE)
    # Col de veste derrière le cou.
    B.add(Sculpt().add(Shell(Sculpt().add(RoundCone((0, -0.01, 1.48), (0, -0.002, 1.56), 0.076, 0.072)), 0.005))
          .inter(HalfSpace((0, 0, 1.548), (0, 0, 1))).inter(HalfSpace((0, 0.0, 0), (0, 1, 0))), 0.0, VESTE)
    # Poignets de chemise qui dépassent des manches.
    for s in (1, -1):
        m = V(s, 1, 1)
        a = (P.poignet - P.dir_avbras * 0.016) * m
        b = (P.poignet + P.dir_avbras * 0.004) * m
        B.add(RoundCone(a, b, 0.042, 0.04), 0.0, CHEMISE)
    return B


def noeud_papillon(P: Perso):
    """Nœud papillon en bois (deux ailes veinées) avec son nœud bleu, posé sur le col."""
    c = V(0, 0.07, 1.515)
    S = Sculpt()
    for s in (1, -1):
        S.add(Ellipsoid(c + V(s * 0.029, 0.0, 0.0), (0.028, 0.006, 0.018), rot(0, 0, s * 0.05)), 0.006, BOIS)
        S.add(Ellipsoid(c + V(s * 0.045, 0.0, 0.0), (0.012, 0.0065, 0.022)), 0.012, BOIS)
    S.add(Ellipsoid(c + V(0, 0.004, 0), (0.0085, 0.0075, 0.011)), 0.003, NOEUD)
    return S


def oeil_centre(P: Perso, side):
    """Centre du globe oculaire (le jeu y pose les yeux) et son rayon."""
    if P.nom == 'robin':
        return P.tete_c + V(side * 0.0315, 0.072, -0.006), 0.0121
    return P.tete_c + V(side * 0.0298, 0.0665, -0.006), 0.0117


def paupieres(T: Sculpt, P: Perso, side, haut=0.32, bas=-0.52, k=0.003):
    """Orbite à la taille du globe, paupières en coques autour de lui : ouverture en amande."""
    e, r = oeil_centre(P, side)
    up = norm(V(side * 0.06, 0.12, 1.0))
    T.sub(Sphere(e, r + 0.0011), 0.0035)
    lid = Shell(Sphere(e, r + 0.0022), 0.0011)
    T.add(Sculpt().add(lid).inter(HalfSpace(e + up * (haut * r), -up)).inter(HalfSpace(e + V(0, -0.006, 0), (0, -1, 0))), k, PEAU)
    T.add(Sculpt().add(lid).inter(HalfSpace(e + up * (bas * r), up)).inter(HalfSpace(e + V(0, -0.006, 0), (0, -1, 0))), k, PEAU)


def sourcil(P: Perso, core, side, C, dx, dy, dz, larg, arc, lift=0.0018):
    """Sourcil en léger relief (arc au-dessus de l'œil)."""
    def reg(P3):
        q = P3 - C
        x = side * q[:, 0] - dx
        zc = dz + arc * (1 - (x / larg) ** 2) - 0.004 * np.clip(x / larg, -1, 1)
        w = 0.0042 * (1 - 0.5 * np.clip((x / larg + 1) / 2, 0, 1))
        return np.maximum.reduce([np.abs(x) - larg, np.abs(q[:, 2] - zc) - w, dy - q[:, 1], -side * q[:, 0]])
    return patch(core, reg, lift, 0.0012)


def robin_tete(P: Perso):
    """Tête de Robin : crâne, mâchoire carrée, pommettes, arcades, nez droit, lèvres, oreilles, paupières ; cou ;
    cheveux courts en relief (plus de volume sur le dessus) ; barbe courte fournie, moustache, sourcils."""
    C = P.tete_c
    core = Sculpt()
    core.add(Ellipsoid(C + V(0, -0.012, 0.014), (0.079, 0.098, 0.094)), 0, PEAU)               # crâne
    core.add(Ellipsoid(C + V(0, 0.028, -0.052), (0.066, 0.07, 0.072)), 0.035, PEAU)            # visage, mâchoire
    for s in (1, -1):
        core.add(Ellipsoid(C + V(s * 0.054, 0.0, -0.086), (0.026, 0.036, 0.03)), 0.03, PEAU)    # angles de la mâchoire
        core.add(Ellipsoid(C + V(s * 0.05, 0.054, -0.026), (0.022, 0.02, 0.016)), 0.02, PEAU)   # pommettes
        core.add(Ellipsoid(C + V(s * 0.077, -0.008, -0.018), (0.011, 0.026, 0.033), rot(0, -s * 0.12, 0)), 0.006, PEAU)  # oreilles
        core.sub(Ellipsoid(C + V(s * 0.083, -0.004, -0.016), (0.006, 0.016, 0.022)), 0.004)    # conque
    core.add(Ellipsoid(C + V(0, 0.072, -0.11), (0.028, 0.02, 0.02)), 0.02, PEAU)               # menton
    core.add(RoundCone(C + V(-0.046, 0.079, 0.021), C + V(0.046, 0.079, 0.021), 0.012), 0.02, PEAU)  # arcades
    core.add(Ellipsoid(C + V(0, 0.064, 0.052), (0.056, 0.034, 0.044)), 0.03, PEAU)             # front
    # Nez droit : arête, bout, ailes, narines.
    core.add(RoundCone(C + V(0, 0.084, 0.004), C + V(0, 0.111, -0.041), 0.0062, 0.0094), 0.008, PEAU)
    for s in (1, -1):
        core.add(Sphere(C + V(s * 0.0118, 0.097, -0.047), 0.0082), 0.006, PEAU)
        core.sub(Ellipsoid(C + V(s * 0.0072, 0.102, -0.0525), (0.0034, 0.0042, 0.0026)), 0.002)
    # Bouche fermée : lèvres, pli entre elles.
    core.add(Ellipsoid(C + V(0, 0.091, -0.0722), (0.021, 0.0078, 0.0052)), 0.004, LEVRES)
    core.add(Ellipsoid(C + V(0, 0.089, -0.0812), (0.0185, 0.0084, 0.0062)), 0.004, LEVRES)
    core.sub(Ellipsoid(C + V(0, 0.098, -0.0768), (0.0205, 0.008, 0.0009)), 0.0012)
    # Cou jusque sous le col, pomme d'Adam discrète.
    core.add(RoundCone(V(0, -0.008, P.cou_bas - 0.02), C + V(0, -0.014, -0.08), 0.062, 0.058), 0.03, PEAU)
    T = Sculpt()
    T.add(core)
    for s in (1, -1):
        paupieres(T, P, s, haut=0.4, bas=-0.6)

    # Cheveux : relief sur la tête au-dessus de la ligne d'implantation (plus épais sur le dessus).
    # Ligne selon l'angle autour de la tête (0 = devant, π = derrière) : front, tempes, favoris devant les
    # oreilles, au-dessus des oreilles, nuque.
    th_k = [0.0, 0.5, 0.82, 1.08, 1.3, 1.45, 1.75, 2.1, 2.5, math.pi]
    z_k = [0.066, 0.062, 0.045, 0.018, -0.02, -0.024, 0.016, -0.02, -0.055, -0.07]

    def hair_region(P3):
        q = P3 - C
        th = np.abs(np.arctan2(q[:, 0], q[:, 1]))
        return np.interp(th, th_k, z_k) - q[:, 2]

    def hair_lift(P3):
        q = P3 - C
        top = np.clip((q[:, 2] + 0.0) / 0.09, 0, 1)
        quiff = np.exp(-((q[:, 1] - 0.045) / 0.045) ** 2 - ((q[:, 2] - 0.07) / 0.04) ** 2) * 0.006
        edge = np.clip(-hair_region(P3) / 0.014, 0, 1) ** 0.7  # s'amincit vers le front, les tempes, la nuque
        return (0.0028 + 0.0075 * top + quiff) * (0.25 + 0.75 * edge)
    T.add(patch(core, hair_region, hair_lift, 0.0025), 0.0, CHEVEUX)

    # Barbe courte : relief sur la mâchoire, le bas des joues et le menton ; rejoint les favoris.
    bt_k = [0.0, 0.22, 0.42, 0.75, 1.1, 1.3, 1.46]
    bz_k = [-0.063, -0.062, -0.057, -0.047, -0.036, -0.027, -0.022]

    def beard_region(P3):
        q = P3 - C
        th = np.abs(np.arctan2(q[:, 0], q[:, 1]))
        top = q[:, 2] - np.interp(th, bt_k, bz_k)
        bottom = -(q[:, 2] + 0.136)
        behind = th - 1.46
        lips = 1.0 - np.sqrt((q[:, 0] / 0.0245) ** 2 + ((q[:, 2] + 0.0768) / 0.0115) ** 2)
        throat = np.where(q[:, 1] < 0.03, -(q[:, 2] + 0.112), -1.0)
        return np.maximum.reduce([top, bottom, behind, lips * 0.02, throat])

    def beard_lift(P3):
        q = P3 - C
        chin = np.clip((-q[:, 2] - 0.07) / 0.05, 0, 1)
        edge = np.clip(-beard_region(P3) / 0.01, 0, 1) ** 0.8
        return (0.003 + 0.003 * chin) * (0.2 + 0.8 * edge)
    T.add(patch(core, beard_region, beard_lift, 0.0022), 0.0, BARBE)
    T.beard_region = beard_region  # la peinture adoucit le bord de la barbe
    # Moustache au-dessus de la lèvre.
    T.add(Ellipsoid(C + V(0, 0.096, -0.065), (0.025, 0.0075, 0.0048), rot(0.3, 0, 0)), 0.004, BARBE)
    for s in (1, -1):
        T.add(sourcil(P, core, s, C, 0.032, 0.07, 0.021, 0.02, 0.004), 0, SOURCIL)
    return T


def main(P: Perso, side=1, femme=False):
    """Main droite (side=1) ou gauche (-1), détendue, doigts légèrement fléchis, dans l'axe de l'avant-bras."""
    k = 0.88 if femme else 1.0
    # Repère local : origine au poignet, -Z le long de la main, +Y = dos de la main (vers l'extérieur du corps),
    # +X = côté du pouce (vers l'avant). Puis tourné dans l'axe de l'avant-bras.
    M = Sculpt()
    M.add(RoundBox((0, 0, -0.05 * k), (0.012 * k, 0.04 * k, 0.05 * k), 0.011 * k), 0, PEAU)  # paume
    M.add(Ellipsoid((0, 0, -0.012 * k), (0.022 * k, 0.03 * k, 0.02 * k)), 0.015, PEAU)          # poignet
    fingers = [(-0.028, 0.044, 0.026, 0.022), (-0.009, 0.05, 0.03, 0.024), (0.01, 0.047, 0.029, 0.023), (0.027, 0.038, 0.024, 0.02)]
    for i, (y0, l1, l2, l3) in enumerate(fingers):
        r = (0.0088 - 0.0007 * abs(i - 1.2)) * k
        a = np.array([0.0, y0 * k, -0.098 * k])
        d1 = norm((0.0, 0.0, -1.0))
        b = a + d1 * l1 * k
        c = b + norm((0.35, 0.0, -1.0)) * l2 * k
        e = c + norm((0.8, 0.0, -1.0)) * l3 * k
        M.add(RoundCone(a + V(0, 0, 0.02), b, r * 1.02, r * 0.94), 0.006, PEAU)
        M.add(RoundCone(b, c, r * 0.94, r * 0.86), 0.004, PEAU)
        M.add(RoundCone(c, e, r * 0.86, r * 0.76), 0.003, PEAU)
    # Pouce : vers l'avant et l'intérieur.
    t0 = np.array([0.012 * k, -0.026 * k, -0.03 * k])
    t1 = t0 + norm((0.55, -0.35, -0.75)) * 0.04 * k
    t2 = t1 + norm((0.75, -0.1, -0.65)) * 0.032 * k
    M.add(RoundCone(t0, t1, 0.0125 * k, 0.0098 * k), 0.01, PEAU)
    M.add(RoundCone(t1, t2, 0.0098 * k, 0.0085 * k), 0.004, PEAU)
    return M


def chaussure(P: Perso, femme=False):
    """Chaussure droite (x > 0), centrée sur la cheville."""
    c = P.cheville
    S = Sculpt()
    L = P.pied_len
    heel_y = c[1] - 0.075 * L / 0.275
    toe_y = heel_y + L + 0.012
    if not femme:
        # Basket en cuir marron, semelle blanche épaisse, bout arrondi.
        S.add(RoundBox((c[0], (heel_y + toe_y) / 2, 0.013), (0.045, (toe_y - heel_y) / 2, 0.013), 0.011), 0, SEMELLE)
        up = Sculpt()
        up.add(Ellipsoid((c[0], heel_y + 0.05, 0.06), (0.044, 0.062, 0.05)), 0, CHAUSSURE)       # talon, cheville
        up.add(Ellipsoid((c[0] + 0.004, heel_y + 0.15, 0.05), (0.046, 0.085, 0.034)), 0.04, CHAUSSURE)  # cou-de-pied
        up.add(Ellipsoid((c[0] + 0.006, toe_y - 0.052, 0.042), (0.043, 0.052, 0.03)), 0.03, CHAUSSURE)  # bout
        up.inter(HalfSpace((0, 0, 0.026), (0, 0, -1)), 0.004)
        S.add(up, 0.006)
        # Lacets : petites barrettes sur le cou-de-pied.
        for i in range(4):
            y = heel_y + 0.115 + i * 0.022
            S.add(RoundBox((c[0] + 0.003, y, 0.084 - i * 0.008), (0.016, 0.0025, 0.002), 0.0015, rot(-0.35, 0, 0)), 0.001, LACET)
        S.sub(Ellipsoid((c[0], heel_y + 0.065, 0.11), (0.035, 0.045, 0.03)), 0.01, CHAUSSURE)  # ouverture
    else:
        # Escarpin noir à petit talon carré, bride à la cheville.
        S.add(RoundBox((c[0], heel_y + 0.018, 0.022), (0.02, 0.018, 0.022), 0.004), 0, TALON)
        sole = Sculpt()
        sole.add(RoundBox((c[0], (heel_y + toe_y) / 2 + 0.01, 0.012), (0.04, (toe_y - heel_y) / 2 - 0.005, 0.009), 0.007), 0, SEMELLE)
        S.add(sole, 0.002)
        up = Sculpt()
        up.add(Ellipsoid((c[0], heel_y + 0.04, 0.06), (0.036, 0.05, 0.04)), 0, CHAUSSURE)
        up.add(Ellipsoid((c[0] + 0.003, toe_y - 0.06, 0.03), (0.038, 0.07, 0.02)), 0.04, CHAUSSURE)
        S.add(up, 0.006)
        S.sub(Ellipsoid((c[0], heel_y + 0.085, 0.075), (0.032, 0.075, 0.038)), 0.008, CHAUSSURE)  # décolleté
        S.add(Torus((c[0], c[1] - 0.004, 0.083), 0.036, 0.0035), 0.002, BRIDE)
    return S


# =============================================================================================
# Justine
# =============================================================================================

def justine_corps(P: Perso):
    """Gilet blanc matelassé ouvert sur un corsage de dentelle rose ; jambes nues (la jupe est à part)."""
    torse = Sculpt()
    torse.add(Ellipsoid((0, 0.0, 1.2), (0.138, 0.1, 0.13)), 0, GILET)                  # cage
    for s in (1, -1):
        torse.add(Ellipsoid((s * 0.05, 0.058, 1.2), (0.06, 0.052, 0.055)), 0.035, GILET)  # poitrine
    torse.add(RoundCone((-0.142, -0.012, 1.322), (0.142, -0.012, 1.322), 0.05), 0.045, GILET)
    for s in (1, -1):
        torse.add(Ellipsoid((s * 0.152, -0.012, 1.313), (0.056, 0.058, 0.05)), 0.03, GILET)
        torse.add(Ellipsoid((s * 0.07, -0.078, 1.23), (0.058, 0.03, 0.075)), 0.03, GILET)
    torse.add(Ellipsoid((0, -0.014, 1.352), (0.078, 0.062, 0.04)), 0.035, GILET)
    torse.add(Ellipsoid((0, 0.008, 1.02), (0.116, 0.087, 0.12)), 0.08, GILET)          # taille fine
    torse.inter(HalfSpace((0, 0, 0.94), (0, 0, -1)), 0.004)                            # le gilet s'arrête à la taille
    # Ouverture du gilet devant : corsage de dentelle (creusé de 3 mm), en U ; bords du gilet relevés.
    u_pts = [(-0.05, 0.9), (0.05, 0.9), (0.068, 1.12), (0.078, 1.24), (0.07, 1.33), (0.04, 1.37), (-0.04, 1.37), (-0.07, 1.33), (-0.078, 1.24), (-0.068, 1.12)]
    u = poly2d(u_pts)
    base = Sculpt().add(Ellipsoid((0, 0.0, 1.2), (0.138, 0.1, 0.13)))
    for s in (1, -1):
        base.add(Ellipsoid((s * 0.05, 0.058, 1.2), (0.06, 0.052, 0.055)), 0.035)
    base.add(Ellipsoid((0, 0.008, 1.02), (0.116, 0.087, 0.12)), 0.08)
    torse.sub(recess(base, lambda P3: np.maximum(u(P3[:, 0], P3[:, 2]), 0.02 - P3[:, 1]), 0.0035), 0.0012, DENTELLE)
    for s in (1, -1):
        band = poly2d([(s * x, z) for x, z in [(0.05, 0.94), (0.068, 1.12), (0.078, 1.24), (0.07, 1.33), (0.04, 1.37), (0.052, 1.372), (0.084, 1.33), (0.092, 1.24), (0.082, 1.12), (0.064, 0.94)]])
        torse.add(patch(base, lambda P3, b=band: np.maximum(b(P3[:, 0], P3[:, 2]), 0.02 - P3[:, 1]), 0.0035), 0, GILET)
    G = Sculpt()
    G.add(torse)
    for s in (1, -1):
        m = V(s, 1, 1)
        G.add(RoundCone(P.epaule * m + V(0, 0, -0.004), P.coude * m, 0.05, 0.04), 0.035, GILET)
        G.add(RoundCone(P.coude * m, (P.poignet - P.dir_avbras * 0.006) * m, 0.04, 0.034), 0.02, GILET)
        G.add(RoundCone((P.poignet - P.dir_avbras * 0.03) * m, (P.poignet - P.dir_avbras * 0.004) * m, 0.037, 0.036), 0.004, GILET)  # poignet côtelé
    B = Sculpt()
    B.add(G)
    # Haut de la jupe (sous le gilet) : taille de la robe.
    B.add(Ellipsoid((0, -0.004, 0.95), (0.122, 0.094, 0.06)), 0.02, ROBE)
    # Jambes nues sous la jupe, genoux, mollets fins.
    for s in (1, -1):
        m = V(s, 1, 1)
        h, g, c = P.hanche * m, P.genou * m, P.cheville * m
        leg = Sculpt()
        leg.add(RoundCone(h + V(0, 0, 0.0), g, 0.07, 0.047), 0, PEAU)
        leg.add(Ellipsoid(g + V(0, 0.012, 0.0), (0.04, 0.036, 0.045)), 0.025, PEAU)
        leg.add(Ellipsoid(g + V(0, -0.024, -0.1), (0.04, 0.04, 0.085)), 0.04, PEAU)  # mollet
        leg.add(RoundCone(g, c + V(0, 0.0, 0.0), 0.045, 0.03), 0.03, PEAU)
        leg.add(Ellipsoid(c + V(0, 0.004, -0.004), (0.028, 0.034, 0.026)), 0.02, PEAU)  # cheville (dans l'escarpin)
        B.add(leg, 0.03)
    B.add(Ellipsoid((0, -0.01, 0.84), (0.12, 0.085, 0.08)), 0.04, PEAU)  # bassin (sous la jupe)
    B.add(RoundCone((0, -0.006, 1.33), (0, 0.004, 1.44), 0.042, 0.04), 0.02, PEAU)
    # Col montant de dentelle.
    col = Sculpt().add(RoundCone((0, -0.004, 1.34), (0, 0.004, 1.41), 0.048, 0.044))
    B.add(Sculpt().add(Shell(col, 0.0035)).inter(HalfSpace((0, 0, 1.402), (0, 0, 1))).inter(HalfSpace((0, 0, 1.345), (0, 0, -1))), 0.0, DENTELLE)
    return B


def justine_tete(P: Perso):
    """Tête de Justine : visage plus fin, menton doux, nez fin, lèvres pleines, paupières ; perles aux oreilles."""
    C = P.tete_c
    core = Sculpt()
    core.add(Ellipsoid(C + V(0, -0.011, 0.012), (0.072, 0.09, 0.086)), 0, PEAU)
    core.add(Ellipsoid(C + V(0, 0.026, -0.048), (0.057, 0.061, 0.062)), 0.035, PEAU)
    for s in (1, -1):
        core.add(Ellipsoid(C + V(s * 0.044, 0.002, -0.075), (0.02, 0.032, 0.025)), 0.03, PEAU)
        core.add(Ellipsoid(C + V(s * 0.044, 0.05, -0.024), (0.02, 0.018, 0.014)), 0.02, PEAU)
        core.add(Ellipsoid(C + V(s * 0.069, -0.006, -0.018), (0.0095, 0.022, 0.028), rot(0, -s * 0.12, 0)), 0.006, PEAU)
        core.sub(Ellipsoid(C + V(s * 0.0745, -0.003, -0.016), (0.005, 0.013, 0.018)), 0.004)
    core.add(Ellipsoid(C + V(0, 0.062, -0.097), (0.021, 0.017, 0.017)), 0.02, PEAU)
    core.add(RoundCone(C + V(-0.041, 0.073, 0.019), C + V(0.041, 0.073, 0.019), 0.0085), 0.022, PEAU)
    core.add(Ellipsoid(C + V(0, 0.058, 0.048), (0.05, 0.03, 0.04)), 0.03, PEAU)
    core.add(RoundCone(C + V(0, 0.078, 0.002), C + V(0, 0.098, -0.037), 0.0052, 0.0074), 0.008, PEAU)
    for s in (1, -1):
        core.add(Sphere(C + V(s * 0.0096, 0.087, -0.042), 0.0068), 0.006, PEAU)
        core.sub(Ellipsoid(C + V(s * 0.006, 0.0915, -0.046), (0.0028, 0.0035, 0.0022)), 0.002)
    core.add(Ellipsoid(C + V(0, 0.0835, -0.0638), (0.0172, 0.0072, 0.0046)), 0.004, LEVRES)
    core.add(Ellipsoid(C + V(0, 0.0815, -0.0722), (0.0152, 0.0078, 0.0058)), 0.004, LEVRES)
    core.sub(Ellipsoid(C + V(0, 0.0895, -0.0682), (0.0168, 0.0075, 0.0008)), 0.0012)
    core.add(RoundCone(V(0, -0.008, P.cou_bas - 0.02), C + V(0, -0.012, -0.078), 0.051, 0.048), 0.03, PEAU)
    T = Sculpt()
    T.add(core)
    for s in (1, -1):
        paupieres(T, P, s, haut=0.46, bas=-0.6)
        T.add(sourcil(P, core, s, C, 0.03, 0.064, 0.019, 0.019, 0.005, lift=0.0014), 0, SOURCIL)
        T.add(Sphere(C + V(s * 0.0715, 0.0, -0.046), 0.0052), 0.001, PERLE)  # perle à l'oreille
    return T


def justine_cheveux(P: Perso):
    """Cheveux longs et raides, raie au milieu, jusque sous les omoplates ; mèches devant les épaules."""
    C = P.tete_c
    core = Sculpt().add(Ellipsoid(C + V(0, -0.011, 0.012), (0.072, 0.09, 0.086)))
    core.add(Ellipsoid(C + V(0, 0.058, 0.048), (0.05, 0.03, 0.04)), 0.03)
    th_k = [0.0, 0.45, 0.8, 1.1, 1.4, 1.75, 2.2, math.pi]
    z_k = [0.058, 0.055, 0.04, 0.012, -0.01, -0.03, -0.06, -0.075]

    def scalp(P3):
        q = P3 - C
        th = np.abs(np.arctan2(q[:, 0], q[:, 1]))
        return np.interp(th, th_k, z_k) - q[:, 2]

    H = Sculpt()

    def scalp_lift(P3):
        edge = np.clip(-scalp(P3) / 0.016, 0, 1) ** 0.7
        return (0.007 + 0.006 * np.clip((P3[:, 2] - C[2]) / 0.08, 0, 1)) * (0.3 + 0.7 * edge)
    H.add(patch(core, scalp, scalp_lift, 0.003), 0, CHEVEUX)
    # Mèches tombantes : faisceaux du crâne jusqu'au dos (derrière) et devant les épaules (côtés).
    for a in np.linspace(-1, 1, 9):
        ang = math.pi + a * 1.35  # autour de l'arrière de la tête
        root = C + V(0.07 * math.sin(ang), -0.012 + 0.085 * math.cos(ang), 0.02 - 0.03 * abs(a))
        end = V(0.085 * math.sin(ang) * 1.05, -0.112 + 0.04 * (1 - math.cos(a * 1.35)) * 0.4, 1.17 + 0.07 * abs(a))
        mid = root * 0.45 + end * 0.55 + V(0, -0.02, 0)
        H.add(RoundCone(root, mid, 0.024, 0.02), 0.02, CHEVEUX)
        H.add(RoundCone(mid, end, 0.02, 0.011 + 0.003 * (1 - abs(a))), 0.02, CHEVEUX)
    for s in (1, -1):
        # Mèche plate (ruban) : de la tempe, le long de la joue, puis devant l'épaule jusqu'à la poitrine.
        path = [C + V(s * 0.068, 0.025, 0.03), C + V(s * 0.074, 0.03, -0.03), C + V(s * 0.078, 0.028, -0.09),
                V(s * 0.082, 0.035, 1.34), V(s * 0.09, 0.05, 1.29), V(s * 0.098, 0.066, 1.24)]
        for i in range(len(path) - 1):
            a, b = path[i], path[i + 1]
            for u in np.linspace(0, 1, 4, endpoint=False):
                c = a + (b - a) * u
                w = 0.018 - 0.0022 * (i + u)
                H.add(Ellipsoid(c, (0.0085, w, 0.02), rot(0, 0, 0)), 0.012, CHEVEUX)
    # Raie au milieu ; le visage reste dégagé.
    H.sub(RoundCone(C + V(0, 0.07, 0.072), C + V(0, -0.03, 0.1), 0.003), 0.003)
    H.sub(Ellipsoid(C + V(0, 0.072, -0.03), (0.062, 0.05, 0.085)), 0.008)
    H.sub(Sculpt().add(core).inter(HalfSpace(C + V(0, 0, 0.0), (0, 0, 1))), 0.0)
    return H


def jupe_profil(P: Perso):
    """Jupe évasée à plis (surface ouverte, maillée à part) : (z, rayon x, rayon y) de la taille à l'ourlet."""
    return [(0.955, 0.122, 0.092), (0.9, 0.15, 0.115), (0.8, 0.192, 0.152), (0.68, 0.225, 0.185), (0.55, 0.252, 0.21), (0.44, 0.27, 0.228)]
