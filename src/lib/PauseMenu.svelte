<script lang="ts">
  import Icon, { type NomIcone } from './Icon.svelte';
  // Icônes de la charte pour les rubriques (les emojis de menuPause.ts restent pour les tests et les lecteurs d'écran).
  const ICONE_ONGLET: Record<string, NomIcone> = { partie: 'maison', missions: 'cible', commandes: 'manette', camera: 'camera', vol: 'aile', son: 'son', image: 'image', monde: 'monde' };
  // Menu pause : un panneau à gauche (la partie reste visible à droite, pour voir l'effet des réglages de
  // caméra), des onglets (Partie, Missions, Commandes, Caméra, Vol, Son, Image, Monde) et un bouton
  // « Reprendre » toujours visible. Accessible au clavier (Tab, flèches dans les onglets, Échap), à la
  // manette (↑↓ choisir, A valider, ←→ régler, LB/RB onglets, B retour) et au toucher (cibles ≥ 48 px).
  import { onMount, tick } from 'svelte';
  import { birdById, type BirdSpec, type DecorSpec } from './catalog';
  import { qualityFor, type AudioSettings, type CameraSettings, type MondeSettings, type Resolution, type Settings, type SpeedSettings } from './settings';
  import { isPhone } from './device';
  import { XBOX, type Action, type Bindings } from './controls';
  import { watchPadButtons } from './padMenu';
  import KeyBindings from './KeyBindings.svelte';
  import { controlsHelp, type InputKind } from './aide';
  import { criOf } from '../game/cris';
  import { canCarry } from '../game/prises';
  import { canPlay, NEED_LABEL, type MissionInfo } from './missionList';
  import { formatTime, type MissionRecord } from './missions';
  import { keyLabel, padLabel } from './keyLabels';
  import { requestTiltPermission } from './inputHub';
  import { neighborTab, pauseTabs, type PauseTab } from './menuPause';

  let {
    bird,
    decor,
    settings,
    initialTab = 'partie',
    coarse,
    famille = false,
    padConnected,
    baseFov,
    missions,
    records,
    missionId,
    missionTitle,
    missionProgress,
    onresume,
    onrespawn,
    onchangeanimal,
    onchangemap,
    onlaunch,
    onstopmission,
    onhelp,
    oncalibrate,
    onpatch,
    onbindings,
    oncamera,
    onaudio,
    onspeed,
    onmonde,
    onresolution,
    onpanel,
  }: {
    bird: BirdSpec;
    decor: DecorSpec;
    settings: Settings;
    initialTab?: PauseTab;
    coarse: boolean;
    padConnected: boolean;
    /** Vol en famille possible (pour l'aide des commandes). */
    famille?: boolean;
    baseFov: number;
    missions: MissionInfo[];
    records: Record<string, MissionRecord>;
    missionId: string | null;
    missionTitle?: string;
    missionProgress?: string;
    onresume: () => void;
    onrespawn: () => void;
    onchangeanimal: () => void;
    onchangemap: () => void;
    onlaunch: (id: string) => void;
    onstopmission: () => void;
    onhelp: () => void;
    oncalibrate: () => void;
    onpatch: (p: Partial<Settings>) => void;
    onbindings: (b: Bindings) => void;
    oncamera: (c: CameraSettings) => void;
    onaudio: (a: AudioSettings) => void;
    onspeed: (v: SpeedSettings) => void;
    onmonde: (m: MondeSettings) => void;
    onresolution: (r: Resolution) => void;
    /** Largeur du panneau quand la partie reste visible à côté (0 sinon : écran étroit). */
    onpanel?: (width: number) => void;
  } = $props();
  let panelWidth = $state(0);
  let scrimWidth = $state(0);
  $effect(() => onpanel?.(scrimWidth > 0 ? panelWidth : 0));

  // svelte-ignore state_referenced_locally
  const tabs = pauseTabs({ walker: bird.walker, swimmer: bird.swimmer, missions: missions.length });
  // svelte-ignore state_referenced_locally
  let tab = $state<PauseTab>(tabs.some((t) => t.id === initialTab) ? initialTab : 'partie');
  const current = $derived(tabs.find((t) => t.id === tab)!);
  let capturing = $state(false);
  /** La manette sert à naviguer : contour de focus bien visible. */
  let padNav = $state(false);
  let panel: HTMLElement;
  let resumeBtn: HTMLButtonElement;
  const tabBtns: Record<string, HTMLButtonElement> = {};

  const input: InputKind = $derived(padConnected ? 'manette' : coarse ? 'tactile' : 'clavier');
  const keyFor = (a: Action) => {
    if (input === 'manette') {
      const b = settings.bindings.pad[a][0];
      return b !== undefined ? padLabel(b) : '—';
    }
    const k = settings.bindings.keys[a][0];
    return k ? keyLabel(k) : '—';
  };
  const help = $derived(controlsHelp({ ...bird, famille, cry: criOf(bird.id)?.label, carries: canCarry(bird, 'brindille') }, input, keyFor, settings.bindings.stick));
  /** Les missions jouables avec l'animal choisi d'abord. */
  const ordered = $derived([...missions].sort((a, b) => +canPlay(b, bird) - +canPlay(a, bird)));
  const done = $derived(missions.filter((m) => records[m.id]?.done).length);
  let tiltError = $state('');

  async function selectTab(t: PauseTab, focusTab = false) {
    tab = t;
    await tick();
    if (focusTab) tabBtns[t]?.focus();
    panel?.querySelector('.content')?.scrollTo({ top: 0 });
  }

  function onTabKey(e: KeyboardEvent) {
    const prev = ['ArrowUp', 'ArrowLeft'].includes(e.key);
    const next = ['ArrowDown', 'ArrowRight'].includes(e.key);
    if (prev || next) {
      e.preventDefault();
      selectTab(neighborTab(tabs, tab, next ? 1 : -1), true);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      selectTab(tabs[e.key === 'Home' ? 0 : tabs.length - 1].id, true);
    }
  }

  async function toggleTilt() {
    tiltError = '';
    if (settings.tilt) return onpatch({ tilt: false });
    if (await requestTiltPermission()) onpatch({ tilt: true });
    else tiltError = "L'inclinaison n'est pas disponible ou a été refusée sur cet appareil.";
  }

  // --- Navigation : focus gardé dans le panneau (Tab), manette.
  const focusables = () =>
    [...panel.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex="0"]')].filter(
      (el) => el.tabIndex >= 0 && el.offsetParent !== null,
    );
  function trapTab(e: KeyboardEvent) {
    if (e.key !== 'Tab') return;
    const list = focusables();
    if (!list.length) return;
    const first = list[0];
    const last = list[list.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
  function moveFocus(d: 1 | -1) {
    const list = focusables();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const n = i < 0 ? list[0] : list[(i + d + list.length) % list.length];
    n?.focus();
    n?.scrollIntoView({ block: 'nearest' });
  }
  function adjust(d: 1 | -1) {
    const el = document.activeElement as HTMLElement | null;
    if (el instanceof HTMLInputElement && el.type === 'range') {
      if (d > 0) el.stepUp();
      else el.stepDown();
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (el?.getAttribute('role') === 'tab') {
      selectTab(neighborTab(tabs, tab, d), true);
    } else if (el?.getAttribute('role') === 'radio' || el?.parentElement?.classList.contains('seg')) {
      const sibs = [...(el.parentElement?.children ?? [])] as HTMLElement[];
      const n = sibs[sibs.indexOf(el) + d];
      if (n) {
        n.focus();
        n.click();
      }
    }
  }

  onMount(() => {
    resumeBtn?.focus();
    const stopPad = watchPadButtons((b) => {
      if (capturing) return; // la capture d'un bouton est gérée par l'association des touches
      padNav = true;
      if (b === XBOX.UP) moveFocus(-1);
      else if (b === XBOX.DOWN) moveFocus(1);
      else if (b === XBOX.LEFT) adjust(-1);
      else if (b === XBOX.RIGHT) adjust(1);
      else if (b === XBOX.LB || b === XBOX.RB) selectTab(neighborTab(tabs, tab, b === XBOX.RB ? 1 : -1), true);
      else if (b === XBOX.A) {
        const el = document.activeElement as HTMLElement | null;
        if (el && panel.contains(el) && el !== document.body) el.click();
        else moveFocus(1);
      } else if (b === XBOX.B) {
        if (tab !== 'partie') selectTab('partie', true);
        else onresume();
      }
    });
    const offPad = () => (padNav = false);
    window.addEventListener('pointerdown', offPad);
    return () => {
      stopPad();
      window.removeEventListener('pointerdown', offPad);
    };
  });
</script>

<div class="pause" class:pad-nav={padNav}>
  <div class="panel" bind:this={panel} bind:clientWidth={panelWidth} role="dialog" aria-modal="true" aria-labelledby="pause-titre" tabindex="-1" onkeydown={trapTab}>
    <header class="head">
      <div class="title">
        <h2 id="pause-titre">Pause</h2>
        <p class="ctx">{decor.name} · {bird.name}</p>
      </div>
      <button class="fc-btn fc-btn-primary resume" bind:this={resumeBtn} onclick={onresume}><Icon nom="jouer" /> Reprendre</button>
    </header>

    <div class="body">
      <div class="tabs" role="tablist" aria-label="Rubriques du menu pause" aria-orientation="vertical" tabindex="-1" onkeydown={onTabKey}>
        {#each tabs as t (t.id)}
          <button
            class="tab"
            role="tab"
            id="onglet-{t.id}"
            aria-selected={tab === t.id}
            aria-controls="panneau-pause"
            tabindex={tab === t.id ? 0 : -1}
            bind:this={tabBtns[t.id]}
            onclick={() => selectTab(t.id)}
          >
            <span class="icon" aria-hidden="true">{#if ICONE_ONGLET[t.id]}<Icon nom={ICONE_ONGLET[t.id]} />{:else}{t.icon}{/if}</span>
            <span class="label">{t.label}</span>
            {#if t.id === 'missions'}<span class="count" aria-label="{done} réussies sur {missions.length}">{done}/{missions.length}</span>{/if}
          </button>
        {/each}
      </div>

      <div class="content" id="panneau-pause" role="tabpanel" aria-labelledby="onglet-{tab}" tabindex="-1">
        <h3 class="panel-title">{#if ICONE_ONGLET[current.id]}<Icon nom={ICONE_ONGLET[current.id]} />{:else}{current.icon}{/if} {current.label}</h3>

        {#if tab === 'partie'}
          {#if missionId && missionTitle}
            <div class="card-mission">
              <strong><Icon nom="cible" /> {missionTitle}</strong>
              {#if missionProgress}<span>{missionProgress}</span>{/if}
              <div class="row2">
                <button class="fc-btn" onclick={() => selectTab('missions')}>Autres missions</button>
                <button class="fc-btn fc-btn-danger" onclick={onstopmission}>Arrêter la mission</button>
              </div>
            </div>
          {/if}
          <div class="grid">
            <button class="fc-btn big" onclick={onrespawn}><Icon nom="rejouer" /> Revenir au départ</button>
            {#if missions.length && !missionId}
              <button class="fc-btn big" onclick={() => selectTab('missions')}><Icon nom="cible" /> Missions ({done}/{missions.length})</button>
            {/if}
            <button class="fc-btn big" onclick={onchangeanimal}><Icon nom="plume" /> Changer d'animal</button>
            <button class="fc-btn big" onclick={onchangemap}><Icon nom="carte" /> Changer de carte</button>
          </div>
          <div class="quick" role="group" aria-label="Réglages rapides">
            <button class="toggle" aria-pressed={!settings.audio.muted} onclick={() => onaudio({ ...settings.audio, muted: !settings.audio.muted })}>
              <Icon nom="son" /> Son {settings.audio.muted ? 'coupé' : 'activé'}
            </button>
            {#if coarse}
              <button class="toggle" aria-pressed={settings.vibrate} onclick={() => onpatch({ vibrate: !settings.vibrate })}>
                <Icon nom="surplace" /> Vibrations {settings.vibrate ? 'oui' : 'non'}
              </button>
            {/if}
            <button class="toggle" onclick={() => selectTab('commandes')}><Icon nom="manette" /> Aide des commandes</button>
          </div>
        {:else if tab === 'missions'}
          {#each ordered as m (m.id)}
            {@const ok = canPlay(m, bird)}
            {@const rec = records[m.id]}
            <article class="mission-item" class:done={rec?.done}>
              <div class="mission-row">
                <strong>{rec?.done ? '✅' : '⬜'} {m.title}</strong>
                {#if rec?.best}<span class="fc-muted small">record {formatTime(rec.best)}</span>{/if}
              </div>
              <p class="small">{m.goal}</p>
              {#if m.unlocks}
                <p class="small unlock"><Icon nom={rec?.done ? 'deverrou' : 'verrou'} /> {rec?.done ? 'A débloqué' : 'Débloque'} : <strong>{birdById(m.unlocks).name}</strong></p>
              {/if}
              {#if ok}
                <button class="fc-btn fc-btn-primary" onclick={() => onlaunch(m.id)}>{missionId === m.id ? 'Recommencer' : 'Lancer'}</button>
              {:else}
                <p class="fc-muted small">Avec {NEED_LABEL[m.need]} seulement.</p>
              {/if}
            </article>
          {/each}
          {#if missionId}
            <button class="fc-btn fc-btn-block" onclick={onstopmission}>Arrêter la mission en cours</button>
          {/if}
        {:else if tab === 'commandes'}
          <p class="fc-muted small">
            {bird.name}, {input === 'tactile' ? 'à l’écran tactile' : input === 'manette' ? 'à la manette' : 'au clavier'} :
          </p>
          <dl class="help">
            {#each help as h (h.action)}
              <div class="help-row"><dt>{h.action}</dt><dd>{h.how}</dd></div>
            {/each}
          </dl>
          <button class="fc-btn" onclick={onhelp}>Afficher les rappels pendant le jeu</button>
          <label class="check">
            <input type="checkbox" checked={settings.invertY} onchange={(e) => onpatch({ invertY: e.currentTarget.checked })} />
            <span>Inverser haut / bas <span class="fc-muted small">(tirer vers soi pour monter, comme un manche d'avion)</span></span>
          </label>
          {#if coarse}
            <label class="check">
              <input type="checkbox" checked={settings.tilt} onchange={toggleTilt} />
              <span>Diriger en inclinant le téléphone</span>
            </label>
            {#if tiltError}<p class="fc-error small">{tiltError}</p>{/if}
            {#if settings.tilt}
              <button class="fc-btn" onclick={oncalibrate}>Recalibrer l'inclinaison</button>
              <p class="fc-muted small">Tiens le téléphone comme pour voler tout droit, puis appuie.</p>
            {/if}
            <label class="check">
              <input type="checkbox" checked={settings.vibrate} onchange={() => onpatch({ vibrate: !settings.vibrate })} />
              <span>Vibrations</span>
            </label>
          {/if}
          {#if !coarse || padConnected}
            <h4>Personnaliser les touches</h4>
            <KeyBindings section="touches" bindings={settings.bindings} onchange={onbindings} oncapture={(c) => (capturing = c)}
              camera={settings.camera} {baseFov} {oncamera} audio={settings.audio} {onaudio} speed={settings.speed} {onspeed}
              baseSpeed={bird.speed} walker={!!bird.walker} monde={settings.monde} {onmonde} resolution={settings.resolution} {onresolution} />
          {/if}
        {:else}
          <KeyBindings section={tab} bindings={settings.bindings} onchange={onbindings} oncapture={(c) => (capturing = c)}
            camera={settings.camera} {baseFov} {oncamera} audio={settings.audio} {onaudio} speed={settings.speed} {onspeed}
            baseSpeed={bird.speed} walker={!!bird.walker} monde={settings.monde} {onmonde} resolution={settings.resolution} {onresolution}
            quality={qualityFor(settings, isPhone())} phone={isPhone()} onquality={(q) => onpatch({ graphics: q })} />
        {/if}
      </div>
    </div>

    {#if padConnected || !coarse}
      <footer class="foot fc-muted">
        {#if padConnected}
          Manette : ↑↓ choisir · A valider · ←→ régler · LB/RB rubriques · B retour
        {:else}
          Clavier : Tab pour se déplacer · flèches dans les rubriques · Échap pour reprendre
        {/if}
      </footer>
    {/if}
  </div>
  <!-- La partie reste visible (et figée) à droite. -->
  <div class="scrim" aria-hidden="true" bind:clientWidth={scrimWidth}></div>
</div>

<style>
  .pause {
    position: absolute;
    inset: 0;
    display: flex;
    z-index: 20;
  }
  .panel {
    width: min(600px, 100%);
    height: 100%;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    background: var(--fc-surface);
    color: var(--fc-text);
    box-shadow: 4px 0 30px rgba(44, 49, 80, 0.3);
    padding-left: env(safe-area-inset-left);
    outline: none;
    text-align: left;
  }
  .scrim {
    flex: 1;
    background: linear-gradient(to right, rgba(44, 49, 80, 0.38), rgba(44, 49, 80, 0.06));
  }
  .head {
    display: flex;
    align-items: center;
    gap: 0.8rem;
    padding: max(0.5rem, env(safe-area-inset-top)) 0.9rem 0.5rem;
    border-bottom: 1px solid var(--fc-border);
  }
  .title {
    flex: 1;
    min-width: 0;
    text-align: left;
  }
  h2 {
    margin: 0;
    font-size: 1.3rem;
  }
  .ctx {
    margin: 0;
    font-size: 0.9rem;
    color: var(--fc-muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .resume {
    min-height: 48px;
    padding: 0 1.1rem;
    font-size: 1.05rem;
    white-space: nowrap;
  }
  .body {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    min-height: 0;
  }
  .tabs {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
    padding: 0.5rem;
    overflow-y: auto;
    border-right: 1px solid var(--fc-border);
  }
  .tab {
    display: flex;
    align-items: center;
    gap: 0.55rem;
    min-height: 48px;
    padding: 0 0.8rem;
    font: inherit;
    font-weight: 600;
    color: var(--fc-text);
    background: none;
    border: 2px solid transparent;
    border-radius: 12px;
    text-align: left;
    cursor: pointer;
    white-space: nowrap;
  }
  .tab:hover {
    background: color-mix(in srgb, var(--fc-text) 6%, transparent);
  }
  .tab[aria-selected='true'] {
    background: var(--ev-soft);
    color: var(--ev-soft-text);
  }
  .icon {
    font-size: 1.15rem;
    width: 1.4rem;
    text-align: center;
  }
  .count {
    margin-left: auto;
    font-size: 0.8rem;
    font-weight: 600;
    opacity: 0.75;
  }
  .content {
    overflow-y: auto;
    padding: 0.7rem 1rem 1.2rem;
    display: flex;
    flex-direction: column;
    gap: 0.7rem;
    outline: none;
    overscroll-behavior: contain;
  }
  .panel-title {
    margin: 0;
    font-size: 1.1rem;
  }
  h4 {
    margin: 0.6rem 0 0;
    font-size: 1rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 0.5rem;
  }
  .big {
    min-height: 56px;
    font-size: 1rem;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.45rem;
  }
  .quick {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .toggle {
    min-height: 48px;
    padding: 0 0.9rem;
    font: inherit;
    font-weight: 600;
    color: var(--fc-text);
    background: var(--fc-bg);
    border: 1.5px solid var(--fc-border);
    border-radius: 999px;
    cursor: pointer;
  }
  .toggle[aria-pressed='true'] {
    background: var(--ev-soft);
    color: var(--ev-soft-text);
    border-color: var(--fc-primary);
  }
  .card-mission {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    padding: 0.7rem 0.8rem;
    border-radius: var(--fc-radius);
    background: var(--ev-soft);
    color: var(--ev-soft-text);
  }
  .row2 {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .row2 > * {
    flex: 1;
    min-height: 44px;
  }
  .mission-item {
    border-top: 1px solid var(--fc-border);
    padding-top: 0.6rem;
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .mission-item p {
    margin: 0;
  }
  .mission-row {
    display: flex;
    gap: 0.6rem;
    align-items: center;
    justify-content: space-between;
  }
  .unlock {
    color: var(--fc-muted);
  }
  .help {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .help-row {
    display: grid;
    grid-template-columns: minmax(8rem, 1fr) 1.4fr;
    gap: 0.6rem;
    padding: 0.35rem 0;
    border-bottom: 1px solid var(--fc-border);
  }
  .help dt {
    font-weight: 600;
  }
  .help dd {
    margin: 0;
  }
  .check {
    display: flex;
    gap: 0.6rem;
    align-items: flex-start;
    min-height: 48px;
    padding: 0.25rem 0;
  }
  .check input {
    width: 1.4rem;
    height: 1.4rem;
    margin-top: 0.1rem;
    flex: none;
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
  .foot {
    padding: 0.45rem 0.9rem calc(0.45rem + env(safe-area-inset-bottom));
    font-size: 0.85rem;
    border-top: 1px solid var(--fc-border);
  }
  /* Focus bien visible (clavier) ; plus épais quand on navigue à la manette. */
  .panel :global(:focus-visible) {
    outline: 3px solid var(--fc-primary);
    outline-offset: 2px;
  }
  .pad-nav .panel :global(:focus) {
    outline: 4px solid var(--fc-primary);
    outline-offset: 2px;
    box-shadow: 0 0 0 7px color-mix(in srgb, var(--fc-primary) 25%, transparent);
  }
  /* Téléphone en portrait ou écran étroit : onglets en bande horizontale au-dessus du contenu. */
  @media (max-width: 560px) {
    .body {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
    }
    .tabs {
      flex-direction: row;
      overflow-x: auto;
      border-right: none;
      border-bottom: 1px solid var(--fc-border);
    }
    .scrim {
      display: none;
    }
  }
  /* Téléphone à l'horizontale, peu de hauteur : en-tête plus compact. */
  @media (max-height: 460px) {
    h2 {
      font-size: 1.1rem;
    }
    .tabs {
      gap: 0;
      padding: 0.3rem;
    }
    .tab {
      min-height: 40px;
      font-size: 0.95rem;
    }
    .panel-title {
      display: none;
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .panel {
      animation: slide-in 0.16s ease-out;
    }
    @keyframes slide-in {
      from {
        transform: translateX(-24px);
        opacity: 0;
      }
    }
  }
</style>
