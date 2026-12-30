<script lang="ts">
  // Accueil, étape 1 : choix de la carte (grille de 2 colonnes avec aperçu), réglages des commandes.
  // L'étape 2 (choix de l'oiseau) est dans ChoixOiseau.svelte.
  import { onMount } from 'svelte';
  import { DECORS } from './catalog';
  import { missionsFor } from './missionList';
  import { loadRecords } from './missions';
  import type { Settings } from './settings';
  import { XBOX } from './controls';
  import { watchPadButtons } from './padMenu';
  import { requestTiltPermission } from './inputHub';
  import { apercu, gridMove, gridMoveKey } from './gridNav';
  import Icon from './Icon.svelte';
  import EnVol from './EnVol.svelte';
  import { enumerer, type Presence } from '../famille/presence';

  let {
    settings,
    onchange,
    onnext,
    onback,
    enVol = [],
    onjoin,
  }: { settings: Settings; onchange: (s: Settings) => void; onnext: () => void; onback?: () => void; enVol?: Presence[]; onjoin?: (decor: string) => void } = $props();

  let padConnected = $state(false);
  let tiltError = $state('');
  let broken = $state<Record<string, boolean>>({});
  // svelte-ignore state_referenced_locally
  let cursor = $state(Math.max(0, DECORS.findIndex((d) => d.id === settings.decor)));
  const cards = $state<HTMLButtonElement[]>([]);

  const set = (patch: Partial<Settings>) => onchange({ ...settings, ...patch });
  function choose(i: number) {
    set({ decor: DECORS[i].id });
    onnext();
  }
  function moveTo(i: number) {
    cursor = i;
    cards[i]?.focus();
  }

  async function toggleTilt() {
    tiltError = '';
    if (settings.tilt) return set({ tilt: false });
    if (await requestTiltPermission()) set({ tilt: true });
    else tiltError = "L'inclinaison n'est pas disponible ou a été refusée sur cet appareil.";
  }

  onMount(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && onback) return onback();
      const i = gridMoveKey(cursor, e.code, DECORS.length);
      if (i !== cursor && (e.target as HTMLElement)?.closest?.('.grid')) {
        e.preventDefault();
        moveTo(i);
      }
    };
    window.addEventListener('keydown', onKey);
    const stop = watchPadButtons(
      (b) => {
        if (b === XBOX.A || b === XBOX.MENU) choose(cursor);
        else if (b === XBOX.B) onback?.();
        else moveTo(gridMove(cursor, b, DECORS.length));
      },
      (c) => (padConnected = c),
    );
    return () => {
      window.removeEventListener('keydown', onKey);
      stop();
    };
  });
  const records = loadRecords();
</script>

<div class="page ev-fondu">
  <div class="topbar">
    {#if onback}
      <button class="link-btn" onclick={onback}><Icon nom="retour" /> Envol</button>
    {:else}
      <a class="link-btn" href="/"><Icon nom="retour" /> Portail</a>
    {/if}
    {#if padConnected}<span class="chip"><Icon nom="manette" /> Manette connectée</span>{/if}
  </div>

  <div class="title">
    <h1>Où veux-tu voler ?</h1>
    <p class="fc-muted">Choisis une carte</p>
  </div>

  {#if onjoin}<EnVol {enVol} {onjoin} />{/if}

  <div class="grid">
    {#each DECORS as d, i (d.id)}
      <button
        bind:this={cards[i]}
        class="card"
        class:cursor={padConnected && cursor === i}
        aria-current={settings.decor === d.id}
        onclick={() => choose(i)}
        onfocus={() => (cursor = i)}
      >
        <span class="preview" style:background={d.sky}>
          {#if !broken[d.id]}
            <img src={apercu('decor', d.id)} alt="" loading="lazy" onerror={() => (broken = { ...broken, [d.id]: true })} />
          {:else}
            <span class="emoji">{d.emoji}</span>
          {/if}
          {#if enVol.some((p) => p.decor === d.id)}
            <span class="neuf">{enumerer(enVol.filter((p) => p.decor === d.id).map((p) => p.name))} {enVol.filter((p) => p.decor === d.id).length > 1 ? 'y volent' : 'y vole'}</span>
          {:else if d.charte}<span class="neuf">Nouveaux graphismes</span>{/if}
        </span>
        <span class="name">
          <span class="nom">{d.name}{#if settings.decor === d.id}<Icon nom="coche" />{/if}</span>
          {#if missionsFor(d.id).length}
            {@const all = missionsFor(d.id)}
            <span class="badge" aria-label="Missions réussies"><Icon nom="cible" /> {all.filter((m) => records[m.id]?.done).length}/{all.length}</span>
          {/if}
        </span>
        {#if d.desc}<span class="desc">{d.desc}</span>{/if}
      </button>
    {/each}
  </div>
  {#if padConnected}<p class="fc-muted small center">Manette : croix pour choisir, A pour valider</p>{/if}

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
        <p><strong>Manette Xbox</strong> : stick gauche pour diriger, A ou gâchette droite pour battre des ailes, bouton Menu pour la pause. Dans les menus : croix pour choisir, A pour valider, B pour revenir.</p>
        <p><strong>Clavier</strong> : flèches ou ZQSD, Espace pour battre des ailes, Échap pour la pause.</p>
        <p><strong>Téléphone</strong> : glisse le pouce gauche pour diriger, bouton aile à droite pour battre des ailes.</p>
        <p><strong>Chat</strong> : haut pour marcher, Maj (LB, ou 🏃 sur téléphone) pour courir, Espace (A, ou 🐾) pour sauter. Il monte seul les marches ; pour une table, il faut sauter.</p>
        <p>En vol, menu pause → « Paramètres » : touches du clavier et de la manette, champ de vision et distance de la caméra.</p>
      </div>
    </div>
  </details>
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 0.7rem;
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
  .nom {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }
  .nom :global(.ev-icone) {
    color: var(--ev-accent-fort);
  }
  .desc {
    display: block;
    padding: 0.05rem 0.75rem 0;
    font-size: 0.85rem;
    line-height: 1.3;
    color: var(--fc-muted);
  }
  .neuf {
    position: absolute;
    top: 0.5rem;
    left: 0.5rem;
    padding: 0.2rem 0.6rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 800;
    color: var(--ev-encre);
    background: var(--ev-accent);
    box-shadow: 0 2px 8px rgba(44, 49, 80, 0.25);
  }
  .preview {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 16 / 10;
    overflow: hidden;
  }
  .preview img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .emoji {
    font-size: 2.6rem;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    font-weight: 700;
    font-size: 0.8rem;
    color: var(--fc-muted);
    font-family: var(--fc-font);
  }
  .name {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.3rem;
    padding: 0.55rem 0.75rem 0.1rem;
    font-family: var(--ev-titre);
    font-weight: 600;
    font-size: 1.05rem;
  }
  .center {
    text-align: center;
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
  .small {
    font-size: 0.88rem;
    margin: 0;
  }
  .help p {
    margin: 0.3rem 0;
    font-size: 0.92rem;
  }
</style>
