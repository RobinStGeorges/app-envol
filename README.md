# Envol 🕊️ — mini-app du Petit Perchoir

Incarne un oiseau et vole librement dans plusieurs décors. Jouable sur PC (manette Xbox ou clavier) et sur téléphone (joystick tactile ou inclinaison).

- URL : `https://lepetitperchoir.fr/envol/` (Worker Cloudflare **`famille-envol`**)
- Port de dev : **5183**
- Données : **aucune en ligne** (vol libre). L'oiseau, le décor et les réglages restent sur l'appareil (`localStorage`, clé `envol:settings`).

## Démarrer

```bash
npm install
npm run dev
```

- `http://localhost:5183/envol/` : l'app complète (connexion de dev, comme les autres apps)
- `http://localhost:5183/envol/sandbox.html` : **bac à sable**, le jeu sans connexion ni Firebase, pour itérer vite sur le vol et les décors (pas inclus dans le build)

- `http://localhost:5183/envol/oiseaux.html` : **vitrine des oiseaux**, tous côte à côte à la même taille (boutons Vol / Plané / Posé / Sur place / Atterrissage ; `?vue=dessus` ou `?vue=face`, `&tourne` pour les faire pivoter), pratique pour régler un plumage (pas inclus dans le build)

Pour tester sur ton téléphone en Wi-Fi : `npm run dev -- --host`, puis ouvre l'adresse affichée (`http://192.168.x.x:5183/envol/sandbox.html`).
L'inclinaison du téléphone exige du HTTPS : en local, elle ne marchera qu'une fois déployée (ou via un tunnel HTTPS).

## Oiseaux, échelle et cartes

Tout est à l'échelle réelle, en mètres. **Colibri** (11 cm, battements très rapides) : il fait du **sur place** tant que Maj est maintenue — il s'arrête net, se redresse, pivote sur lui-même (gauche/droite) et monte ou descend à la verticale (haut/bas).

**Freiner** (Maj, oiseaux sans sur place) : l'oiseau ralentit fortement en battant des ailes. Plus il est lent, plus il vire serré (jusqu'à 2,6 fois plus) : c'est ce qui permet de passer d'un couloir à une chambre dans la maison.

