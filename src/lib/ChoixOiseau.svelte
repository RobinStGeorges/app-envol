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
  import Icon from './Icon.svelte';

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
    return m ? `Mission « ${m.title} » (${decorById(m.decor).name})` : 'À débloquer';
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
    bas: 'Style dessiné, le plus léger : pas d’ombres, décor simplifié. Pour les vieux téléphones ou pour économiser la batterie.',
    normal: 'Graphismes réalistes allégés : ciel, vrais arbres, herbe, eau, ombres du soleil. Pour le téléphone et les petits PC.',
    max: 'Réaliste au complet : brume, halo, forêts plus denses, herbe à perte de vue. PC avec carte graphique (premier chargement ~5 Mo).',
  };
  // Cartes au style de la charte (la maison) : mêmes niveaux, dans le même style.
  const Q_HELP_CHARTE: Record<Quality, string> = {
    bas: 'Le plus léger : ombres peintes seulement, moins d’herbe autour de toi. Pour économiser la batterie.',
    normal: 'Ombres du soleil, herbe et fleurs autour de toi, feuillages touffus.',
    max: 'Encore plus d’herbe et de fleurs, ombres plus fines et image plus nette. Pour le PC.',
  };
  const decor = $derived(decorById(settings.decor));
  const qHelp = $derived(decor.charte ? Q_HELP_CHARTE : Q_HELP);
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

<div class="page ev-fondu">
  <div class="topbar">
    <button class="link-btn" onclick={onback}><Icon nom="retour" /> Cartes</button>
    <span class="chip"><Icon nom="carte" /> {decor.name}</span>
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
    <span class="fc-muted small">{qHelp[quality]}</span>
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
        <span class="name">{b.name}{#if settings.bird === b.id}<Icon nom="coche" />{/if}</span>
        <span class="meta fc-muted"
          >{#if locked(b)}<Icon nom="verrou" /> {/if}{locked(b)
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
    content: '';
    position: absolute;
    inset: 0;
    background: center / 2.4rem no-repeat
      url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23fff7ea' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Crect x='5' y='10.5' width='14' height='9.5' rx='2.6'/%3E%3Cpath d='M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5M12 14.2v2.2'/%3E%3C/svg%3E");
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
    padding: 0 0 0.7rem;
    font: inherit;
    text-align: left;
    color: var(--fc-text);
    background: var(--ev-panneau);
    border: 2px solid transparent;
    border-radius: 20px;
    overflow: hidden;
    cursor: pointer;
    box-shadow: var(--fc-shadow);
    transition:
      transform 0.14s ease,
      box-shadow 0.14s ease;
  }
  .card:hover,
  .card:focus-visible,
  .card.cursor {
    border-color: var(--ev-accent);
    transform: translateY(-3px);
    box-shadow:
      0 0 0 3px rgba(255, 182, 72, 0.35),
      var(--fc-shadow);
    outline: none;
  }
  .card[aria-current='true'] {
    border-color: rgba(255, 182, 72, 0.6);
  }
  /* L'animal choisi est vivant : il plane doucement dans sa vignette. */
  .card[aria-current='true'] .preview img {
    animation: plane 3.2s ease-in-out infinite;
  }
  @keyframes plane {
    0%,
    100% {
      transform: translateY(0) rotate(-1.5deg);
    }
    50% {
      transform: translateY(-5%) rotate(1.5deg);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .card[aria-current='true'] .preview img {
      animation: none;
    }
  }
  .name :global(.ev-icone) {
    color: var(--ev-accent-fort);
    margin-left: 0.2rem;
  }
  .preview {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 4 / 3;
    overflow: hidden;
    /* Fond « ciel » de la charte derrière l'oiseau détouré (horizon clair vers le haut du ciel). */
    background: radial-gradient(circle at 50% 35%, #fbf3e6 0%, #ddebf2 45%, #9fc3e8 100%);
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
    display: flex;
    align-items: center;
    padding: 0.55rem 0.75rem 0;
    font-family: var(--ev-titre);
    font-weight: 600;
    font-size: 1.05rem;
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
  .q-seg {
    padding: 0.25rem;
    border-radius: 999px;
    background: rgba(74, 78, 134, 0.08);
  }
  .q-seg button {
    flex: 1;
    min-height: 48px;
    font: inherit;
    font-weight: 700;
    color: var(--fc-text);
    background: transparent;
    border: none;
    border-radius: 999px;
    cursor: pointer;
    transition: background 0.15s ease;
  }
  .q-seg button.on {
    background: var(--ev-accent);
    color: var(--ev-encre);
    box-shadow: 0 2px 0 var(--ev-accent-fort);
  }
  .q-seg button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
</style>
