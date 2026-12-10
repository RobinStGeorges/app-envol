<script lang="ts">
  // Écran de vol : plein écran, canvas 3D, commandes tactiles, pause.
  import { onMount } from 'svelte';
  import { birdById, type BirdSpec, type DecorSpec } from './catalog';
  import { apercu } from './gridNav';
  import { unlockedBirds } from './missionList';
  import type { Settings } from './settings';
  import { XBOX, keyHas, padHas, type Bindings, type Controls } from './controls';
  import KeyBindings from './KeyBindings.svelte';
  import { createInputHub } from './inputHub';
  import { watchPadButtons } from './padMenu';
  import TouchControls from './TouchControls.svelte';
  import { useRealistic } from './settings';
  import { keyLabel, padLabel } from './keyLabels';
  import type { FlightMode } from '../game/flight';
  import { isPhone } from './device';
  import { cameraFor, startEngine, type Engine } from '../game/engine';
  import type { AudioSettings, CameraSettings, MondeSettings, Resolution, SpeedSettings } from './settings';
  import { startAmbiance, type Ambiance } from '../game/ambiance';
  import { canPlay, missionsFor, NEED_LABEL, type MissionStatus } from '../game/missions';
  import { formatTime, loadRecords, saveRecords, withSuccess } from './missions';

  let {
    bird,
    decor,
    settings,
    onexit,
    oncalibrate,
    onstandard,
    onbindings,
    oncamera,
    onaudio,
    onmonde,
    onspeed,
    onresolution,
  }: {
    bird: BirdSpec;
    decor: DecorSpec;
    settings: Settings;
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
  } = $props();
  // svelte-ignore state_referenced_locally
  const baseFov = cameraFor(bird.wingspan).fov;

  /** Écran affiché pendant la pause : menu principal ou association des touches. */
  let menu = $state<'pause' | 'touches'>('pause');

  // svelte-ignore state_referenced_locally
  const realistic = useRealistic(settings, isPhone());
  let slow = $state(false);
  let mode = $state<FlightMode>('fly');
  let toast = $state('');
  let toastTimer = 0;
  function showToast(t: string) {
    toast = t;
    clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => (toast = ''), 2200);
  }
  // Nom de la touche (ou du bouton) associé à une action, pour les aides à l'écran.
  const keyFor = (a: 'up' | 'down' | 'flap' | 'land' | 'hover') => {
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
          ? 'Glisse pour marcher, même sur les murs · 🕸️ tirer le fil vers où tu regardes · 🐾 sauter'
          : `${keyFor('up')} marcher (murs, plafond…) · ${keyFor('hover')} courir · clic droit ou ${keyFor('land')} tirer le fil · ${keyFor('flap')} sauter`
        : '';
    }
    if (bird.walker) return walkHint ? (coarse && !padConnected ? 'Glisse pour marcher · 🏃 marche/course · 🐾 sauter' : `${keyFor('up')} marcher · ${keyFor('hover')} courir · ${keyFor('flap')} sauter`) : '';
    if (coarse && !padConnected) {
      if (mode === 'perched') return 'Posé · glisse vers le haut pour sautiller · 🪽 ou ⬆️ pour repartir';
      if (mode === 'hover') return 'Sur place · haut/bas pour monter ou descendre · gauche/droite pour pivoter';
      return mode === 'landing' ? 'Atterrissage…' : '';
    }
    if (mode === 'perched') return `Posé · ${keyFor('up')} sautiller · ${keyFor('flap')} ou ${keyFor('land')} pour repartir`;
    if (mode === 'hover') return `Sur place · ${keyFor('up')} / ${keyFor('down')} monter ou descendre · relâcher ${keyFor('hover')} pour repartir`;
    if (mode === 'landing') return 'Atterrissage…';
    return '';
  });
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
  let loading = $state(true);
  const altText = $derived(
    altitude < 0
      ? `profondeur ${(-altitude).toFixed(1).replace('.', ',')}`
      : altitude < 10
        ? altitude.toFixed(1).replace('.', ',')
        : String(Math.round(altitude)),
  );
  let underwater = $state(false);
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
    return c;
  }

  // ---------- Missions ----------
  const missions = $derived(missionsFor(decor.id));
  let missionPanel = $state(false);
  let missionStatus = $state<MissionStatus | null>(null);
  let missionId = $state<string | null>(null);
  let records = $state(loadRecords());
  let success = $state<{ time: number; record: boolean; best?: number; timed: boolean; unlocked?: string } | null>(null);
  function openMissions() {
    missionPanel = true;
    engine?.pause();
    ambiance?.setPaused(true);
  }
  function closeMissions() {
    missionPanel = false;
    if (!paused) {
      engine?.resume();
      ambiance?.setPaused(false);
    }
  }
  function launchMission(id: string) {
    success = null;
    missionId = id;
    engine?.startMission(id);
    paused = false;
    menu = 'pause';
    closeMissions();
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
    ambiance?.setPaused(p);
    if (!p) menu = 'pause';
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
    ambiance?.setVolumes(settings.audio.music, settings.audio.nature, settings.audio.effects);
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
      ambiance = startAmbiance(decor.id, settings.audio);
    } catch (e) {
      console.warn('Ambiance sonore indisponible', e);
    }
    startEngine({
      canvas,
      bird,
      decor,
      readControls,
      realistic,
      detail: isPhone() ? 'mobile' : 'pc',
      camera: settings.camera,
      speed: settings.speed,
      monde: settings.monde,
      resolution: settings.resolution,
      onSky: (sk) => ambiance?.setSky(sk.daylight, sk.rain),
      onMission,
      onSfx: (e) => ambiance?.sfx(e),
      onHum: (l) => ambiance?.setHum(l),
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
        slowCount = realistic && fps < 24 ? slowCount + 1 : 0;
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
        if (menu === 'touches') return; // le sous-menu gère lui-même la manette
        if (b === XBOX.MENU || padHas(settings.bindings, 'pause', b)) setPaused(!paused);
        else if (paused && (b === XBOX.A || b === XBOX.B)) setPaused(false);
        else if (paused && b === XBOX.Y) leave();
        else if (paused && b === XBOX.X) menu = 'touches';
      },
      (c) => (padConnected = c),
    );

    const onKey = (e: KeyboardEvent) => {
      if (menu === 'touches') return;
      // Échap met toujours en pause (même si la touche de pause a été changée ou effacée).
      if (e.code === 'Escape' || keyHas(settings.bindings, 'pause', e.code)) setPaused(!paused);
    };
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
      window.removeEventListener('resize', checkOrient);
      document.removeEventListener('visibilitychange', onVis);
      hub.dispose();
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
</script>