**Looping** (tous les oiseaux en vol) : garder **monter** enfoncé fait passer le nez au-delà de la verticale, l'oiseau passe sur le dos et boucle ; tant qu'on garde la touche, il enchaîne les loopings. Lâché après la verticale, il termine le tour et revient à plat (jamais coincé à l'envers) ; lâché avant, il revient doucement à l'horizontale.

**Airmode** (Pause → Paramètres → Vitesse et pilotage, case à cocher) : plus de looping automatique ni de remise à plat. Tant que « monter » ou « descendre » est appuyé, le nez de l'oiseau tourne (vitesse proportionnelle à l'appui, jusqu'au tour complet dans les deux sens) ; lâché, il garde son assiette — y compris sur le dos ou en piqué vertical. Sur le dos, gauche et droite restent ceux de l'écran.

**Se poser** (Ctrl, tous les oiseaux) : l'oiseau freine et descend jusqu'à la surface en dessous (sol, table, toit, rebord…), sort les pattes et replie les ailes. Posé, il **avance en sautillant** (haut), recule (bas), tourne sur place (gauche/droite) ; il repart en battant des ailes ou avec Ctrl. S'il saute du bord d'une table, il tombe puis rouvre les ailes. La taille des sauts dépend de l'oiseau.

Chaque oiseau a son **envergure réelle** (`wingspan` dans `catalog.ts`) : colibri 11 cm, mésange 19 cm, rouge-gorge 21 cm, hirondelle 30 cm, pie 55 cm, hulotte 95 cm, buse 1,20 m, **gypaète barbu 2,70 m**. L'envergure fixe la taille du modèle, la distance de la caméra, le champ de vision (80° pour une mésange, 58° pour un gypaète), la vitesse, le rayon de collision et l'altitude de départ (`cameraFor` dans `engine.ts`). Avec une mésange, on passe par une porte ; pas avec un gypaète.

**Mises à jour des cartes et modèles** : les fichiers de `public/cartes`, `public/oiseaux` et `public/apercus` sont appelés avec leur empreinte (`?v=…`, calculée au build dans `vite.config.ts`, voir `src/lib/assets.ts`). Un fichier modifié a donc une nouvelle adresse et le téléphone le télécharge aussitôt, au lieu de resservir une fois l'ancienne version depuis son cache.

**Vitesses et tailles** : Pause → Paramètres → Vitesse règle la vitesse de croisière (×0,3 à ×1,5 de la vitesse naturelle de l'oiseau) et la vitesse maximale en piqué ou en battant des ailes (×1,1 à ×3 de la croisière, 2,2 par défaut) ; pour le chat, la marche et la course. Tailles réelles : envergure (`wingspan`) et longueur bec-queue (`length`) dans `catalog.ts` ; les oiseaux dessinés sans modèle Blender ont le corps mis à l'échelle à part pour respecter les deux.

**Ambiance sonore** (`src/game/ambiance.ts`) : entièrement synthétisée avec la Web Audio API, aucun fichier son. Pour chaque carte, des sons de nature (`recipeFor`) — montagne : vent en rafales, cris de buse, sonnailles lointaines ; mer : vagues, mouettes, brise ; maison : chants d'oiseaux (mésange, rouge-gorge, pinson, merle), voiture qui passe au loin, coucou ; parc (oiseaux, ville au loin, chiens qui aboient), forêt (feuillage, pic), nuit (grillons, hulotte) — et une musique douce (nappe d'accords lents + notes de carillon, gamme pentatonique propre à chaque carte). Les événements arrivent au hasard. **Bruitages de l'animal joué** (`src/game/bruitages.ts`, sons dans `ambiance.ts` → `sfx`, `setHum`) : un battement d'ailes (souffle qui glisse vers le grave, plus grave et plus ample pour les grands oiseaux, avec un coup sourd au-delà de 60 cm d'envergure) à chaque abaissée quand l'oiseau bat des ailes — accélérer, freiner, décoller, se poser — et rien en plané ; le colibri bourdonne en continu ; le chat fait un petit bruit de coussinet à chaque appui (froissement sur l'herbe, « toc » sur parquet, table ou carrelage), plus fort au galop, et un bruit de réception après un saut. Volumes réglables dans Pause → Paramètres → Son (musique / nature / battements d'ailes ou bruits de pas) ; le son baisse pendant la pause et se coupe quand l'onglet est caché.

**Carte montagne** (`src/game/terrain.ts` → `montagneHeight`, `src/game/montagne.ts`, `src/game/bouquetins.ts`) : vallée en prairie au départ, couronne de crêtes (bruit « en arêtes ») jusqu'à ~125 m, sous le plafond de vol. En style standard (téléphone) : relief coloré par facette selon l'altitude et la pente (prairie, alpage, éboulis, roche, neige au-dessus de 70 m), ~900 épicéas, mélèzes et pins rabougris jusqu'à la limite des arbres + rochers (instances : quelques appels de dessin), ciel en dégradé, deux couronnes de crêtes lointaines, nuages qui dérivent. Détail de surface (`src/game/detail.ts`, toutes les cartes en style standard) : petite texture de bruit générée (256 px) projetée en coordonnées monde — grain d'herbe et nuances par taches sur le sol, strates et fissures sur les pentes raides et les rochers, grain sur les arbres et le pelage des bouquetins ; estompé au loin. Dans les deux modes : 3 hardes de bouquetins (4 sur téléphone, 5 sur PC, mâles à grandes cornes, femelles, éterlou) qui marchent, s'arrêtent pour brouter ou regarder autour, puis repartent dans leur territoire (`stepIbex`, testé dans `montagne.test.ts`).

**Chat tigré** (`walker: true` dans `catalog.ts`) : animal terrestre jouable parmi les oiseaux. Il marche (haut), court (Maj / LB ; sur téléphone le bouton 🏃 bascule marche / course), recule (bas), saute ~1 m (Espace / A / bouton 🐾, depuis le sol, y compris au galop et en descente), monte seul les marches de moins de 22 cm et s'arrête au bord de l'eau ; pour une table, il faut sauter (`stepWalk` et `WALK` dans `flight.ts`, testés dans `modes.test.ts`). Modèle : `blender/build_chat.py` (peau continue par modificateur Skin, tête sculptée, oreilles, yeux à pupille fendue, moustaches, pelage tigré peint dans les couleurs de sommets, 26 os), `public/oiseaux/chat-pc.glb` (34 000 triangles, 225 Ko) et `chat-mobile.glb` (10 000 triangles, 95 Ko). Dans le jeu (`src/game/gltfChat.ts`) : fourrure en coques (16 couches sur PC, 7 sur téléphone ; l'alpha des couleurs de sommets donne la longueur du poil) et animation procédurale (pas en allure latérale, galop, saut, queue et tête vivantes à l'arrêt).

**Vision nocturne de la chouette** (`nightVision: true` sur la hulotte, `src/game/visionNocturne.ts`) : la nuit (carte de nuit, ou nuit du cycle jour/nuit), elle voit devant elle comme avec une lampe torche. Trois cercles centrés sur le regard : au cœur on voit comme de jour (couleurs neutres), dans l'anneau du milieu un peu moins bien, au bord seulement les formes ; au-delà, la nuit, légèrement assombrie. Deux effets combinés : trois projecteurs partent de la caméra dans l'axe du regard (vraies couleurs des surfaces), et une passe d'image relève les zones sombres sans faire exploser le ciel (`visionMask`, `visionLift`, testées). S'allume progressivement au crépuscule (`nightVisionLevel`). En style standard, la chaîne d'image n'est utilisée que la nuit.

**Robin et Justine** (`human` + `height` dans `catalog.ts`, `src/game/humain.ts`) : deux personnages humains jouables, d'après une photo (Robin 1,85 m en costume bleu marine, chemise bleu clair, nœud papillon en bois, baskets marron, barbe ; Justine 1,65 m en robe rose à corsage de dentelle, gilet blanc, escarpins noirs, longs cheveux châtains). Modèles construits en code avec des lofts lisses peints en couleurs de sommets (`formes.ts`) : veste à revers et chemise dans le V, boutons, pochette, pli du pantalon, baskets à semelle blanche et lacets ; corsage en dentelle dans l'ouverture du gilet matelassé, jupe évasée à plis, escarpins à bride et talon ; visage avec yeux (blanc, iris, pupille, reflet), sourcils, oreilles, nez, bouche, joues rosées, barbe et moustache de Robin peintes sur la peau plus une coque de barbe, cheveux longs à raie au milieu de Justine avec mèches devant, mains avec pouce ; pièces fixes fusionnées par articulation (~20 dessins chacun), squelette en groupes (bassin, colonne, cou, tête, cuisses / genoux / chevilles, épaules / coudes / poignets, jupe) animé selon la marche : pas avec bras opposés, course (buste penché, coudes pliés), saut, attente (respiration, regard qui se promène). Mêmes commandes que le chat (marcher, Maj / 🏃 courir, Espace / ⤴️ sauter) avec une allure humaine (`walkTune` dans `FlightParams` : marche 1,4 m/s, course ×3,2 ≈ 4,5 m/s, saut 45 cm, 55 cm en courant, marches de 24 cm, foulée qui s'allonge avec la vitesse, deux bruits de pas par cycle). Collisions : sphère des pieds (rayon 15 % de la taille) + deux sphères le long du tronc qui ne repoussent que sur les côtés ou vers le bas (on ne traverse plus une table, la tête bute contre un plafond bas) — `humanCollide` dans `engine.ts`. Caméra derrière l'épaule, visée à hauteur de poitrine (`pivot`). Jouables dès le départ ; missions « tous les animaux » seulement. Testés dans `humain.test.ts`.

**Progression** (`src/lib/missionList.ts`) : on commence avec la **mésange**, le **chat**, **Robin** et **Justine** ; chaque autre animal se débloque en réussissant une mission (`unlocks`) — chat du jardin au grenier → araignée, 5 nids → rouge-gorge, tour du lac → hirondelle, cerf caché → pie, pic → chouette, slalom → colibri, sommet sans battement → buse, 3 hardes → gypaète, pêche → cincle, perles des crabes (cincle) → poisson rouge. Les animaux verrouillés sont grisés avec un 🔒 et le nom de la mission ; la carte « Mission réussie ! » annonce l'animal débloqué. Débloqués = ceux de départ + ceux des missions réussies (`unlockedBirds`, rien d'autre à stocker). Le bac à sable de dev débloque tout (ajouter `?progression` à l'adresse pour jouer avec les déblocages). Tous les animaux sont atteignables (testé dans `progression.test.ts`).

**Indice** : dans les missions où il faut trouver quelque chose (nids, cerf, sangliers, lézards, hérissons, hardes, perles, et plus tard le pic et la sortie du canyon), une flèche jaune « Indice · 48 m » apparaît en haut au milieu après 20 à 75 s sans progrès ; elle montre la direction de la cible la plus proche par rapport à la caméra (`target` dans le suivi, `arrow` calculée par le moteur).

**Aide à l'écran** : les rappels de commandes ne s'affichent que pendant la première partie avec chaque animal (localStorage `envol:aide-vue`) ; Pause → Commandes montre toute l'aide et « Afficher les rappels pendant le jeu » les remet.

**Missions** (`src/game/missions.ts` pour le code, `src/lib/missionList.ts` pour les fiches, réussites et records dans `src/lib/missions.ts`, localStorage `envol:missions`) : bouton 🎯 en jeu (ou Pause → Missions) ; la barre en haut montre l'avancement, une carte « Mission réussie ! » s'affiche à la fin (temps et record pour les missions chronométrées) ; le menu des cartes affiche 🎯 réussies/total. Certaines missions sont réservées à un animal (`need`). Si « Animaux sauvages » est coupé, une mission qui en a besoin les fait quand même venir. Une mission peut replacer l'animal (`teleport`), imposer la nuit ou le jour (`clock.force`), faire sauter les poissons devant soi (pêche) ou faire tambouriner le pic (son spatialisé à gauche/droite).
- Maison : les 5 nids cachés (cheminée, avant-toit, grenier, fond du jardin, cheminée du voisin ; indice de distance toutes les 12 s) ; du jardin au grenier (chat, par l'intérieur).
- Parc : le cerf caché ; le tour du lac en rase-mottes (< 3 m, sans toucher l'eau, chrono) ; suivre un chien 15 s.
- Forêt : slalom de 10 anneaux entre les arbres (chrono) ; trouver le pic au son ; de la lisière au cœur sans dépasser 6 m (chrono) ; la chouette repère 3 sangliers de nuit.
- Montagne : le sommet sans un battement d'ailes (chrono) ; survoler les 3 hardes ; le grand plongeon en moins de 20 s.
- Bord de mer : **La pêche** — une ombre sombre avec un remous annonce un gros poisson (flèche « Indice » vers elle) ; 5 s plus tard, il fait 3 sauts lents (2,4 s chacun, 1,6 m de haut) alignés dans la même direction ; on l'attrape à moins de 2 m pendant un saut.
- Bord de mer : **Les perles des crabes** (poisson rouge ou cincle) — 3 huîtres perlières au fond des tunnels et des culs-de-sac, gardées chacune par 2 crabes ; on ne prend la perle que quand l'huître est ouverte (2,5 s fermée, 4 s ouverte). Chronométrée.
- Grand canyon : sortir du labyrinthe par l'arche cachée sans survoler les murs (chrono) ; trouver 3 lézards ; le tour de l'oasis par 4 portes (chrono).
- Nuit étoilée : la chouette retrouve 5 hérissons ; suivre une chauve-souris 15 s.
Briques testées dans `missions.test.ts` (anneaux, suivi, tours, sommet, sortie du labyrinthe, records) avec des parties simulées.

**Le parc** (`src/game/parc.ts`, remplace l'ancienne carte « jardin », qui faisait doublon avec la maison) : grand parc public. Pelouses vallonnées tondues en bandes, allées de sable (une boucle autour du lac, deux grandes allées qui se croisent au kiosque à musique), lac au contour irrégulier avec une île et son saule pleureur, bancs face au lac et lampadaires, massifs de fleurs, bosquets, rangée d'arbres le long de l'allée. Des chiens (labrador, border collie, beagle) courent sur les pelouses sans s'enfuir (`playful` : ils repartent en courant, ils ne fuient jamais le joueur), des écureuils, des canards sur le lac, des poissons qui sautent, des hérons et des mouettes. Dans le coin nord-ouest, un bosquet épais cache un **cerf** (bois à andouillers) : il s'enfuit quand on approche, puis revient toujours dans son bosquet (`homebody`). En mode réaliste, les allées et les berges sont marquées par l'attribut `pathMask` du relief. Testé dans `parc.test.ts`. Ancien réglage « jardin » → parc.

**Grand canyon** (`src/game/canyon.ts`) : un labyrinthe de gorges dans un plateau de grès. Grille de 11 × 11 cases de 40 m (`canyonMaze` : parcours en profondeur depuis le centre, toutes les gorges reliées, quelques boucles en plus) ; couloirs d'au moins 20 m de large qui ondulent, falaises en trois gradins jusqu'au plateau (~62 m) ; plafond de vol abaissé à 100 m (on peut survoler les murs, mais pas de très haut). Strates rouges, orange et crème calculées par pixel selon l'altitude (`addStrata`, aussi en mode réaliste), sable au fond, broussailles sur le plateau. Au centre, l'oasis : grande place ronde, mare, herbe et palmiers dattiers — c'est le point de départ. Saguaros, cactus tonneaux en fleurs, armoises et blocs dans les gorges et sur le plateau ; mesas lointaines à l'horizon. Faune : lézards au soleil (corps plat, pattes écartées, ils détalent quand on approche), lièvres, canards sur la mare, urubus qui tournent dans les thermiques du grès surchauffé, grands corbeaux, hirondelles de rochers. Son : vent et cris de rapaces. Testé dans `canyon.test.ts` (labyrinthe connexe, largeur des couloirs, oasis).

**Araignée** (`climber: true` dans `catalog.ts`, `src/game/araignee.ts`) : tégénaire de 7 cm de pattes. Elle marche partout — sol, murs, plafonds, meubles (boîtes de collision de la maison) et pentes du relief : son « haut » suit la normale de la surface la plus proche (`nearest` dans `colliders.ts`, arrondie aux arêtes pour passer d'une face à l'autre). Courir : Maj / 🏃 ; sauter : Espace / 🐾. **Fil de soie** : clic droit, Ctrl, B à la manette ou bouton 🕸️ — un appui tire le fil vers l'endroit que regarde la caméra (on vise en tournant la vue : souris, moitié droite de l'écran, stick droit ; viseur ⊕ ; un peu au-dessus, portée 15 m, il s'accroche à tout ce qui est visible : murs, toits, arbres, relief), un autre appui le lâche. En l'air au bout du fil : balancier (pendule à longueur maximale), la touche de saut maintenue (Espace / 🐾) remonte le fil — un seul appui long fait sauter puis grimper —, haut remonte aussi, bas redescend, gauche / droite donne de l'élan sur le côté, Maj vers l'avant. Le fil reste accroché quand elle se pose (fil de sécurité) : en marchant il se déroule, et si elle saute d'une table elle reste pendue. « Fffit » au tir du fil. Modèle construit en code (céphalothorax, abdomen à chevrons, 8 pattes à 3 segments, marche en tétrapode alterné). Physique testée dans `araignee.test.ts`.

**Nage et plongée** (`swimmer` dans `catalog.ts`, `src/game/nage.ts`) : mode `'swim'` sous la surface (y = 0) des cartes avec de l'eau (parc, bord de mer, canyon). Le stick tourne et monte / descend, Espace / 🪽 donne des coups de queue ou d'ailes (sprint), Maj freine (sur place). On reste au-dessus du fond et on ne s'échoue pas. **Poisson rouge shubunkin** (`swimmer: 'poisson'`, modèle calico construit en code dans `poisson.ts`) : vit dans l'eau, apparaît au large ; s'il fonce vers la surface, il fait un petit bond hors de l'eau, d'autant plus haut qu'il monte vite (`SWIM.leapMin`, `leapBoost`, « plouf » à la sortie et au retour) ; la case Airmode marche aussi pour lui (assiette libre, tour complet possible) ; seulement sur les cartes avec de l'eau, et pas de missions « oiseau ». **Cincle plongeur** (`swimmer: 'plongeur'`) : vole normalement, plonge en piquant au ras de l'eau, nage avec les ailes, remonte tout seul s'il ne bat pas des ailes et ressort en vol en cabrant. Sous l'eau : brouillard bleu-vert qui s'assombrit avec la profondeur, son étouffé, « plouf » à l'entrée et à la sortie. Physique testée dans `nage.test.ts`.

**Sous l'eau** (toutes les cartes avec de l'eau) : caustiques animées sur le sable, les rochers et les coraux (`caustiques.ts`, réseau de Voronoï ondulant, seulement sous la surface, estompé avec la profondeur, la distance et la nuit) ; voiles de lumière qui descendent de la surface (`rayons.ts`). En style standard, la surface vue d'en haut a des vagues qui scintillent, le reflet du ciel en regardant loin, une eau claire sur les hauts-fonds et sombre au large, et de l'écume qui bat le rivage (`eau.ts`, carte des profondeurs 256 × 256 calculée au chargement). Pincé par un crabe : retour à l'entrée du dernier récif visité (`reefEntrance`), ou au départ si on n'en a visité aucun.

**Fonds marins du bord de mer** (`src/game/fondsMarins.ts`) : récifs de coraux (branches, cerveaux, éventails, tubes, rochers), forêts d'algues qui ondulent, bancs de poissons qui tournent autour des récifs et s'écartent à l'approche, particules en suspension. **Crabes** sur le fond : ils se baladent de côté et foncent sur l'animal qui passe près d'eux ; s'ils le pincent, retour au point de départ. **Récifs à visiter** (`src/game/recifs.ts`) : chaque récif est un massif de blocs de roche corallienne creusé d'une crevasse sinueuse (~2,4 m de large), d'une branche en cul-de-sac et, s'il y a au moins 4,6 m de fond, d'un tunnel voûté ; une arche isolée à côté. Les blocs arrêtent l'animal (on glisse le long) et la caméra ; les coraux poussent dessus. Les trois premiers récifs sont à 45-100 m du départ.

**Oiseaux modélisés dans Blender** : la mésange bleue, le colibri à gorge rubis, le gypaète barbu (`gypaete-pc.glb` 66 000 triangles / 1 Mo, `gypaete-mobile.glb` 16 000 triangles / 350 Ko) et la chouette hulotte (`hulotte-pc.glb` 76 000 triangles / 1,2 Mo, `hulotte-mobile.glb` 18 000 triangles / 385 Ko : disque facial à plumes rayonnantes et liseré sombre, grands yeux noirs, sourcils clairs, plumage marbré et strié, rémiges barrées, scapulaires tachées de blanc, pattes emplumées ; les hulottes sauvages de la nuit restent en 3 maillages) (`colibri-pc.glb` 64 000 triangles / 1 Mo, `colibri-mobile.glb` 16 000 triangles / 310 Ko) sont de vrais modèles 3D. Le gorgerin et le dos du colibri utilisent le matériau « Plumes irisées », converti dans le jeu en matériau physique avec iridescence ; en vol stationnaire, ses ailes balaient d'avant en arrière. La mésange est un vrai modèle 3D (dossier `blender/`, plumes individuelles, squelette de 18 os), chargé depuis `public/oiseaux/mesange-pc.glb` (57 000 triangles, 1 Mo) sur ordinateur ou `mesange-mobile.glb` (17 000 triangles, 350 Ko) sur téléphone. L'animation est pilotée par `src/game/gltfBird.ts` : battement (l'humérus lève l'aile, la main suit avec un retard et se replie à la remontée), plané, atterrissage, ailes repliées une fois posé (clé de forme `aile_repliee`), pattes rentrées en vol. Si le modèle ne se charge pas, l'oiseau construit en code prend le relais. Pour régénérer : voir `blender/README.md`.

**Plumages** (autres oiseaux, en attendant leur modèle Blender) : chaque oiseau est construit en code depuis sa fiche du catalogue (`colors` : dos, ventre, calotte, joues, bandeau, gorge, poitrine, primaires, barre alaire, queue, pattes ; `shape` : ailes, queue, fourche, bec, bec crochu, « doigts » des rapaces, grosse tête et disque facial de la chouette). Corps et tête lisses avec motifs, ailes articulées bras + main faites de plumes dessinées sur canevas, queue en éventail, yeux avec reflet, pattes et doigts.

**Carte « La maison »** : c'est la maquette 3D de la maison avec tout son quartier (maisons voisines, jardins, rues, arbres : vue « Le quartier » de l'artifact « Maison de Robin – maquette 3D »), exportée dans `public/cartes/maison.glb` (675 Ko, compressé meshopt + WebP) avec `public/cartes/maison-collisions.json` (≈ 2 300 boîtes : murs, meubles, escaliers, toit). Les vitres sont traversables (fenêtres « ouvertes »), toutes les portes sont ouvertes à 90° du côté libre (sans rentrer dans un mur), la porte du garage est retirée, et le passage du grenier entre les parties est et ouest est praticable (les murs percés — pignons, passage, fenêtres de pignon — ont des collisions qui suivent leur vraie forme). Les sols et plafonds (plans horizontaux) ont aussi leurs collisions, trémies d'escalier comprises : on se pose sur le plancher du RDC, on monte par la cage d'escalier. Départ au fond du jardin, face à la maison. Le fichier n'est téléchargé que si on choisit cette carte, puis gardé sur le téléphone.

Après une modification de la maquette, relancer l'export : voir l'en-tête de `scripts/export-maison.py`.

**Végétation de la maison** (`src/game/vegetationMaison.ts`) : la maquette dessine arbres, arbustes et haies avec des sphères, des cylindres et des boîtes. Au chargement, `findVegetation` (pur, testé) les retrouve dans les maillages à palette de `maison.glb` (pièces = composantes connexes soudées par position) : houppiers (ellipsoïdes verts), troncs (cylindres fins sous un houppier), haies (boîtes vertes hautes et étroites), grimpantes (plaques vertes contre un mur) — rien à l'intérieur de la maison. Leurs triangles sont retirés et `buildVegetation` les redessine : feuillage en touffes bosselées (icosaèdres soudés déformés par un bruit), couleurs de sommets plus vives que la maquette (`leafColor`), claires au sommet et sombres dessous ; troncs effilés légèrement penchés avec 2 à 4 branches maîtresses ; haies touffues au dessus taillé ; le tout au vent (`aSway`) et en 2 dessins. Les pelouses pâles de la maquette sont ravivées dans la texture palette elle-même (`reviveGreen`, testé). Rien à refaire après un nouvel export : tout se fait au chargement.

**Monde vivant** (Pause → Paramètres → Monde, chaque élément désactivable) :
- **Heure** (`src/game/ciel.ts`) : le soleil fait le tour du ciel en 20 minutes (la nuit passe 2,5× plus vite). Aube et crépuscule orangés, nuit bleutée et étoilée mais jouable ; lumières, ciel, brouillard et dôme de la montagne suivent (`buildSky`), le mode réaliste aussi (`setSky` dans `realiste.ts`). Cycle coupé : retour en douceur à la mi-journée. La carte « La nuit étoilée » reste la nuit.
- **Météo** : beau temps, voilé, nuageux, brume, petite pluie (chaîne `nextWeather`, jamais directement du beau temps à la pluie), changement toutes les 2 à 5 minutes avec 40 s de transition. Pluie : traits autour de la caméra et bruit de pluie ; les oiseaux chanteurs se taisent la nuit, grillons et hulotte prennent le relais (`setSky` dans `ambiance.ts`).
- **Thermiques** (`src/game/thermiques.ts`) : colonnes d'air chaud (montagne 7, parc et forêt 4, mer 2 côté terre, maison 1 petite, aucune la nuit), signalées par des graines et duvets qui montent. En planant dedans, l'oiseau monte (`lift` dans `flight.ts`). Leur force suit le soleil et tombe sous la pluie.
- **Oiseaux sauvages** (`src/game/oiseauxSauvages.ts`, table `presenceFor`) : adaptés à chaque carte — gypaète, aigle, buses, chocards et hirondelles de rochers en montagne ; mouettes, goélands, cormorans à la mer ; moineaux, mésanges, merles, pies, pigeons, hirondelles, nuées d'étourneaux à la maison (gypaète : vraie rareté, de l'ordre d'une apparition par heure et demie de jeu) ; chauves-souris et hulottes la nuit. Rapaces qui tournent dans les thermiques, vol ondulé des passereaux, troupes qui suivent un meneur, hirondelles au ras du sol. Modèles de 3 maillages.
- **Autres animaux** (`src/game/faune.ts`, modèles dans `src/game/animaux.ts`) : corps, cou et tête en « lofts » lisses (`formes.ts` : suite de sections elliptiques, comme les couples d'une coque), pattes en deux segments avec genou qui plie au pas (grands animaux), pelage peint en couleurs de sommets (un seul matériau, fusionné par articulation) : dessous plus clair, miroir blanc du chevreuil et du cerf, poitrail blanc et chaussettes noires du renard, queue en panache à pointe blanche, selle noire du beagle, collier blanc du border collie, plastron du chat du quartier, crinière du sanglier et ses défenses, ~320 piquants du hérisson (bruns à pointe claire), lézard moucheté plaqué au sol ; yeux avec reflet, truffe, oreilles à intérieur clair (tombantes chez le labrador et le beagle) qui bougent et se couchent dans la fuite. Canards colverts (mâle à tête verte et collier blanc, cane brune) en un dessin. Aperçu : `apercu.html?animal=<id>`. Les animaux : chevreuils, renards, lapins (en bonds), marmottes, sangliers, hérissons (la nuit), chat du quartier ; canards sur l'eau, poissons qui sautent, papillons le jour, lucioles le soir. Ils fuient quand on s'approche (`stepCritter`, testé dans `monde.test.ts`).

## Nouveaux graphismes : la charte (tranche verticale)

La carte **« La maison »** (`charte: true` dans `catalog.ts`) est dessinée dans le style de la **charte graphique** (doc « Charte graphique d'Envol ») : stylisé soigné façon Alba, Sky ou Firewatch, ombrage doux, couleurs tirées d'une palette de 15 teintes. Les autres cartes gardent leur style en attendant d'y passer une par une.

- **Carte** : `src/game/maisonCharte.ts` (mêmes collisions, même relief que `maison.ts` ; départ au fond du jardin, face à la maison). La maquette (`maison.glb`) est peinte et fusionnée par `src/style/jardin.ts` : couleurs rapprochées de la palette (`harmonise`), **matières dessinées par le shader** sans texture photo (tuiles en rangs avec relief, crépi grainé, planches et volets à lames, dalles et pierres à joints, feuillage peint sur les blocs verts, pelouse nuancée, pied des murs assombri : `classify`, `MATIERE`), découpée en **dalles de 32 m** que la caméra écarte hors champ. L'intérieur de la maison (`interieurMaison`) ne porte pas d'ombre et n'est dessiné qu'à moins de 14 m.
- **Ombrage** : `src/style/toon.ts` ajoute au matériau Lambert les tons fondus, les ombres teintées (jamais noires), le liseré à contre-jour, la brume au ras du sol et l'étalonnage de l'image ; uniformes partagés (`U`). Vitres qui reflètent le ciel et s'allument la nuit.
- **Végétation** : `src/style/vegetation.ts` (houppiers en touffes tournées vers la caméra, troncs, haies, arbustes en fleurs `bloom`, ombres de contact peintes ; les ombres des feuillages viennent de formes simples sur le calque 1, invisibles à l'écran). **Herbe et fleurs autour de la caméra** : `src/style/herbe.ts` (cases de 4 m semées une fois, toujours pareil, recopiées dans un seul maillage quand la caméra change de case ; elles rapetissent au bord du rayon et s'écartent tout contre la caméra). Pas d'herbe sous une terrasse ou une marche (`top` : plus haute surface à plat).
- **Ciel et heure** : `src/style/ciel.ts` (dégradé, halo du soleil, étoiles et aurore la nuit, nuages) ; l'ambiance suit l'heure (20 min par jour) et la météo du jeu en mélangeant les quatre heures de la charte (`ambianceDuCiel`, `palette.ts`, testé) ; pluie, lucioles le soir.
- **Animaux** : tout ce qui arrive ensuite (animal joué, faune, repères des missions) passe à l'ombrage de la charte (`src/style/adopte.ts`, `world.adopt`) ; la fourrure du chat garde son shader. La mésange (et tous les oiseaux Blender, `gltfBird.ts`) a un reflet dans l'œil, cligne, tourne la tête par petits coups quand elle est posée, respire, et sa queue équilibre les virages.
- **Réactions** : `src/style/effets.ts` — plumes au décollage et à l'atterrissage, traînées au bout des ailes en piqué, pollen dans la lumière, feuilles qui tombent des arbres proches, étincelles quand une mission avance (« Nids : 3/5 ») ou réussit (`world.fx`).
- **Qualités** (`presetCharte`, testé) : Bas = pas d'ombres en temps réel (tache sous l'oiseau), herbe dans 8,5 m ; Normal = ombres du soleil, herbe dans 10 m (téléphone) ou 13 m (PC) ; Max = herbe et fleurs plus denses dans 16 m, image plus fine. Finesse d'image plafonnée par qualité (`maxPixelRatio`). Pas de mode réaliste sur cette carte.
- **Menus** : écran titre (`lib/Titre.svelte` : la maison au couchant, une mésange qui passe, un seul bouton Jouer), choix de la carte et de l'animal, HUD, pause et chargement aux couleurs de la charte ; polices **Fredoka** (titres) et **Nunito** (textes), libres (OFL, `src/assets/fonts/`) ; icônes au trait (`lib/Icon.svelte`) à la place des emojis.
- **Page de la charte** : `style.html` (scène test : un coin du jardin et la mésange, aux 4 heures) — `npx vite build --config vite.style.config.ts` (sortie `dist-style/`, page autonome).
- **Illustrations** : `public/apercus/titre-maison.webp` (écran titre) et `decor-maison.webp` (vignette) sont des rendus du jeu, interface cachée : `python scripts/rendu-charte.py` (serveur de dev lancé).
- Crochets de dev : `__charte` (pelouses, herbe, effets, ambiance), `__envolPick(x, y)` (objet sous un point de l'écran), `__envolRenderer`.

## Qualité des graphismes : Bas, Normal, Max

Trois niveaux (`settings.graphics` : `bas` | `normal` | `max`, ou `auto`), au choix sur l'écran « Choisis ton animal » et dans Pause → Paramètres → Image (changer relance la partie). `qualityFor` (testé) : auto = Max sur PC, Normal sur téléphone ; Max n'est jamais utilisé sur téléphone (bouton grisé « (PC) »). Anciens réglages : « standard » → Normal, « réaliste » → Max (`parseGraphics`).

- **Bas** : décor allégé (comme un téléphone : modèles « mobile », moins d'arbres et d'animaux), pas d'ombres, végétation de la maison en touffes simples.
- **Normal** : style dessiné avec **ombres du soleil** (`setupShadows` dans `engine.ts` : une carte d'ombre de 70 m de côté sur PC, 46 m sur téléphone, qui suit le joueur et se recale sur la grille de ses pixels pour ne pas scintiller ; elle suit l'heure du jour et la lune ; `flag` marque ce qui porte et reçoit les ombres — sur téléphone, pas d'ombre pour les petits objets répétés de la maquette, mais toujours pour l'animal joué), végétation détaillée, animaux et personnages lisses.
- **Max** : graphismes réalistes (ci-dessous).

Si ça rame (< 24 images/s pendant 6 s) en Normal ou en Max, un bandeau propose le niveau en dessous.

### Max : graphismes réalistes (PC)

Le mode est dans `src/game/realiste.ts`, chargé à la demande (≈ 3 Mo compressés, surtout les textures d'écorce et de feuilles d'ez-tree), et n'est jamais pré-téléchargé par les téléphones.

- Ciel physique (`Sky`), soleil avec ombres portées qui suivent l'oiseau (plus nettes autour d'un petit oiseau), éclairage d'environnement calculé depuis le ciel, brume, nuages procéduraux.
- Tous les matériaux en PBR ; sol texturé qui mêle herbe, terre, roche (pentes), sable (bord de mer) et neige (sommets).
- Vrais arbres générés avec [ez-tree](https://github.com/dgreenheck/ez-tree) (MIT), dessinés en instances, avec du vent dans les feuilles ; 2 à 3 fois plus d'arbres qu'en standard.
- Herbe animée (≈ 80 000 brins) autour de la caméra, qui s'efface en douceur au loin.
- Eau PBR (reflet du ciel selon l'angle, vaguelettes animées).
- Post-traitement : antialiasing MSAA, occlusion ambiante (GTAO), halo léger, étalonnage ACES. L'occlusion relit la profondeur du rendu principal (`occlusion.ts` : `shareDepth`, le tampon lu alterne à chaque image) au lieu de redessiner toute la scène : ≈ 3 ms de processeur gagnées par image, et les feuilles découpées et l'herbe qui ondule donnent leur vraie ombre (plus de carrés sombres autour des feuilles). Elle est calculée en pixels physiques, à demi-résolution au-delà de 2,6 Mpx (`aoScale` : 1440p, 4K).
- Dans la maison, les arbres fruitiers et ceux des voisins deviennent de vrais arbres ez-tree (chênes, frênes), à la place et à la hauteur de ceux de la maquette (`Placement.h`), et les gros arbustes deviennent des buissons ez-tree (`isBush`, `kind: 'bush'`) ; boules taillées, haies et grimpantes restent dessinées par `vegetationMaison.ts`.
- **Matières réalistes de la maison et du quartier** (`src/game/matieres.ts`) : chaque surface de la maquette reçoit, selon sa couleur et l'orientation de sa face (normale calculée par dérivées : juste même sur les maillages sans normales), le relief, le grain et la rugosité d'une vraie matière — crépi sur les murs, tuiles sur les pans de toit (toits des voisins assombris : la maquette les peint très clairs), bois sur les surfaces brunes verticales, dalles sur les sols clairs, enrobé sur les sols gris foncé, gazon sur les pelouses (`classify`, `weights`, testés ; mélange doux dans les zones de passage). La couleur reste celle de la maquette ; matériaux nommés imposés (Tuiles → tuiles, Crepi_facade et Soubassement → crépi, Volets_persiennes → bois). Projection dans le plan de chaque face (pas de coordonnées de texture), effet discret à l'intérieur de la maison et estompé au-delà de 60 m. Textures **procédurales** générées par `python scripts/matieres.py` (numpy, pillow) → `public/textures/matiere-*.webp` (1024 px, raccordables ; R = nuance, G = rugosité, B et A = normale ; ≈ 3,3 Mo en tout, chargées seulement en Max sur la maison) : rien à télécharger, rien à payer.
- **Herbe sur les pelouses de la maison** : `LawnGrid` (maison.ts, testé) relève la hauteur des pelouses de la maquette en cases de 50 cm (triangles vert pâle à plat, hors de la maison) ; `grassAt` ne fait pousser l'herbe que là, à la bonne hauteur, et pas sous un objet (collisions).
- Occlusion ambiante (GTAO) aussi dans la maison, à rayon court ; exposition de la maison abaissée (0,47) pour ne pas brûler les couleurs claires de la maquette.
- Mesuré sur le PC de Robin (RTX 3050, i5-6500, navigateur intégré, maison) : à la limite d'affichage (≈ 57-60 i/s) en taille de fenêtre comme en équivalent 1080p, à pied comme en vol au-dessus du quartier ; l'occlusion était le poste le plus lourd (≈ 3 ms de processeur, et les premières pertes d'images au-delà de 3 Mpx).
- Animaux, personnages et feuillage dessinés en code passent en PBR avec un léger reflet de velours (tissu, pelage : `sheen`) ; ce qui apparaît après coup (animaux, repères de mission) est converti par `fx.adopt`.

Textures : `herbe.jpg`, `terre.jpg`, `terre-normale.jpg` viennent de l'application de démonstration d'ez-tree (MIT) ; `eau-normale.jpg` vient des exemples de three.js (MIT).

## Commandes

| | Manette Xbox | Clavier | Téléphone |
|---|---|---|---|
| Diriger | Stick gauche (ou croix) | Flèches / ZQSD | Pouce gauche (joystick qui apparaît sous le doigt) ou inclinaison |
| Battre des ailes | A ou gâchette droite | Espace | Bouton 🪽 |
| Sur place (colibri) / freiner (autres oiseaux), maintenir | LB | Maj | Bouton ⏸️ (si colibri) |
| Se poser / repartir | B | Ctrl | Bouton ⬇️ / ⬆️ |
| Tourner la vue (araignée : viser le fil) | Stick droit (stick gauche si on dirige au stick droit) | Souris : un clic sur le jeu la capture, Échap la rend (et met en pause) ; sans capture, glisser en tenant le clic gauche | Moitié droite de l'écran (hors boutons) : second joystick |
| Pause | Menu / Affichage | Échap ou P | Bouton ⏸ |
| Menus (carte, oiseau) | Croix pour se déplacer dans la grille, A valider, B revenir | flèches + Entrée, Échap | doigt |
| Menu pause | ↑↓ choisir, A valider, ←→ régler, LB/RB rubriques, B retour | Tab, flèches, Échap | doigt |

**Vue libre** (`orbit` dans `engine.ts`, `look` / `lookDelta` dans `Controls`, `mouseLook`, `readLookStick`) : la caméra tourne autour de l'animal (gauche / droite autour de son « haut », haut / bas jusqu'à −63° / +69°). Joystick et stick donnent une vitesse (2,6 rad/s au plus à l'horizontale), la souris un déplacement direct (0,0028 rad par pixel). Retour derrière l'animal (`orbitReturn`, testé) : en vol et à la nage, 1,5 s après avoir lâché la vue ; au sol (chat, humains), la vue reste à l'arrêt et revient doucement quand on avance ; **araignée : jamais**, car la vue sert à viser — le fil part vers où regarde la caméra, et un viseur ⊕ (`onAim`) montre la direction visée.

**Menu pause** (`lib/PauseMenu.svelte`, rubriques dans `lib/menuPause.ts`, aide dans `lib/aide.ts`) : un panneau à gauche, la partie reste visible (et recentrée) à droite pour voir l'effet des réglages de caméra. « ▶ Reprendre » toujours en haut. Rubriques : **Partie** (revenir au départ, missions, changer d'animal, changer de carte, son coupé / activé, vibrations), **Missions** (avec l'animal que chaque mission débloque ; le bouton 🎯 en jeu ouvre directement cette rubrique), **Commandes** (aide adaptée à l'animal et à ce qu'on tient en main : écran tactile, clavier ou manette ; inverser haut / bas ; inclinaison et recalibrage ; vibrations ; touches personnalisables sur PC ou avec une manette), **Caméra**, **Vol** (ou Vitesse), **Son**, **Image**, **Monde**. Au clavier : Tab, flèches dans les rubriques, Échap pour reprendre (le focus reste dans le menu). À la manette : ↑↓ choisir, A valider, ←→ régler un curseur ou changer de rubrique, LB/RB rubrique précédente / suivante, B revenir à « Partie » puis reprendre, Menu reprendre. Cibles d'au moins 44-48 px, contour de focus épais, curseurs annoncés avec leur valeur. En portrait, les rubriques passent en bande horizontale. Les touches (2 emplacements par action) et le stick qui dirige sont enregistrés sur l'appareil. Échap et le bouton Menu mettent toujours en pause.

La manette Xbox est lue avec la Gamepad API du navigateur (Chrome, Edge, Firefox), en USB ou Bluetooth. Il faut appuyer sur un bouton une première fois pour que le navigateur la détecte.

## Performance

- **Résolution** (Pause → Paramètres → Image) : haute = résolution de l'écran (plafonnée à 2 pixels par point), moyenne = 75 %, basse = 50 % ; en moyenne et basse, 60 images/s au plus (écrans 90-120 Hz : moitié moins de calcul). Effet immédiat (`setResolution`, `pixelRatioFor`, testé).
- **Fonds marins** rangés par cases de 40 m (un dessin par case, caché au-delà de ce que laisse voir l'eau, rien depuis le ciel) : 1,23 million → ~40 000 triangles depuis la plage.
- **Arbres low-poly** en instances (4 dessins pour toute la forêt au lieu de ~670 objets) avec une nuance par arbre et le vent dans les feuillages (`vent.ts`, aussi sur les arbres du parc).
- **Animaux** : les pièces fixes de chaque animal sont fusionnées (`fusion.ts` : bouquetin 28 → 14 dessins ; les couleurs de sommets sont gardées) ; bouquetins cachés au-delà de 260 m.
- **Ombres (qualité Normale)** : une seule carte d'ombre autour du joueur. Mesures `__envolInfo()` (navigateur logiciel, mésange) : forêt 64 / 164 000 (PC), 50 / 77 000 (téléphone), 25 / 49 000 (Bas).
- **Maison (charte)**, mêmes mesures, ombres comprises : téléphone Bas ≈ 70 dessins / 200 000 triangles, Normal ≈ 100 / 330 000 ; PC Normal ≈ 130-150 / 515 000, Max ≈ 140 / 715 000 (avant : 404 / 504 000 sur PC, 273 / 300 000 sur téléphone).
- **Menu d'accueil sans Three.js** (fiches des missions dans `lib/missionList.ts`) ; **mode réaliste** : les ~20 textures d'ez-tree sortent du JavaScript à la construction (plugin `ezTreeTextures` dans `vite.config.ts`) : 4 Mo → 94 Ko de code, images en cache.
- Le HUD ne se met à jour qu'au dixième de mètre près. En dev, `__envolInfo()` donne les appels de dessin et les triangles de l'image.

## Organisation du code

```
src/
  lib/controls.ts      Toutes les sources de contrôle → { turn, climb, flap } (fonctions pures, testées)
  lib/inputHub.ts      Branche les vrais périphériques (clavier, manette, capteurs) sur controls.ts
  lib/padMenu.ts       Navigation des menus à la manette (un appui = une action)
  lib/catalog.ts       Oiseaux et décors sélectionnables (couleurs, vitesse, agilité…)
  lib/settings.ts      Réglages locaux, lecture tolérante
  lib/Titre.svelte     Écran titre (charte) : la maison en fond, une mésange qui passe, bouton Jouer
  lib/Icon.svelte      Icônes de la charte (trait arrondi, à la place des emojis)
  lib/Home.svelte      Accueil, étape 1 : choix de la carte (grille 2 colonnes avec aperçus), réglages
  lib/ChoixOiseau.svelte  Étape 2 : choix de l'oiseau (image du modèle), graphismes, décollage
  lib/gridNav.ts       Curseur dans les grilles (manette, flèches), chemin des aperçus
  lib/Fly.svelte       Écran de vol : canvas 3D, HUD, pause, plein écran
  lib/TouchControls.svelte  Joystick (gauche), joystick de vue (droite), bouton ailes
  lib/Game.svelte      Accueil + vol, sans session (réutilisé par le bac à sable)
  game/flight.ts       Physique de vol arcade (fonctions pures, testées)
  game/terrain.ts      Relief des décors (pur, testé) : sert au rendu ET à la collision
  game/colliders.ts    Collisions sphère / boîtes orientées avec grille spatiale (pur, testé)
  game/maison.ts       Carte « La maison » (ancien style) : charge le .glb et les collisions, quartier autour
  game/maisonCharte.ts Carte « La maison » dans le style de la charte (utilisée par le jeu)
  style/               Charte graphique : palette et ambiances, ombrage, maquette peinte, végétation,
                       herbe autour de la caméra, ciel, effets, adoption des animaux, scène test
  game/realiste.ts     Mode « Graphismes réalistes » (PC)
  game/world.ts        Construction Three.js d'un décor
  game/bird.ts         Oiseau low-poly construit en code (remplaçable par un .glb)
  game/formes.ts       Lofts lisses peints en couleurs de sommets (animaux, personnages)
  game/animaux.ts      Modèles des animaux du décor (chevreuil, renard, hérisson…)
  game/vegetationMaison.ts  Végétation de la maison repérée dans la maquette et redessinée
  game/humain.ts       Robin et Justine (personnages construits en code, animés)
  game/engine.ts       Boucle de rendu, caméra qui suit l'oiseau
  game/ciel.ts         Heure et météo (pur + application à la scène)
  game/thermiques.ts   Courants ascendants et leurs particules
  game/oiseauxSauvages.ts  Oiseaux sauvages par carte
  game/faune.ts        Mammifères, canards, poissons, papillons, lucioles
```

**Ajouter un oiseau ou un décor** : une entrée dans `catalog.ts` suffit (le relief spécial éventuel va dans `terrain.ts`).

La 3D (Three.js, ~140 Ko compressés) n'est chargée qu'au décollage, pour que l'accueil s'ouvre vite.

**Lancer une partie** : `#/` écran titre → `#/cartes` choix de la carte → `#/oiseau` choix de l'oiseau (toucher un oiseau fait décoller) → `#/vol`. Quitter une partie ramène au choix de l'oiseau.

**Textures des matières** (`public/textures/matiere-*.webp`) : à régénérer avec `python scripts/matieres.py` si on change leur dessin ; elles sont versionnées comme les cartes (`assetUrl`).

**Images d'aperçu** (`public/apercus/decor-*.webp`, `oiseau-*.webp`, ~10 Ko chacune) : générées par `python scripts/apercus.py [cartes|oiseaux] [ids…]` avec le serveur de dev lancé (Playwright). Les cartes sont des captures du jeu en graphismes réalistes ; les oiseaux viennent de la page de dev `apercu.html?oiseau=<id>` (fond transparent). Si une image manque, le menu affiche l'emoji ou les couleurs de l'oiseau. À régénérer quand on ajoute un oiseau ou une carte.

## Vérifier

```bash
npm run build && npx svelte-check && npx vitest run
```

## Déploiement

Seuls `src/`, `public/` et les fichiers de config servent au build : les fichiers de travail Blender (`blender/sortie/`) ne sont pas dans le dépôt (`.gitignore`), les scripts de `blender/` les régénèrent.

Comme les autres apps : dépôt GitHub `app-envol`, Cloudflare Workers Builds (build `npm run build`, deploy `npx wrangler deploy`), Worker nommé `famille-envol`. Puis ajouter la tuile « Envol 🕊️ » (couleur `#2f74c0`) au portail.
