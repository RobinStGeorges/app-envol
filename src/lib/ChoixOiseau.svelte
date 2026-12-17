<script lang="ts">
  // Accueil, étape 2 : choix de l'oiseau (grille avec image du modèle), graphismes, décollage.
  import { onMount } from 'svelte';
  import { BIRDS, decorById } from './catalog';
  import type { Settings } from './settings';
  import { XBOX } from './controls';
  import { watchPadButtons } from './padMenu';
  import { qualityFor, QUALITIES, type Quality } from './settings';
  import { isPhone } from './device';
  import { apercu, gridMove, gridMoveKey } from './gridNav';
  import { loadRecords } from './missions';
  import { unlockedBirds, unlockMission } from './missionList';

  let {
    settings,
    onchange,
    onback,
    onfly,
    allUnlocked = false,
  }: { settings: Settings; onchange: (s: Settings) => void; onback: () => void; onfly: () => void; allUnlocked?: boolean } = $props();

  // Progression : on commence avec la mésange, le chat, Robin et Justine ; les autres se débloquent par les missions.
  const unlocked = unlockedBirds(loadRecords());
  // svelte-ignore state_referenced_locally
  const locked = (b: (typeof BIRDS)[number]) => !allUnlocked && !unlocked.has(b.id);
  const lockText = (b: (typeof BIRDS)[number]) => {
    const m = unlockMission(b.id);
    return m ? `🔒 Mission « ${m.title} » (${decorById(m.decor).name})` : '🔒';
  };
  // svelte-ignore state_referenced_locally
  const nUnlocked = allUnlocked ? BIRDS.length : BIRDS.filter((b) => unlocked.has(b.id)).length;

  let padConnected = $state(false);
  let broken = $state<Record<string, boolean>>({});
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const phone = isPhone();
  const quality = $derived(qualityFor(settings, phone));
  const Q_LABEL: Record<Quality, string> = { bas: 'Bas', normal: 'Normal', max: 'Max' };
  const Q_HELP: Record<Quality, string> = {
    bas: 'Le plus léger : pas d’ombres, décor simplifié. Pour les vieux téléphones ou pour économiser la batterie.',
    normal: 'Ombres du soleil, végétation détaillée, animaux et personnages soignés.',
    max: 'Graphismes réalistes : ciel, vrais arbres, herbe, eau, lumière PBR. PC avec carte graphique (premier chargement ~5 Mo).',
  };
  const decor = $derived(decorById(settings.decor));
  // svelte-ignore state_referenced_locally
  let cursor = $state(Math.max(0, BIRDS.findIndex((b) => b.id === settings.bird)));
  const cards = $state<HTMLButtonElement[]>([]);

  const set = (patch: Partial<Settings>) => onchange({ ...settings, ...patch });
  const envergure = (m: number) => (m < 1 ? `${Math.round(m * 100)} cm` : `${m.toFixed(2).replace('.', ',')} m`);

  function moveTo(i: number) {
    cursor = i;
    cards[i]?.focus();
  }

  /** Le poisson n'a sa place que sur une carte avec de l'eau. */
  const unavailable = (b: (typeof BIRDS)[number]) => b.swimmer === 'poisson' && !decor.water;

  async function choose(i: number) {
    if (unavailable(BIRDS[i]) || locked(BIRDS[i])) return;
    set({ bird: BIRDS[i].id });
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

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') return onback();
      const i = gridMoveKey(cursor, e.code, BIRDS.length);
      if (i !== cursor && (e.target as HTMLElement)?.closest?.('.grid')) {
        e.preventDefault();
        moveTo(i);
      }
    };
    window.addEventListener('keydown', onKey);
    const stop = watchPadButtons(
      (b) => {
        if (b === XBOX.A || b === XBOX.MENU) choose(cursor);
        else if (b === XBOX.B) onback();
        else moveTo(gridMove(cursor, b, BIRDS.length));
      },
      (c) => (padConnected = c),
    );
    return () => {
      window.removeEventListener('keydown', onKey);
      stop();
    };
  });
</script>