<div class="fly">
  <canvas bind:this={canvas}></canvas>
  {#if underwater}<div class="sous-eau" aria-hidden="true"></div>{/if}

  {#if error}
    <div class="overlay">
      <div class="fc-card stack center">
        <p class="fc-error">{error}</p>
        <button class="fc-btn fc-btn-primary fc-btn-block" onclick={leave}>Retour</button>
      </div>
    </div>
  {:else}
    <div class="hud">
      <button class="round" aria-label="Pause" onclick={() => setPaused(true)}>⏸</button>
      {#if missions.length}
        <button class="round" aria-label="Missions" onclick={openMissions}>🎯</button>
      {/if}
      <span class="pill">{bird.name} · {altText} m</span>
    </div>

    {#if missionStatus && !success && !paused && !missionPanel}
      <div class="mission" role="status">
        <div class="mission-row">
          <strong>🎯 {missionStatus.title}</strong>
          <button class="mini" aria-label="Arrêter la mission" onclick={stopMission}>✕</button>
        </div>
        <span>{missionStatus.progress}</span>
        {#if missionStatus.message}<span class="mission-msg">{missionStatus.message}</span>{/if}
      </div>
    {/if}

    {#if missionStatus?.arrow && !success && !paused && !missionPanel}
      <div class="indice" role="status" aria-label="Indice : direction de la cible, à {Math.round(missionStatus.arrow.dist)} mètres">
        <svg viewBox="0 0 40 40" width="44" height="44" aria-hidden="true" style:transform="rotate({missionStatus.arrow.angle}rad)">
          <circle cx="20" cy="20" r="19" fill="rgba(0,0,0,0.45)" />
          <path d="M20 6 L30 26 L20 21 L10 26 Z" fill="#ffd34a" stroke="#fff" stroke-width="1.5" stroke-linejoin="round" />
        </svg>
        <span>Indice · {Math.round(missionStatus.arrow.dist)} m</span>
      </div>
    {/if}

    {#if success && missionStatus && !paused && !missionPanel}
      <div class="overlay">
        <div class="fc-card stack center menu">
          <h2>🎉 Mission réussie !</h2>
          <p><strong>{missionStatus.title}</strong></p>
          {#if success.unlocked}
            {@const nb = birdById(success.unlocked)}
            <div class="unlock">
              <img src={apercu('oiseau', nb.id)} alt="" width="120" height="90" />
              <p>🔓 Nouvel animal débloqué : <strong>{nb.name}</strong> !</p>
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

    {#if missionPanel}
      <div class="overlay">
        <div class="fc-card stack menu missions">
          <h2>🎯 Missions · {decor.name}</h2>
          {#each missions as m (m.id)}
            {@const ok = canPlay(m, bird)}
            {@const rec = records[m.id]}
            <div class="mission-item" class:done={rec?.done}>
              <div class="mission-row">
                <strong>{rec?.done ? '✅' : '⬜'} {m.title}</strong>
                {#if rec?.best}<span class="fc-muted small">record {formatTime(rec.best)}</span>{/if}
              </div>
              <p class="small">{m.goal}</p>
              {#if ok}
                <button class="fc-btn fc-btn-primary" onclick={() => launchMission(m.id)}>{missionId === m.id ? 'Recommencer' : 'Lancer'}</button>
              {:else}
                <p class="fc-muted small">Avec {NEED_LABEL[m.need]} seulement.</p>
              {/if}
            </div>
          {/each}
          {#if missionId}
            <button class="fc-btn fc-btn-block" onclick={() => (stopMission(), closeMissions())}>Arrêter la mission en cours</button>
          {/if}
          <button class="fc-btn fc-btn-block" onclick={closeMissions}>Fermer</button>
        </div>
      </div>
    {/if}

    {#if loading}
      <div class="overlay"><p class="loading">{decor.model ? 'Chargement de la maison…' : realistic ? 'Préparation du décor réaliste…' : bird.climber ? "L'araignée arrive…" : bird.walker ? 'Le chat arrive…' : 'Préparation du vol…'}</p></div>
    {/if}

    {#if coarse}
      <TouchControls
        invertY={settings.invertY}
        canHover={!!bird.canHover || bird.swimmer === 'poisson'}
        walker={!!bird.walker}
        climber={!!bird.climber}
        perched={mode === 'perched'}
        onstick={(c) => hub.setTouch(c)}
        onflap={(on) => hub.setTouchFlap(on)}
        onhover={(on) => hub.setTouchHover(on)}
        onland={(on) => hub.setTouchLand(on)}
      />
    {/if}

    {#if slow && !paused}
      <div class="slow">
        <span>Ça rame un peu ?</span>
        <button class="fc-btn" onclick={() => onstandard?.()}>Graphismes standard</button>
        <button class="fc-btn" aria-label="Fermer" onclick={() => ((slow = false), (slowCount = -1000))}>✕</button>
      </div>
    {/if}

    {#if (hint || toast) && !paused && !loading && !missionPanel && !success}
      <p class="mode-hint" role="status">{toast || hint}</p>
    {/if}

    {#if portrait && !paused}
      <p class="rotate">Tourne ton téléphone à l'horizontale pour mieux voler</p>
    {/if}

    {#if paused && menu === 'touches'}
      <div class="overlay">
        <KeyBindings
          bindings={settings.bindings}
          {padConnected}
          onchange={(b) => onbindings?.(b)}
          onback={() => (menu = 'pause')}
          camera={settings.camera}
          {baseFov}
          oncamera={(c) => oncamera?.(c)}
          audio={settings.audio}
          onaudio={(a) => onaudio?.(a)}
          speed={settings.speed}
          onspeed={(v) => onspeed?.(v)}
          baseSpeed={bird.speed}
          walker={!!bird.walker}
          keys={!coarse || padConnected}
          monde={settings.monde}
          onmonde={(m) => onmonde?.(m)}
          resolution={settings.resolution}
          onresolution={(r) => onresolution?.(r)}
        />
      </div>
    {:else if paused}
      <div class="overlay">
        <div class="fc-card stack center menu">
          <h2>Pause</h2>
          <button class="fc-btn fc-btn-primary fc-btn-block" onclick={() => setPaused(false)}>Reprendre</button>
          {#if settings.tilt}
            <button class="fc-btn fc-btn-block" onclick={calibrate}>Recalibrer l'inclinaison</button>
            <p class="fc-muted small">Tiens le téléphone comme pour voler tout droit, puis appuie.</p>
          {/if}
          {#if missions.length}
            <button class="fc-btn fc-btn-block" onclick={() => ((paused = false), openMissions())}>🎯 Missions ({missions.filter((m) => records[m.id]?.done).length}/{missions.length})</button>
          {/if}
          <button class="fc-btn fc-btn-block" onclick={revoirAide}>❓ Revoir l'aide des commandes</button>
          <button class="fc-btn fc-btn-block" onclick={() => (menu = 'touches')}>⚙️ Paramètres (vitesse, caméra, son{!coarse || padConnected ? ', touches' : ''})</button>
          <button class="fc-btn fc-btn-block" onclick={leave}>Changer d'oiseau ou de carte</button>
          {#if padConnected}
            <p class="fc-muted small">Manette : A reprendre · X paramètres · Y quitter</p>
          {/if}
        </div>
      </div>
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
    padding: 0.4rem 0.8rem;
    border-radius: 14px;
    background: rgba(0, 0, 0, 0.55);
    color: #fff;
    font-size: 0.95rem;
    max-width: min(46vw, 24rem);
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
    color: #ffd34a;
    font-weight: 600;
  }
  .mini {
    min-width: 32px;
    min-height: 32px;
    border-radius: 50%;
    border: none;
    background: rgba(255, 255, 255, 0.2);
    color: #fff;
    font-size: 0.9rem;
  }
  .missions {
    max-height: 85vh;
    overflow-y: auto;
    text-align: left;
  }
  .mission-item {
    border-top: 1px solid var(--fc-border);
    padding: 0.6rem 0;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .mission-item p {
    margin: 0;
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
    width: 48px;
    height: 48px;
    font-size: 1.3rem;
    border-radius: 50%;
    border: none;
    color: #fff;
    background: rgba(0, 0, 0, 0.35);
  }
  .pill {
    max-width: 42vw;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    padding: 0.35rem 0.8rem;
    color: #fff;
    background: rgba(0, 0, 0, 0.35);
    border-radius: 999px;
    font-size: 0.95rem;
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
    background: rgba(0, 0, 0, 0.45);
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
    color: #fff;
    background: rgba(0, 0, 0, 0.45);
    border-radius: 14px;
  }
  .slow .fc-btn {
    min-height: 44px;
  }
  .mode-hint {
    position: absolute;
    left: 50%;
    bottom: max(1.2rem, env(safe-area-inset-bottom));
    transform: translateX(-50%);
    max-width: min(90vw, 640px);
    margin: 0;
    padding: 0.45rem 0.9rem;
    color: #fff;
    text-align: center;
    background: rgba(0, 0, 0, 0.45);
    border-radius: 12px;
    pointer-events: none;
  }
  .loading {
    color: #fff;
    font-size: 1.1rem;
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
</style>
