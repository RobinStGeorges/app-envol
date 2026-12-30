<script lang="ts">
  import Icon from './Icon.svelte';
  import { assetUrl } from './assets';
  // Écran de vol : plein écran, canvas 3D, commandes tactiles, pause.
  import { onMount } from 'svelte';
  import { birdById, type BirdSpec, type DecorSpec } from './catalog';
  import { apercu } from './gridNav';
  import { unlockedBirds } from './missionList';
  import type { Settings } from './settings';
  import { NEUTRAL, XBOX, keyHas, padHas, type Bindings, type Controls } from './controls';
  import PauseMenu from './PauseMenu.svelte';
  import type { PauseTab } from './menuPause';
  import { createInputHub } from './inputHub';
  import { watchPadButtons } from './padMenu';
  import TouchControls from './TouchControls.svelte';
  import { qualityFor, useRealistic } from './settings';
  import { keyLabel, padLabel } from './keyLabels';
  import type { FlightMode } from '../game/flight';
  import { isPhone } from './device';
  import { cameraFor, startEngine, type Engine } from '../game/engine';
  import type { AudioSettings, CameraSettings, MondeSettings, Resolution, SpeedSettings } from './settings';
  import { startAmbiance, type Ambiance } from '../game/ambiance';
  import { canPlay, missionsFor, NEED_LABEL, type MissionStatus } from '../game/missions';
  import type { PriseHint } from '../game/prises';
  import { criOf } from '../game/cris';
  import { ouvrirSalon, type Salon, type Voisin } from '../famille/salon';
  import { enumerer, type Famille } from '../famille/presence';
  import { messageMicro, Parole, volumeVoix } from '../famille/voix';
  import { formatTime, loadRecords, saveRecords, withSuccess } from './missions';

  let {
    bird,
    decor,
    settings,
    famille,
    onexit,
    oncalibrate,
    onstandard,
    onbindings,
    oncamera,
    onaudio,
    onmonde,
    onspeed,
    onresolution,
    onpatch,
    onchangemap,
  }: {
    bird: BirdSpec;
    decor: DecorSpec;
    settings: Settings;
    /** Vol en famille : présences et mise en relation (absent hors connexion au portail). */
    famille?: Famille;
    onexit: () => void;
    oncalibrate?: (neutral: { beta: number; gamma: number }) => void;
    /** Repasser en graphismes standard (proposé si le PC n'arrive pas à suivre). */
    onstandard?: () => void;
    onbindings?: (b: Bindings) => void;
    oncamera?: (c: CameraSettings) => void;
    onaudio?: (a: AudioSettings) => void;
    onmonde?: (m: MondeSettings) => void;
    onspeed?: (v: SpeedSettings) => void;
    onresolution?: (r: Resolution) => void;
    /** Autres réglages modifiés dans le menu pause (inclinaison, vibrations, haut/bas inversé). */
    onpatch?: (p: Partial<Settings>) => void;
    /** « Changer de carte » : retour au choix de la carte. */
    onchangemap?: () => void;
  } = $props();
  // svelte-ignore state_referenced_locally
  const baseFov = cameraFor(bird.wingspan).fov;

  /** Rubrique ouverte à la mise en pause (Missions quand on vient du bouton 🎯). */
  let pauseTab = $state<PauseTab>('partie');

  // svelte-ignore state_referenced_locally
  // svelte-ignore state_referenced_locally
  const quality = qualityFor(settings, isPhone());
  const realistic = useRealistic(settings, isPhone());
  let slow = $state(false);
  let mode = $state<FlightMode>('fly');
  let toast = $state('');
  let toastTimer = 0;
  function showToast(t: string, ms = 2200) {
    toast = t;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast = ''), ms);
  }
  // Nom de la touche (ou du bouton) associé à une action, pour les aides à l'écran.
  const keyFor = (a: 'up' | 'down' | 'flap' | 'land' | 'hover' | 'act' | 'call') => {
    if (padConnected) {
      const b = settings.bindings.pad[a][0];
      return b !== undefined ? padLabel(b) : '—';
    }
    const k = settings.bindings.keys[a][0];
    return k ? keyLabel(k) : '—';
  };
  // Aide à l'écran : seulement la première partie avec chaque animal (puis « Revoir l'aide » dans la pause).
  const AIDE_KEY = 'envol:aide-vue';
  const aideVue = (): string[] => {
    try {
      const v = JSON.parse(localStorage.getItem(AIDE_KEY) ?? '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  // svelte-ignore state_referenced_locally
  let showHelp = $state(!aideVue().includes(bird.id));
  function revoirAide() {
    showHelp = true;
    walkHint = true;
    diveFrames = 0;
    setTimeout(() => (walkHint = false), 9000);
    setPaused(false);
  }
  const hint = $derived.by(() => {
    if (!showHelp) return '';
    if ((bird.swimmer === 'poisson' && walkHint) || (bird.swimmer === 'plongeur' && mode === 'swim' && diveFrames < 600)) {
      const touch = coarse && !padConnected;
      if (bird.swimmer === 'poisson')
        return touch
          ? 'Glisse pour nager (monter, descendre, tourner) · bouton ailes : coups de queue · ✋ : sur place'
          : `Flèches : nager · ${keyFor('flap')} coups de queue · ${keyFor('hover')} sur place · attention aux crabes !`;
      return touch
        ? 'Sous l’eau ! Bats des ailes pour nager · sans battre, tu remontes · cabre pour ressortir'
        : `Sous l'eau ! ${keyFor('flap')} pour nager avec les ailes · sans battre tu remontes · cabre pour ressortir`;
    }
    if (bird.climber) {
      const touch = coarse && !padConnected;
      if (swinging)
        return touch
          ? 'Au bout du fil · 🐾 maintenu : remonter · bas : descendre · gauche/droite : élan · 🕸️ lâcher'
          : `Au bout du fil · ${keyFor('flap')} (maintenu) remonter · ${keyFor('down')} descendre · gauche/droite élan · clic droit ou ${keyFor('land')} lâcher`;
      return walkHint
        ? touch
          ? 'Glisse à gauche pour marcher, même sur les murs · à droite pour viser (⊕) · 🕸️ tirer le fil · 🐾 sauter'
          : `${keyFor('up')} marcher (murs, plafond…) · souris : viser (⊕) · clic droit ou ${keyFor('land')} tirer le fil · ${keyFor('flap')} sauter`
        : '';
    }
    if (bird.walker)
      return walkHint
        ? coarse && !padConnected
          ? bird.human
            ? 'Glisse à gauche pour marcher · à droite pour regarder · 🏃 course · saut : 2 appuis = double saut, maintenu 3 s = saut chargé'
            : 'Glisse à gauche pour marcher · à droite pour regarder · 🏃 marche/course · 🐾 sauter'
          : bird.human
            ? `${keyFor('up')} marcher · ${keyFor('hover')} courir · ${keyFor('flap')} sauter (2 fois : double saut, maintenu 3 s : saut chargé) · souris : regarder`
            : `${keyFor('up')} marcher · ${keyFor('hover')} courir · ${keyFor('flap')} sauter · souris : regarder (clic pour la capturer)`
        : '';
    if (coarse && !padConnected) {
      if (mode === 'perched') return 'Posé · glisse vers le haut pour sautiller · bouton aile ou flèche pour repartir';
      if (mode === 'hover') return 'Sur place · haut/bas pour monter ou descendre · gauche/droite pour pivoter';
      return mode === 'landing' ? 'Atterrissage…' : '';
    }
    if (mode === 'perched') return `Posé · ${keyFor('up')} sautiller · ${keyFor('flap')} ou ${keyFor('land')} pour repartir`;
    if (mode === 'hover') return `Sur place · ${keyFor('up')} / ${keyFor('down')} monter ou descendre · relâcher ${keyFor('hover')} pour repartir`;
    if (mode === 'landing') return 'Atterrissage…';
    return '';
  });
  // Saisir / lâcher : ce qui est à portée ou déjà porté (moteur).
  let prise = $state<PriseHint>({ near: null, held: null, count: 0, capacity: 1 });
  const grab = $derived(prise.near ? 'saisir' : prise.held ? 'lacher' : null);
  const priseText = $derived(
    prise.near ? `Saisir ${prise.near}` : prise.held ? (prise.capacity > 1 ? `Sac : ${prise.count}/${prise.capacity} · lâcher ${prise.held}` : `Lâcher ${prise.held}`) : '',
  );
  // svelte-ignore state_referenced_locally
  const cry = criOf(bird.id)?.label ?? '';
  let slowCount = 0;
  // Chat : rappel des commandes les premières secondes.
  let walkHint = $state(true);
  let swinging = $state(false);
  setTimeout(() => (walkHint = false), 9000);

  let canvas: HTMLCanvasElement;
  let engine = $state.raw<Engine | null>(null);
  let error = $state('');
  let paused = $state(false);
  let altitude = $state(0);
  /** Humains : saut chargé en cours (0..1). */
  let charge = $state(0);
  let loading = $state(true);
  const altText = $derived(
    altitude < 0
      ? `profondeur ${(-altitude).toFixed(1).replace('.', ',')}`
      : altitude < 10
        ? altitude.toFixed(1).replace('.', ',')
        : String(Math.round(altitude)),
  );
  let underwater = $state(false);
  /** Araignée : point visé par le fil (fraction de l'écran). */
  let aim = $state<{ x: number; y: number } | null>(null);
  let diveFrames = $state(0); // le plongeur voit l'aide pendant ses ~10 premières secondes sous l'eau
  let padConnected = $state(false);
  let portrait = $state(false);
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  // svelte-ignore state_referenced_locally
  const hub = createInputHub({ invertY: settings.invertY, tilt: settings.tilt, tiltNeutral: settings.tiltNeutral, bindings: settings.bindings });
  $effect(() =>
    hub.setOptions({ invertY: settings.invertY, tilt: settings.tilt, tiltNeutral: settings.tiltNeutral, bindings: settings.bindings }),
  );

  let lastFlap = false;
  let lastHover = false;
  let brakeHintShown = false;
  function readControls(): Controls {
    const c = hub.read();
    if (c.hover && !lastHover && !bird.canHover && !bird.walker && !bird.swimmer && !brakeHintShown) {
      brakeHintShown = true;
      showToast(`${keyFor('hover')} : freiner (seul le colibri sait faire du sur place)`);
    }
    lastHover = !!c.hover;
    if (c.flap && !lastFlap && settings.vibrate && coarse) navigator.vibrate?.(12);
    lastFlap = c.flap;
    // Quelqu'un est là : la touche du cri ouvre le micro.
    if (presents.length || micro) {
      const on = parole.lire(!!c.call && presents.length > 0, performance.now()) && presents.length > 0;
      if (on !== micro) reglerMicro(on);
      c.call = false;
    }
    return c;
  }

  // ---------- En famille : les autres joueurs de la carte, et la voix ----------
  let salon: Salon | null = null;
  let labels: HTMLElement;
  const parole = new Parole();
  let voisins = $state.raw<Voisin[]>([]);
  const presents = $derived(voisins.filter((v) => v.lien === 'ouvert'));
  let micro = $state(false);
  const noms = $derived(enumerer(presents.map((v) => v.name)));
  const connus = new Set<string>();
  const rates = new Set<string>();
  function onVoisins(l: Voisin[]) {
    for (const v of l) {
      if (v.lien === 'ouvert' && !connus.has(v.id)) {
        connus.add(v.id);
        showToast(`${v.name} est sur la carte !`);
      }
      if (v.lien === 'echec' && !rates.has(v.id)) {
        rates.add(v.id);
        showToast(`${v.name} est ici, mais vos réseaux bloquent la liaison. Essayez sur le même Wi-Fi.`, 6000);
      }
    }
    for (const v of voisins) if (connus.has(v.id) && !l.some((x) => x.id === v.id)) connus.delete(v.id), showToast(`${v.name} a quitté la carte`);
    voisins = l;
    if (!l.some((v) => v.lien === 'ouvert')) fermerMicro();
  }
  function reglerMicro(on: boolean) {
    micro = on;
    if (!salon) return;
    // Première fois : la question du navigateur interrompt l'appui, le micro reste donc ouvert ensuite.
    if (on && !salon.microAccorde) parole.garder();
    salon.parler(on).catch((e) => {
      parole.fermer();
      micro = false;
      showToast(messageMicro(e), 5000);
    });
  }
  function fermerMicro() {
    parole.fermer();
    if (micro) reglerMicro(false);
  }
  function ouvrirFamille() {
    if (!famille || typeof RTCPeerConnection === 'undefined') return undefined;
    const s = (salon = ouvrirSalon({ famille, bird: bird.id, decor: decor.id, onChange: onVoisins }));
    return {
      dejaLa: () => s.voisins().filter((v) => v.id < s.id).length,
      labels,
      autres: () => voisins.map((v) => ({ v, e: s.lire(v.id, performance.now()) })),
      ciel: () => {
        // Les identifiants commencent par l'heure d'arrivée : le premier arrivé donne l'heure et la météo.
        const chef = presents.reduce<Voisin | null>((a, v) => (!v.pause && v.id < (a?.id ?? s.id) ? v : a), null);
        return chef ? (s.lire(chef.id, performance.now())?.ciel ?? null) : null;
      },
      moi: (st: import('../game/flight').FlightState, flapping: boolean, ciel: import('../famille/etat').CielPartage) => s.moi({ s: st, flapping, ciel }),
      onDistance: (id: string, d: number) => s.volume(id, settings.audio.muted ? 0 : volumeVoix(d)),
    };
  }

  // ---------- Missions ----------
  const missions = $derived(missionsFor(decor.id));
  let missionStatus = $state<MissionStatus | null>(null);
  let missionId = $state<string | null>(null);
  let records = $state(loadRecords());
  let success = $state<{ time: number; record: boolean; best?: number; timed: boolean; unlocked?: string } | null>(null);
  // Les missions se choisissent dans le menu pause (rubrique Missions).
  function openMissions() {
    pauseTab = 'missions';
    setPaused(true);
  }
  function launchMission(id: string) {
    success = null;
    missionId = id;
    engine?.startMission(id);
    setPaused(false);
  }
  function stopMission() {
    engine?.stopMission();
    missionId = null;
    missionStatus = null;
    success = null;
  }
  function onMission(s: MissionStatus | null) {
    missionStatus = s;
    if (s?.phase === 'reussie' && !success) {
      const def = missions.find((m) => m.id === s.id);
      const before = unlockedBirds(records);
      const r = withSuccess(records, s.id, s.time, !!def?.timed);
      records = r.records;
      saveRecords(records);
      // Progression : cette mission débloque-t-elle un nouvel animal ?
      const fresh = def?.unlocks && !before.has(def.unlocks) && unlockedBirds(records).has(def.unlocks) ? def.unlocks : undefined;
      success = { time: s.time, record: r.record, best: records[s.id]?.best, timed: !!def?.timed, unlocked: fresh };
      if (settings.vibrate && coarse) navigator.vibrate?.([30, 60, 30]);
    }
  }

  function setPaused(p: boolean) {
    paused = p;
    salon?.pause(p);
    if (p) fermerMicro();
    ambiance?.setPaused(p);
    if (!p) {
      pauseTab = 'partie';
      engine?.setViewShift(0);
    }
    // Les commandes tactiles sont cachées pendant la pause : aucun doigt ne doit rester « appuyé ».
    if (p) {
      hub.releaseMouse();
      hub.setTouchLook([0, 0]);
      hub.setTouch(NEUTRAL);
      hub.setTouchFlap(false);
      hub.setTouchHover(false);
      hub.setTouchLand(false);
      hub.setTouchAct(false);
      hub.setTouchCall(false);
    }
    if (p) engine?.pause();
    else engine?.resume();
  }

  function calibrate() {
    const t = hub.lastTilt();
    if (t) oncalibrate?.(t);
  }

  // Réglages de caméra modifiés dans le menu : appliqués tout de suite (la scène reste visible derrière le menu).
  $effect(() => {
    engine?.setCamera(settings.camera);
  });
  $effect(() => {
    engine?.setSpeed(settings.speed);
  });
  $effect(() => {
    engine?.setMonde(settings.monde);
  });
  $effect(() => {
    engine?.setResolution(settings.resolution);
  });

  // Ambiance sonore de la carte (synthétisée, aucun fichier) : démarre avec la partie (geste « choisir l'animal »).
  let ambiance: Ambiance | null = null;
  $effect(() => {
    const m = settings.audio.muted ? 0 : 1;
    ambiance?.setVolumes(settings.audio.music * m, settings.audio.nature * m, settings.audio.effects * m);
  });

  onMount(() => {
    let alive = true;
    try {
      const vus = aideVue();
      if (!vus.includes(bird.id)) localStorage.setItem(AIDE_KEY, JSON.stringify([...vus, bird.id]));
    } catch {
      // Stockage indisponible : l'aide reviendra la prochaine fois, pas grave.
    }
    try {
      ambiance = startAmbiance(decor.id, settings.audio, { light: coarse });
    } catch (e) {
      console.warn('Ambiance sonore indisponible', e);
    }
    startEngine({
      famille: ouvrirFamille(),
      canvas,
      bird,
      decor,
      readControls,
      realistic,
      quality,
      detail: isPhone() || quality === 'bas' ? 'mobile' : 'pc',
      camera: settings.camera,
      speed: settings.speed,
      monde: settings.monde,
      resolution: settings.resolution,
      onSky: (sk) => ambiance?.setSky(sk.daylight, sk.rain),
      onMission,
      onSfx: (e) => ambiance?.sfx(e),
      onAim: (p) => (aim = p),
      onPrise: (h) => (prise = h),
      onHum: (l) => ambiance?.setHum(l),
      onCharge: (l) => {
        charge = l;
        ambiance?.setCharge?.(l);
      },
      onNotice: (t) => {
        showToast(t);
        if (settings.vibrate && coarse) navigator.vibrate?.([40, 40, 40]);
      },
      onUnderwater: (on) => {
        underwater = on;
        ambiance?.setUnderwater(on);
      },
      onFrame: (st, above) => {
        // L'affichage ne change qu'au dixième de mètre : pas de mise à jour de l'écran à chaque image.
        if (Math.round(above * 10) !== Math.round(altitude * 10)) altitude = above;
        if (st.mode === 'swim' && diveFrames < 600) diveFrames++;
        if (st.mode !== mode) mode = st.mode;
        if (!!st.anchor !== swinging) swinging = !!st.anchor && !st.grounded;
        else if (swinging && st.grounded) swinging = false;
      },
      onFps: (fps) => {
        // Trois mesures de suite sous 24 images/s en mode réaliste : on propose le mode standard.
        slowCount = quality !== 'bas' && fps < 24 ? slowCount + 1 : 0;
        if (slowCount >= 3) slow = true;
      },
    })
      .then((e) => {
        if (!alive) return e.dispose();
        engine = e;
        if (paused) e.pause();
        loading = false;
      })
      .catch((e) => {
        console.error(e);
        loading = false;
        error =
          decor.model && navigator.onLine
            ? 'La carte n’a pas pu se charger. Réessaie dans un instant.'
            : decor.model
              ? 'La carte n’est pas encore disponible hors connexion : ouvre-la une première fois avec le réseau.'
              : 'Impossible de démarrer la 3D sur cet appareil (WebGL indisponible).';
      });

    const stopPad = watchPadButtons(
      (b) => {
        // En pause, le menu gère lui-même la manette (↑↓, A, B, LB/RB…) ; ici, seulement Menu / pause.
        if (b === XBOX.MENU || padHas(settings.bindings, 'pause', b)) setPaused(!paused);
      },
      (c) => (padConnected = c),
    );

    const onKey = (e: KeyboardEvent) => {
      // Échap met toujours en pause (même si la touche de pause a été changée ou effacée). Souris capturée :
      // Échap la rend et met déjà en pause (pointerlockchange) ; on n'enlève pas la pause aussitôt.
      if (e.code === 'Escape' && paused && performance.now() - unlockedAt < 400) return;
      if (e.code === 'Escape' || keyHas(settings.bindings, 'pause', e.code)) setPaused(!paused);
    };
    // La souris capturée (vue libre) est rendue par Échap : le jeu se met en pause, comme dans les jeux sur PC.
    let wasLocked = false;
    let unlockedAt = -1e9;
    const onLock = () => {
      const now = document.pointerLockElement === canvas;
      if (wasLocked && !now) {
        unlockedAt = performance.now();
        if (!paused) setPaused(true);
      }
      wasLocked = now;
    };
    hub.setOptions({ lookElement: canvas });
    document.addEventListener('pointerlockchange', onLock);
    const onVis = () => {
      if (document.hidden) setPaused(true);
      ambiance?.setHidden(document.hidden);
    };
    const checkOrient = () => (portrait = coarse && innerHeight > innerWidth);
    checkOrient();
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', checkOrient);
    document.addEventListener('visibilitychange', onVis);

    return () => {
      alive = false;
      stopPad();
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerlockchange', onLock);
      window.removeEventListener('resize', checkOrient);
      document.removeEventListener('visibilitychange', onVis);
      hub.dispose();
      salon?.fermer();
      salon = null;
      ambiance?.dispose();
      ambiance = null;
      engine?.dispose();
      engine = null;
    };
  });

  function leave() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    onexit();
  }
  function leaveToMap() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    (onchangemap ?? onexit)();
  }
</script>

<div class="fly">
  <canvas bind:this={canvas}></canvas>
  <div class="compagnons" class:cache={paused || loading} bind:this={labels} aria-hidden="true"></div>
  {#if underwater}<div class="sous-eau" aria-hidden="true"></div>{/if}
  {#if aim && !paused && !loading}<div class="viseur" aria-hidden="true" style:left="{aim.x * 100}%" style:top="{aim.y * 100}%"></div>{/if}

  {#if error}
    <div class="overlay">
      <div class="fc-card stack center">
        <p class="fc-error">{error}</p>
        <button class="fc-btn fc-btn-primary fc-btn-block" onclick={leave}>Retour</button>
      </div>
    </div>
  {:else}
    <div class="hud">
      <button class="round" aria-label="Pause" onclick={() => setPaused(true)}><Icon nom="pause" taille="22px" /></button>
      {#if missions.length}
        <button class="round" aria-label="Missions" onclick={openMissions}><Icon nom="cible" taille="22px" /></button>
      {/if}
      <span class="pill">{bird.name} · {altText} m</span>
    </div>

    {#if presents.length && !paused && !loading && !success}
      <p class="voix" class:ouvert={micro} role="status">
        <Icon nom="micro" />
        {#if !coarse || padConnected}<kbd>{keyFor('call')}</kbd>{/if}
        {micro ? `${noms} t’entend${presents.length > 1 ? 'ent' : ''}` : `Parler à ${noms}`}
      </p>
    {/if}

    {#if charge > 0 && !paused && !(coarse && !padConnected)}
      <div class="jauge" class:pret={charge > 0.97} role="status" aria-label="Saut chargé : {Math.round(charge * 100)} %">
        <svg viewBox="0 0 100 100" width="64" height="64" aria-hidden="true">
          <circle class="fond" cx="50" cy="50" r="42" />
          <circle class="plein" cx="50" cy="50" r="42" pathLength="100" stroke-dasharray="{charge * 100} 100" />
        </svg>
        <span><Icon nom="saut" taille="26px" /></span>
        <em>Saut chargé</em>
      </div>
    {/if}

    {#if missionStatus && !success && !paused}
      <div class="mission" role="status">
        <div class="mission-row">
          <strong class="m-titre"><Icon nom="cible" /> {missionStatus.title}</strong>
          <button class="mini" aria-label="Arrêter la mission" onclick={stopMission}><Icon nom="fermer" /></button>
        </div>
        <span>{missionStatus.progress}</span>
        {#if missionStatus.message}<span class="mission-msg">{missionStatus.message}</span>{/if}
      </div>
    {/if}

    {#if missionStatus?.arrow && !success && !paused}
      <div class="indice" role="status" aria-label="Indice : direction de la cible, à {Math.round(missionStatus.arrow.dist)} mètres">
        <svg viewBox="0 0 40 40" width="44" height="44" aria-hidden="true" style:transform="rotate({missionStatus.arrow.angle}rad)">
          <circle cx="20" cy="20" r="19" fill="rgba(255,247,234,0.88)" />
          <path d="M20 6 L30 26 L20 21 L10 26 Z" fill="#ffb648" stroke="#2c3150" stroke-width="1.6" stroke-linejoin="round" />
        </svg>
        <span>Indice · {Math.round(missionStatus.arrow.dist)} m</span>
      </div>
    {/if}

    {#if success && missionStatus && !paused}
      <div class="overlay ev-fondu">
        <div class="fc-card stack center menu reussite">
          <span class="eclat" aria-hidden="true"><Icon nom="etincelle" taille="40px" /></span>
          <h2>Mission réussie !</h2>
          <p><strong>{missionStatus.title}</strong></p>
          {#if success.unlocked}
            {@const nb = birdById(success.unlocked)}
            <div class="unlock">
              <img src={apercu('oiseau', nb.id)} alt="" width="120" height="90" />
              <p><Icon nom="deverrou" /> Nouvel animal débloqué : <strong>{nb.name}</strong> !</p>
              <p class="fc-muted small">Choisis-le au prochain départ (« Changer d'oiseau ou de carte »).</p>
            </div>
          {/if}
          {#if success.timed}
            <p>Temps : <strong>{formatTime(success.time)}</strong>{success.record ? ' — nouveau record !' : ''}</p>
            {#if !success.record && success.best}<p class="fc-muted small">Record : {formatTime(success.best)}</p>{/if}
          {/if}
          <button class="fc-btn fc-btn-primary fc-btn-block" onclick={() => missionId && launchMission(missionId)}>Rejouer</button>
          <button class="fc-btn fc-btn-block" onclick={() => (stopMission(), openMissions())}>Autres missions</button>
          <button class="fc-btn fc-btn-block" onclick={stopMission}>Continuer à voler</button>
        </div>
      </div>
    {/if}


    {#if loading}
      <!-- Chargement illustré : l'image de l'écran titre, le nom de la carte et une barre qui avance. -->
      <div class="chargement">
        <img class="ch-fond" src={decor.charte ? assetUrl('apercus/titre-maison.webp') : apercu('decor', decor.id)} alt="" />
        <div class="ch-carte ev-fondu">
          <p class="ch-titre">{decor.name}</p>
          <p class="loading">{decor.model ? 'Le quartier se prépare…' : realistic ? 'Préparation du décor réaliste…' : bird.climber ? "L'araignée arrive…" : bird.human ? `${bird.name} arrive…` : bird.walker ? 'Le chat arrive…' : 'Préparation du vol…'}</p>
          <div class="ch-barre" role="progressbar" aria-label="Chargement"><span></span></div>
        </div>
      </div>
    {/if}

    {#if coarse && !paused}
      <TouchControls
        invertY={settings.invertY}
        canHover={!!bird.canHover || bird.swimmer === 'poisson'}
        walker={!!bird.walker}
        human={!!bird.human}
        climber={!!bird.climber}
        onlook={(v) => hub.setTouchLook(v)}
        perched={mode === 'perched'}
        {charge}
        {grab}
        {cry}
        parler={presents.length ? (micro ? 'ouvert' : 'ferme') : null}
        onact={(on) => hub.setTouchAct(on)}
        oncall={(on) => hub.setTouchCall(on)}
        onstick={(c) => hub.setTouch(c)}
        onflap={(on) => hub.setTouchFlap(on)}
        onhover={(on) => hub.setTouchHover(on)}
        onland={(on) => hub.setTouchLand(on)}
      />
    {/if}

    {#if slow && !paused}
      <div class="slow">
        <span>Ça rame un peu ?</span>
        <button class="fc-btn" onclick={() => onstandard?.()}>{quality === 'max' ? 'Qualité normale' : 'Qualité basse'}</button>
        <button class="fc-btn" aria-label="Fermer" onclick={() => ((slow = false), (slowCount = -1000))}><Icon nom="fermer" /></button>
      </div>
    {/if}

    {#if priseText && !paused && !loading && !success}
      <p class="prise" class:avec-aide={!!(hint || toast)} role="status">
        {#if !coarse || padConnected}<kbd>{keyFor('act')}</kbd>{/if}
        {priseText}
      </p>
    {/if}

    {#if (hint || toast) && !paused && !loading && !success}
      <p class="mode-hint" role="status">{toast || hint}</p>
    {/if}

    {#if portrait && !paused}
      <p class="rotate">Tourne ton téléphone à l'horizontale pour mieux voler</p>
    {/if}

    {#if paused && !loading}
      <PauseMenu
        {bird}
        {decor}
        {settings}
        initialTab={pauseTab}
        {coarse}
        {padConnected}
        famille={!!famille}
        {baseFov}
        {missions}
        {records}
        {missionId}
        missionTitle={missionStatus?.title}
        missionProgress={missionStatus?.progress}
        onresume={() => setPaused(false)}
        onrespawn={() => (engine?.respawn(), setPaused(false))}
        onchangeanimal={leave}
        onchangemap={leaveToMap}
        onlaunch={launchMission}
        onstopmission={stopMission}
        onhelp={revoirAide}
        oncalibrate={calibrate}
        onpatch={(p) => onpatch?.(p)}
        onbindings={(b) => onbindings?.(b)}
        oncamera={(c) => oncamera?.(c)}
        onaudio={(a) => onaudio?.(a)}
        onspeed={(v) => onspeed?.(v)}
        onmonde={(m) => onmonde?.(m)}
        onresolution={(r) => onresolution?.(r)}
        onpanel={(w) => engine?.setViewShift(w / 2)}
      />
    {/if}
  {/if}
</div>

<style>
  .fly {
    position: fixed;
    inset: 0;
    background: #000;
    overflow: hidden;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .compagnons {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .compagnons.cache {
    visibility: hidden;
    opacity: 0;
  }
  .compagnons :global(.compagnon) {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.15rem 0.6rem;
    color: var(--ev-encre);
    white-space: nowrap;
    font-size: 0.85rem;
    background: rgba(255, 247, 234, 0.8);
    border-radius: 999px;
    box-shadow: 0 2px 8px rgba(44, 49, 80, 0.25);
    will-change: transform;
  }
  .compagnons :global(.compagnon.parle) {
    background: var(--ev-accent);
    box-shadow: 0 0 0 4px rgba(255, 182, 72, 0.45);
  }
  .compagnons :global(.dist:empty),
  .compagnons :global(.fleche) {
    display: none;
  }
  .compagnons :global(.bord .fleche) {
    display: block;
    border: 6px solid transparent;
    border-left: 10px solid var(--ev-encre);
    border-right-width: 0;
  }
  .voix {
    position: absolute;
    top: calc(max(0.6rem, env(safe-area-inset-top)) + 3.5rem);
    left: max(0.6rem, env(safe-area-inset-left));
    display: flex;
    align-items: center;
    gap: 0.4rem;
    max-width: 42vw;
    margin: 0;
    padding: 0.3rem 0.8rem 0.3rem 0.55rem;
    color: var(--ev-encre);
    font-size: 0.9rem;
    font-weight: 700;
    background: rgba(255, 247, 234, 0.72);
    border-radius: 999px;
    box-shadow: 0 4px 14px rgba(44, 49, 80, 0.15);
    pointer-events: none;
  }
  .voix.ouvert {
    background: var(--ev-accent);
  }
  .voix kbd {
    padding: 0.05rem 0.5rem;
    font: inherit;
    color: var(--ev-creme);
    background: var(--ev-encre);
    border-radius: 6px;
  }
  .viseur {
    position: absolute;
    width: 22px;
    height: 22px;
    margin: -11px 0 0 -11px;
    border: 2px solid rgba(255, 255, 255, 0.85);
    border-radius: 50%;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.35);
    pointer-events: none;
  }
  .viseur::after {
    content: '';
    position: absolute;
    left: 8px;
    top: 8px;
    width: 2px;
    height: 2px;
    border-radius: 50%;
    background: #fff;
  }
  canvas {
    width: 100%;
    height: 100%;
    display: block;
  }
  .sous-eau {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: radial-gradient(ellipse at 50% 20%, rgba(120, 220, 230, 0.12), rgba(5, 40, 60, 0.35) 75%);
    mix-blend-mode: multiply;
  }
  .mission {
    /* En haut à droite : ne recouvre plus le nom de l'animal et l'altitude (en haut à gauche). */
    position: absolute;
    top: max(0.6rem, env(safe-area-inset-top));
    right: max(0.6rem, env(safe-area-inset-right));
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
    align-items: flex-end;
    padding: 0.45rem 0.85rem;
    border-radius: 16px;
    background: rgba(255, 247, 234, 0.9);
    color: var(--ev-encre);
    box-shadow: 0 6px 18px rgba(44, 49, 80, 0.2);
    font-size: 0.95rem;
    max-width: min(46vw, 24rem);
    animation: ev-fondu 0.3s ease both;
    text-align: right;
    pointer-events: auto;
    z-index: 3;
  }
  .unlock {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
    padding: 0.6rem;
    border-radius: var(--fc-radius);
    background: color-mix(in srgb, var(--fc-primary) 14%, transparent);
  }
  .unlock p {
    margin: 0;
  }
  .indice {
    position: absolute;
    top: calc(max(0.6rem, env(safe-area-inset-top)) + 3.6rem);
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15rem;
    color: #fff;
    font-size: 0.85rem;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.7);
    pointer-events: none;
  }
  .indice svg {
    transition: transform 0.15s linear;
  }
  .mission-row {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    justify-content: space-between;
    width: 100%;
  }
  .mission-msg {
    color: #b3640a;
    font-weight: 700;
    animation: ev-fondu 0.3s ease both;
  }
  .m-titre {
    display: inline-flex;
    align-items: center;
    gap: 0.3rem;
    font-family: var(--ev-titre);
    font-weight: 600;
  }
  .m-titre :global(.ev-icone) {
    color: var(--ev-accent-fort);
  }
  .mini {
    display: grid;
    place-items: center;
    min-width: 32px;
    min-height: 32px;
    border-radius: 50%;
    border: none;
    background: rgba(74, 78, 134, 0.12);
    color: var(--ev-encre);
  }
  .reussite h2 {
    margin: 0;
    font-size: 1.7rem;
  }
  .eclat {
    display: grid;
    place-items: center;
    width: 64px;
    height: 64px;
    margin: -0.2rem auto 0;
    border-radius: 50%;
    color: var(--ev-encre);
    background: radial-gradient(circle, #ffd58a, var(--ev-accent));
    box-shadow: 0 0 0 8px rgba(255, 182, 72, 0.25);
    animation: eclat 1.2s ease-out both;
  }
  @keyframes eclat {
    0% {
      transform: scale(0.3) rotate(-40deg);
      opacity: 0;
    }
    60% {
      transform: scale(1.15) rotate(8deg);
      opacity: 1;
    }
    100% {
      transform: scale(1) rotate(0);
    }
  }
  .jauge {
    position: absolute;
    left: 50%;
    bottom: calc(max(1rem, env(safe-area-inset-bottom)) + 4.5rem);
    transform: translateX(-50%);
    display: grid;
    justify-items: center;
    gap: 0.2rem;
    pointer-events: none;
    color: var(--ev-encre);
  }
  .jauge svg {
    transform: rotate(-90deg);
    filter: drop-shadow(0 3px 8px rgba(44, 49, 80, 0.25));
  }
  .jauge .fond {
    fill: rgba(255, 247, 234, 0.85);
    stroke: rgba(44, 49, 80, 0.12);
    stroke-width: 8;
  }
  .jauge .plein {
    fill: none;
    stroke: #ffb648;
    stroke-width: 8;
    stroke-linecap: round;
  }
  .jauge.pret .plein {
    stroke: #ff9a3c;
    animation: ev-pulse 0.35s ease-in-out infinite alternate;
  }
  .jauge span {
    position: absolute;
    top: 19px;
    display: grid;
    place-items: center;
  }
  .jauge em {
    font-style: normal;
    font: 700 0.8rem/1 var(--ev-titre, inherit);
    padding: 0.25rem 0.6rem;
    border-radius: 999px;
    background: rgba(255, 247, 234, 0.85);
  }
  @keyframes ev-pulse {
    from {
      opacity: 0.7;
    }
    to {
      opacity: 1;
    }
  }
  .hud {
    position: absolute;
    top: max(0.6rem, env(safe-area-inset-top));
    left: max(0.6rem, env(safe-area-inset-left));
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  .round {
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    border: none;
    color: var(--ev-encre);
    background: rgba(255, 247, 234, 0.82);
    box-shadow: 0 4px 14px rgba(44, 49, 80, 0.22);
    cursor: pointer;
  }
  .pill {
    max-width: 42vw;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    padding: 0.35rem 0.85rem;
    color: var(--ev-encre);
    background: rgba(255, 247, 234, 0.72);
    border-radius: 999px;
    font-size: 0.9rem;
    font-weight: 700;
    box-shadow: 0 4px 14px rgba(44, 49, 80, 0.15);
  }
  .rotate {
    position: absolute;
    top: 4.2rem;
    left: 50%;
    transform: translateX(-50%);
    margin: 0;
    padding: 0.5rem 0.9rem;
    color: #fff;
    background: rgba(0, 0, 0, 0.45);
    border-radius: 12px;
    text-align: center;
    pointer-events: none;
  }
  .overlay {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 1rem;
    background: rgba(44, 49, 80, 0.42);
  }
  .chargement {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    overflow: hidden;
    background: #3b3f6e;
  }
  .ch-fond {
    position: absolute;
    inset: -4%;
    width: 108%;
    height: 108%;
    object-fit: cover;
    filter: blur(3px) saturate(1.05);
    opacity: 0.9;
  }
  .ch-carte {
    position: relative;
    width: min(360px, 86vw);
    padding: 1.1rem 1.4rem 1.3rem;
    border-radius: 22px;
    text-align: center;
    color: var(--ev-encre);
    background: rgba(255, 247, 234, 0.9);
    box-shadow: 0 14px 40px rgba(44, 49, 80, 0.3);
  }
  .ch-titre {
    margin: 0;
    font: 600 1.6rem var(--ev-titre);
  }
  .ch-barre {
    height: 10px;
    margin-top: 0.8rem;
    border-radius: 999px;
    overflow: hidden;
    background: rgba(74, 78, 134, 0.14);
  }
  .ch-barre span {
    display: block;
    height: 100%;
    width: 0;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--ev-accent), #ffd58a);
    animation: avance 9s cubic-bezier(0.1, 0.7, 0.2, 1) forwards;
  }
  @keyframes avance {
    to {
      width: 92%;
    }
  }
  .menu {
    width: min(360px, 100%);
  }
  .slow {
    position: absolute;
    top: max(0.6rem, env(safe-area-inset-top));
    right: max(0.6rem, env(safe-area-inset-right));
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.35rem 0.5rem 0.35rem 0.9rem;
    color: var(--ev-encre);
    background: rgba(255, 247, 234, 0.9);
    border-radius: 16px;
    box-shadow: 0 6px 18px rgba(44, 49, 80, 0.2);
  }
  .slow .fc-btn {
    min-height: 44px;
  }
  .prise {
    position: absolute;
    left: 50%;
    bottom: max(1.2rem, env(safe-area-inset-bottom));
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin: 0;
    padding: 0.4rem 0.9rem;
    color: var(--ev-encre);
    background: rgba(255, 182, 72, 0.92);
    border-radius: 999px;
    font-weight: 700;
    white-space: nowrap;
    pointer-events: none;
  }
  .prise.avec-aide {
    bottom: calc(max(1.2rem, env(safe-area-inset-bottom)) + 5.6rem);
  }
  .prise kbd {
    padding: 0.05rem 0.5rem;
    font: inherit;
    color: var(--ev-creme);
    background: var(--ev-encre);
    border-radius: 6px;
  }
  .mode-hint {
    position: absolute;
    left: 50%;
    bottom: max(1.2rem, env(safe-area-inset-bottom));
    /* `translate` et pas `transform` : l'animation ev-fondu remplace `transform` et décalait la bulle à droite. */
    translate: -50% 0;
    max-width: min(90vw, 640px);
    margin: 0;
    padding: 0.45rem 1rem;
    color: var(--ev-encre);
    text-align: center;
    background: rgba(255, 247, 234, 0.82);
    border-radius: 999px;
    font-weight: 600;
    box-shadow: 0 4px 14px rgba(44, 49, 80, 0.18);
    pointer-events: none;
    animation: ev-fondu 0.35s ease both;
  }
  .loading {
    margin: 0.2rem 0 0;
    color: var(--fc-muted);
    font-size: 1rem;
    font-weight: 600;
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
</style>
