<script lang="ts">
  // Accueil : choix de l'oiseau et du décor, réglages des commandes, « Décoller ».
  import { onMount } from 'svelte';
  import { BIRDS, DECORS, cycle } from './catalog';
  import type { Settings } from './settings';
  import { XBOX } from './controls';
  import { watchPadButtons } from './padMenu';
  import { requestTiltPermission } from './inputHub';
  import { useRealistic } from './settings';
  import { isPhone } from './device';

  let {
    settings,
    onchange,
    onfly,
  }: { settings: Settings; onchange: (s: Settings) => void; onfly: () => void } = $props();

  let padConnected = $state(false);
  let tiltError = $state('');
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const phone = isPhone();
  const realistic = $derived(useRealistic(settings, phone));

  const set = (patch: Partial<Settings>) => onchange({ ...settings, ...patch });

  async function toggleTilt() {
    tiltError = '';
    if (settings.tilt) return set({ tilt: false });
    if (await requestTiltPermission()) set({ tilt: true });
    else tiltError = "L'inclinaison n'est pas disponible ou a été refusée sur cet appareil.";
  }

  async function takeOff() {
    // Plein écran + paysage sur téléphone (Android ; ignoré ailleurs). Doit partir d'un geste.
    if (coarse) {
      try {
        await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
        await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape');
      } catch {
        // Pas grave : le jeu fonctionne aussi en portrait.
      }
    }
    onfly();
  }

  onMount(() =>
    watchPadButtons(
      (b) => {
        if (b === XBOX.LEFT || b === XBOX.LB) set({ bird: cycle(BIRDS, settings.bird, -1) });
        else if (b === XBOX.RIGHT || b === XBOX.RB) set({ bird: cycle(BIRDS, settings.bird, 1) });
        else if (b === XBOX.UP) set({ decor: cycle(DECORS, settings.decor, -1) });
        else if (b === XBOX.DOWN) set({ decor: cycle(DECORS, settings.decor, 1) });
        else if (b === XBOX.A || b === XBOX.MENU) takeOff();
      },
      (c) => (padConnected = c),
    ),
  );
</script>

<div class="page">
  <div class="topbar">
    <a class="link-btn" href="/">← Portail</a>
    {#if padConnected}<span class="chip">🎮 Manette connectée</span>{/if}
  </div>

  <div class="title">
    <h1>🕊️ Envol</h1>
    <p class="fc-muted">Choisis ton oiseau et ton décor, puis prends ton envol</p>
  </div>

  <section>
    <p class="label">Oiseau</p>
    <div class="grid">
      {#each BIRDS as b (b.id)}
        <button class="pick" aria-pressed={settings.bird === b.id} onclick={() => set({ bird: b.id })}>
          <span class="swatch">
            <i style:background={b.colors.back}></i><i style:background={b.colors.belly}></i><i style:background={b.colors.wings}></i>
          </span>
          {b.name}
        </button>
      {/each}
    </div>
  </section>

  <section>
    <p class="label">Décor</p>
    <div class="grid">
      {#each DECORS as d (d.id)}
        <button class="pick" aria-pressed={settings.decor === d.id} onclick={() => set({ decor: d.id })}>
          <span class="emoji">{d.emoji}</span>{d.name}
        </button>
      {/each}
    </div>
  </section>

  {#if !phone}
    <label class="toggle fc-card realistic">
      <input type="checkbox" checked={realistic} onchange={() => set({ graphics: realistic ? 'standard' : 'realiste' })} />
      <span>
        <strong>Graphismes réalistes</strong>
        <span class="fc-muted small">Ciel, ombres, vrais arbres, herbe, eau. Pour PC avec carte graphique (premier chargement ~5 Mo).</span>
      </span>
    </label>
  {/if}

  <button class="fc-btn fc-btn-primary fc-btn-block go" onclick={takeOff}>Décoller</button>

  <details class="fc-card">
    <summary>Commandes et réglages</summary>
    <div class="stack settings">
      <label class="toggle">
        <input type="checkbox" checked={settings.tilt} onchange={toggleTilt} />
        Diriger en inclinant le téléphone
      </label>
      {#if tiltError}<p class="fc-error">{tiltError}</p>{/if}
      <label class="toggle">
        <input type="checkbox" checked={settings.invertY} onchange={() => set({ invertY: !settings.invertY })} />
        Inverser haut / bas (pousser = piquer)
      </label>
      <label class="toggle">
        <input type="checkbox" checked={settings.vibrate} onchange={() => set({ vibrate: !settings.vibrate })} />
        Vibrer à chaque battement d'ailes
      </label>
      <div class="help fc-muted">
        <p><strong>Manette Xbox</strong> : stick gauche pour diriger, A ou gâchette droite pour battre des ailes, bouton Menu pour la pause. Dans ce menu : croix ←/→ pour l'oiseau, ↑/↓ pour le décor, A pour décoller.</p>
        <p><strong>Clavier</strong> : flèches ou ZQSD, Espace pour battre des ailes, Échap pour la pause.</p>
        <p><strong>Téléphone</strong> : glisse le pouce gauche pour diriger, bouton 🪽 à droite pour battre des ailes.</p>
        <p>Les touches du clavier et de la manette se changent en vol : menu pause → « Association des touches ».</p>
      </div>
    </div>
  </details>
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.5rem;
  }
  .pick {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-height: 56px;
    padding: 0.5rem 0.7rem;
    font: inherit;
    font-weight: 600;
    text-align: left;
    color: var(--fc-text);
    background: var(--fc-surface);
    border: 1.5px solid var(--fc-border);
    border-radius: 14px;
    cursor: pointer;
  }
  .pick[aria-pressed='true'] {
    background: var(--ev-soft);
    color: var(--ev-soft-text);
    border: 2px solid var(--fc-primary);
  }
  .swatch {
    display: inline-flex;
    flex-shrink: 0;
  }
  .swatch i {
    width: 12px;
    height: 24px;
  }
  .swatch i:first-child {
    border-radius: 6px 0 0 6px;
  }
  .swatch i:last-child {
    border-radius: 0 6px 6px 0;
  }
  .emoji {
    font-size: 1.5rem;
  }
  .go {
    min-height: 60px;
    font-size: 1.25rem;
  }
  summary {
    min-height: 48px;
    display: flex;
    align-items: center;
    font-weight: 600;
    cursor: pointer;
  }
  .settings {
    padding-top: 0.4rem;
  }
  .toggle {
    display: flex;
    align-items: center;
    gap: 0.7rem;
    min-height: 48px;
  }
  .toggle input {
    width: 22px;
    height: 22px;
    accent-color: var(--fc-primary);
  }
  .realistic {
    align-items: flex-start;
    padding: 0.7rem 0.9rem;
  }
  .realistic input {
    margin-top: 0.15rem;
    flex-shrink: 0;
  }
  .realistic > span {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }
  .small {
    font-size: 0.88rem;
  }
  .help p {
    margin: 0.3rem 0;
    font-size: 0.92rem;
  }
</style>
