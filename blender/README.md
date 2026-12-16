# Oiseaux 3D détaillés (Blender)

Modèles d'oiseaux construits dans Blender par script Python (`bpy`) : corps sculpté par loft, plumes
individuelles en géométrie 3D, ailes articulées sur squelette, plumage par couches.

## Mésange bleue (modèle de référence)

- `build_mesange.py` : construit le modèle → `sortie/mesange_pc.blend` ou `sortie/mesange_mobile.blend`
- `render.py` : rendus de présentation (Cycles) → `python render.py sortie/mesange.blend sortie/rendus [vues]`
  (vues : face34, profil, dessus, face, dessous, tete, pose34, poseprofil, posedos)
- `export.py` : export glTF pour le jeu → `python export.py sortie/mesange.blend sortie/mesange.glb`
- `builder.py` : outils génériques (plume 3D, loft du corps, échantillonnage du plumage, squelette, matériaux)
- `textures.py` : textures de plumes procédurales (rachis, barbes, fentes, duvet, normales, rugosité)
- `mesange.py` : tout ce qui est propre à l'espèce (couleurs, styles de plumes, silhouette, motifs de la tête)

## Colibri à gorge rubis (mâle)

- `colibri.py` : couleurs (vert émeraude, gorgerin rubis, menton noir, collier blanc), silhouette, motifs
- `build_colibri.py` : même méthode, anatomie du colibri — bras court et main très longue (10 primaires étroites,
  la plus externe la plus longue), 6 secondaires courtes, alule minuscule, long bec droit, grands yeux, pattes
  minuscules, queue fourchue de 10 rectrices pointues ; plumes du gorgerin en « écailles » ; plumes à couleur
  structurelle dans un matériau à part « Plumes irisées » (film mince dans Cycles, iridescence dans le jeu)

    LOD=pc python build_colibri.py        # → out/colibri_pc.blend      (~64 000 triangles, ~2 700 plumes de contour)
    LOD=mobile python build_colibri.py    # → out/colibri_mobile.blend  (~16 000 triangles)
    SCALE=0.56 python render.py out/colibri_pc.blend out/rendus_colibri   # caméra rapprochée (oiseau plus petit)

## Gypaète barbu (adulte)

- `gypaete.py` : couleurs (tête crème, bandeau et barbe noirs, cou et dessous roux, dessus ardoise strié de blanc),
  silhouette, types de plumes (dos strié, cou en plumes lancéolées, primaires échancrées) ; unités : décimètres
- `build_gypaete.py` : ailes longues et étroites (10 primaires dont 5 « doigts », 16 secondaires, 3 tertiaires,
  couvertures striées), queue cunéiforme de 12 rectrices, bec crochu, barbe de soies, œil jaune à anneau rouge,
  « culottes » rousses emplumées, doigts gris et serres

    LOD=pc python build_gypaete.py      # ~66 000 triangles
    LOD=mobile python build_gypaete.py  # ~16 000 triangles
    SCALE=1.3 python render.py out/gypaete_pc.blend out/rendus_gypaete

## Chouette hulotte (forme brune)

- `hulotte.py` : couleurs (dessus brun roux marbré, dessous chamois strié, disque facial gris-roux à liseré sombre,
  « sourcils » clairs en X), silhouette (corps trapu, très grosse tête ronde sans aigrettes, face aplatie), styles de
  plumes (marbrées, striées, rémiges et rectrices barrées, scapulaires à tache blanche) ; même échelle que le gypaète
- `build_hulotte.py` : ailes larges et arrondies (10 primaires, P7-P8 les plus longues ; 14 secondaires larges),
  queue courte arrondie de 12 rectrices, disque facial dont les plumes rayonnent autour de chaque œil, grands yeux
  noirs tournés vers l'avant, petit bec crochu jaune corne entouré de soies claires, pattes et doigts emplumés

Avec Blender installé (sans le module `bpy` de pip) : `blender -b --python-use-system-env --python build_hulotte.py`,
Pillow étant installé dans un dossier ajouté à `PYTHONPATH`.

    LOD=pc python build_hulotte.py      # ~76 000 triangles, ~1 700 plumes de contour
    LOD=mobile python build_hulotte.py  # ~18 000 triangles
    SCALE=1.2 python render.py out/hulotte_pc.blend out/rendus_hulotte

## Chat tigré gris

- `build_chat.py` : tronc, queue et cou en une peau continue (modificateur Skin + subdivision), une peau par
  patte partant de l'intérieur du corps, tête sculptée (museau, coussinets, joues, menton), oreilles en cornet,
  yeux à pupille fendue, truffe, moustaches ; pelage tigré (rayures maquereau, « M » sur le front, anneaux de
  queue, bracelets) dans les couleurs de sommets, alpha = longueur du poil ; 26 os, poids automatiques
- `render_chat.py` : rendus de vérification (sans fourrure, elle est ajoutée par le jeu)

    LOD=pc python build_chat.py && python export.py out/chat_pc.blend out/chat_pc.glb
    LOD=mobile python build_chat.py && python export.py out/chat_mobile.blend out/chat_mobile.glb

Pour une nouvelle espèce : copier `mesange.py` (couleurs, motifs, silhouette, longueurs de plumes) et adapter
`build_mesange.py` (nombre et longueur des rémiges, forme de queue, bec, pattes).

### Installation (Python 3.13)

    pip install bpy==5.3.0 numpy pillow

### Deux niveaux de détail

    LOD=pc python build_mesange.py       # → sortie/mesange_pc.blend      (~57 000 triangles)
    LOD=mobile python build_mesange.py   # → sortie/mesange_mobile.blend  (~17 000 triangles, textures 2× plus petites)
    python export.py sortie/mesange_pc.blend sortie/mesange_pc.glb
    npx @gltf-transform/cli optimize sortie/mesange_pc.glb ../public/oiseaux/mesange-pc.glb \
        --compress meshopt --texture-compress webp --simplify false --join false --instance false --palette false

(idem pour `mobile` → `../public/oiseaux/mesange-mobile.glb`). Sous Windows (PowerShell) : `$env:LOD="mobile"`.

Le PC allège le sous-plumage (caché sous les plumes) et garde les rachis 3D ; la version mobile a des plumes de
contour plus grandes et moins nombreuses (~520 au lieu de ~1 800), sans rachis 3D, avec des textures 1024 px.

Ou ouvrir `sortie/mesange.blend` directement dans Blender 5.x.

### Organisation du modèle (collections dans Blender)

- Corps (sous-plumage sculpté, couleurs par zone)
- Plumage : ~1 800 plumes de contour, orientées selon le sens du plumage, tailles par zone
- Ailes : par aile 10 primaires, 6 secondaires, 3 tertiaires, grandes couvertures (barre alaire blanche),
  couvertures primaires, moyennes et petites couvertures, alule, sous-alaires, scapulaires, membrane alaire
- Queue : 12 rectrices (bord externe blanc), sus-caudales, sous-caudales
- Tête : bec en deux mandibules, narines, yeux (iris, pupille, cornée), paupières
- Pattes : tarse écailleux, 4 doigts articulés, griffes
- Squelette : 18 os (corps, tête, queue ; humérus, avant-bras, main, doigt ; cuisse, tarse, pied)
- Clé de forme « aile_repliee » : position aile pliée (les plumes pivotent à leur base comme chez l'oiseau)