<div class="page">
  <div class="topbar">
    <button class="link-btn" onclick={onback}>← Cartes</button>
    <span class="chip">{decor.emoji} {decor.name}</span>
  </div>

  <div class="title">
    <h1>Choisis ton animal</h1>
    <p class="fc-muted">Touche un animal pour partir · {nUnlocked}/{BIRDS.length} animaux débloqués</p>
  </div>

  <div class="fc-card quality">
    <span class="q-title"><strong>Qualité des graphismes</strong></span>
    <div class="q-seg" role="radiogroup" aria-label="Qualité des graphismes">
      {#each QUALITIES as q (q)}
        <button
          role="radio"
          aria-checked={quality === q}
          class:on={quality === q}
          disabled={q === 'max' && phone}
          title={q === 'max' && phone ? 'Réservé au PC' : undefined}
          onclick={() => set({ graphics: q })}>{Q_LABEL[q]}{q === 'max' && phone ? ' (PC)' : ''}</button
        >
      {/each}
    </div>
    <span class="fc-muted small">{Q_HELP[quality]}</span>
  </div>

  <div class="grid">
    {#each BIRDS as b, i (b.id)}
      <button
        bind:this={cards[i]}
        class="card"
        class:cursor={padConnected && cursor === i}
        aria-current={settings.bird === b.id}
        class:locked={locked(b)}
        disabled={unavailable(b) || locked(b)}
        aria-label={locked(b) ? `${b.name}, à débloquer : ${lockText(b)}` : b.climber ? `${b.name}, grimpe aux murs et se balance au bout de son fil. Partir` : b.walker ? `${b.name}, marche, court et saute. Partir` : `${b.name}, envergure ${envergure(b.wingspan)}. Décoller`}
        onclick={() => choose(i)}
        onfocus={() => (cursor = i)}
      >
        <span class="preview">
          {#if !broken[b.id]}
            <img src={apercu('oiseau', b.id)} alt="" loading="lazy" onerror={() => (broken = { ...broken, [b.id]: true })} />
          {:else}
            <span class="swatch"><i style:background={b.colors.back}></i><i style:background={b.colors.belly}></i><i style:background={b.colors.wings}></i></span>
          {/if}
        </span>
        <span class="name">{b.name}</span>
        <span class="meta fc-muted"
          >{locked(b)
            ? lockText(b)
            : unavailable(b)
            ? 'il faut une carte avec de l’eau'
            : b.swimmer === 'poisson'
              ? 'nage sous l’eau'
              : b.climber
                ? 'grimpe aux murs, fil de soie'
                : b.human
                  ? `${(b.height ?? 1.8).toFixed(2).replace('.', ',')} m · marche, court, saute`
                : b.walker
                  ? 'marche, court, saute'
                  : envergure(b.wingspan) + (b.swimmer === 'plongeur' ? ' · vole et plonge' : b.canHover ? ' · vol sur place' : '')}</span
        >
      </button>
    {/each}
  </div>
  {#if padConnected}<p class="fc-muted small center">Manette : croix pour choisir, A pour partir, B pour revenir</p>{/if}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.7rem;
  }
  .card.locked .preview img {
    filter: grayscale(1) brightness(0.6);
  }
  .card.locked .preview {
    position: relative;
  }
  .card.locked .preview::after {
    content: '🔒';
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: 2rem;
  }
  .card.locked:disabled {
    opacity: 0.85;
  }
  .card:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .card {
    display: flex;
    flex-direction: column;
    padding: 0 0 0.6rem;
    font: inherit;
    text-align: left;
    color: var(--fc-text);
    background: var(--fc-surface);
    border: 1.5px solid var(--fc-border);
    border-radius: 16px;
    overflow: hidden;
    cursor: pointer;
    transition: transform 0.12s ease;
  }
  .card:hover,
  .card:focus-visible,
  .card.cursor {
    border: 2px solid var(--fc-primary);
    transform: translateY(-2px);
    outline: none;
  }
  .card[aria-current='true'] .name::after {
    content: ' ✓';
    color: var(--fc-primary);
  }
  .preview {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 4 / 3;
    overflow: hidden;
    /* Fond « ciel » derrière l'oiseau détouré, clair ou sombre selon le thème. */
    background: radial-gradient(circle at 50% 40%, #eaf4fc 0%, #bcd9ef 100%);
  }
  :global(:root[data-theme='dark']) .preview {
    background: radial-gradient(circle at 50% 40%, #35506e 0%, #1b2c42 100%);
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .preview {
      background: radial-gradient(circle at 50% 40%, #35506e 0%, #1b2c42 100%);
    }
  }
  .preview img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .swatch {
    display: inline-flex;
  }
  .swatch i {
    width: 18px;
    height: 36px;
  }
  .swatch i:first-child {
    border-radius: 9px 0 0 9px;
  }
  .swatch i:last-child {
    border-radius: 0 9px 9px 0;
  }
  .name {
    padding: 0.5rem 0.7rem 0;
    font-weight: 700;
  }
  .meta {
    padding: 0.1rem 0.7rem 0;
    font-size: 0.85rem;
  }
  .center {
    text-align: center;
  }
  .small {
    font-size: 0.88rem;
    margin: 0;
  }
  .quality {
    display: flex;
    flex-direction: column;
    gap: 0.45rem;
    padding: 0.7rem 0.9rem;
  }
  .q-seg {
    display: flex;
    gap: 0.4rem;
  }
  .q-seg button {
    flex: 1;
    min-height: 48px;
    font: inherit;
    font-weight: 600;
    color: var(--fc-text);
    background: var(--fc-surface);
    border: 1.5px solid var(--fc-border);
    border-radius: 12px;
    cursor: pointer;
  }
  .q-seg button.on {
    background: var(--fc-primary);
    color: #fff;
    border-color: var(--fc-primary);
  }
  .q-seg button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
