<script lang="ts">
  // Écran de vol : plein écran, canvas 3D, commandes tactiles, pause.
  import { onMount } from 'svelte';
  import type { BirdSpec, DecorSpec } from './catalog';
  import type { Settings } from './settings';
  import { XBOX, type Controls } from './controls';
  import { createInputHub } from './inputHub';
  import { watchPadButtons } from './padMenu';
  import TouchControls from './TouchControls.svelte';
  import { useRealistic } from './settings';
  import { isPhone } from './device';
  import { startEngine, type Engine } from '../game/engine';

  let {
    bird,
    decor,
    settings,
    onexit,
    oncalibrate,
    onstandard,
  }: {
    bird: BirdSpec;
    decor: DecorSpec;
    settings: Settings;
    onexit: () => void;
    oncalibrate?: (neutral: { beta: number; gamma: number }) => void;
    /** Repasser en graphismes standard (proposé si le PC n'arrive pas à suivre). */
    onstandard?: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally
  const realistic = useRealistic(settings, isPhone());
  let slow = $state(false);
  let slowCount = 0;

  let canvas: HTMLCanvasElement;
  let engine: Engine | null = null;
  let error = $state('');
  let paused = $state(false);
  let altitude = $state(0);
  let loading = $state(true);
  const altText = $derived(altitude < 10 ? altitude.toFixed(1).replace('.', ',') : String(Math.round(altitude)));
  let padConnected = $state(false);
  let portrait = $state(false);
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;

  // svelte-ignore state_referenced_locally
  const hub = createInputHub({ invertY: settings.invertY, tilt: settings.tilt, tiltNeutral: settings.tiltNeutral });
  $effect(() => hub.setOptions({ invertY: settings.invertY, tilt: settings.tilt, tiltNeutral: settings.tiltNeutral }));

  let lastFlap = false;
  function readControls(): Controls {
    const c = hub.read();
    if (c.flap && !lastFlap && settings.vibrate && coarse) navigator.vibrate?.(12);
    lastFlap = c.flap;
    return c;
  }

  function setPaused(p: boolean) {
    paused = p;
    if (p) engine?.pause();
    else engine?.resume();
  }

  function calibrate() {
    const t = hub.lastTilt();
    if (t) oncalibrate?.(t);
  }

  onMount(() => {
    let alive = true;
    startEngine({
      canvas,
      bird,
      decor,
      readControls,
      realistic,
      onFrame: (_s, above) => (altitude = above),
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
        if (b === XBOX.MENU || b === XBOX.VIEW) setPaused(!paused);
        else if (paused && (b === XBOX.A || b === XBOX.B)) setPaused(false);
        else if (paused && b === XBOX.Y) leave();
      },
      (c) => (padConnected = c),
    );

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.code === 'KeyP') setPaused(!paused);
    };
    const onVis = () => {
      if (document.hidden) setPaused(true);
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
      <span class="pill">{bird.name} · {altText} m</span>
    </div>

    {#if loading}
      <div class="overlay"><p class="loading">{decor.model ? 'Chargement de la maison…' : realistic ? 'Préparation du décor réaliste…' : 'Préparation du vol…'}</p></div>
    {/if}

    {#if coarse}
      <TouchControls invertY={settings.invertY} onstick={(c) => hub.setTouch(c)} onflap={(on) => hub.setTouchFlap(on)} />
    {/if}

    {#if slow && !paused}
      <div class="slow">
        <span>Ça rame un peu ?</span>
        <button class="fc-btn" onclick={() => onstandard?.()}>Graphismes standard</button>
        <button class="fc-btn" aria-label="Fermer" onclick={() => ((slow = false), (slowCount = -1000))}>✕</button>
      </div>
    {/if}

    {#if portrait && !paused}
      <p class="rotate">Tourne ton téléphone à l'horizontale pour mieux voler</p>
    {/if}

    {#if paused}
      <div class="overlay">
        <div class="fc-card stack center menu">
          <h2>Pause</h2>
          <button class="fc-btn fc-btn-primary fc-btn-block" onclick={() => setPaused(false)}>Reprendre</button>
          {#if settings.tilt}
            <button class="fc-btn fc-btn-block" onclick={calibrate}>Recalibrer l'inclinaison</button>
            <p class="fc-muted small">Tiens le téléphone comme pour voler tout droit, puis appuie.</p>
          {/if}
          <button class="fc-btn fc-btn-block" onclick={leave}>Changer d'oiseau ou de décor</button>
          {#if padConnected}
            <p class="fc-muted small">Manette : A reprendre · Y quitter</p>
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
  .loading {
    color: #fff;
    font-size: 1.1rem;
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
</style>
