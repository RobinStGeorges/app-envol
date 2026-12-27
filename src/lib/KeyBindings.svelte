<script lang="ts">
  // Réglages du menu pause, une rubrique à la fois (`section`) : caméra, vol, son, image, monde, touches.
  // Touches : on clique sur un emplacement, puis on appuie sur la nouvelle touche ou le nouveau bouton.
  // La navigation (onglets, manette, Échap) est gérée par PauseMenu.svelte ; ici, seulement la capture.
  import { onMount } from 'svelte';
  import { ACTION_LABELS, ACTIONS, DEFAULT_BINDINGS, SLOTS, assign, type Action, type Bindings } from './controls';
  import { keyLabel, loadKeyboardLayout, padLabel } from './keyLabels';
  import { watchPadButtons } from './padMenu';
  import { CAMERA_LIMITS, DEFAULTS, QUALITIES, RESOLUTIONS, SPEED_LIMITS, type AudioSettings, type CameraSettings, type MondeSettings, type Quality, type Resolution, type SpeedSettings } from './settings';

  let {
    section,
    bindings,
    onchange,
    oncapture,
    camera,
    baseFov,
    oncamera,
    audio,
    onaudio,
    speed,
    onspeed,
    baseSpeed,
    walker = false,
    keys = true,
    monde,
    onmonde,
    resolution,
    onresolution,
    quality,
    phone = false,
    onquality,
  }: {
    section: 'camera' | 'vol' | 'son' | 'image' | 'monde' | 'touches';
    bindings: Bindings;
    onchange: (b: Bindings) => void;
    /** Une capture de touche commence ou finit (le menu laisse alors la manette et Échap tranquilles). */
    oncapture?: (active: boolean) => void;
    camera: CameraSettings;
    /** Champ de vision par défaut de l'oiseau (pour afficher la valeur réelle). */
    baseFov: number;
    oncamera: (c: CameraSettings) => void;
    audio: AudioSettings;
    onaudio: (a: AudioSettings) => void;
    speed: SpeedSettings;
    onspeed: (v: SpeedSettings) => void;
    /** Vitesse naturelle de l'animal (m/s), pour afficher des km/h. */
    baseSpeed: number;
    walker?: boolean;
    /** Afficher l'association des touches (pas sur téléphone sans manette). */
    keys?: boolean;
    monde: MondeSettings;
    onmonde: (m: MondeSettings) => void;
    resolution: Resolution;
    onresolution: (r: Resolution) => void;
    /** Qualité des graphismes (bas / normal / max) ; la changer relance la partie. */
    quality?: Quality;
    phone?: boolean;
    onquality?: (q: Quality) => void;
  } = $props();
  const Q_LABEL: Record<Quality, string> = { bas: 'Bas', normal: 'Normal', max: 'Max' };
  const Q_HELP: Record<Quality, string> = {
    bas: 'Style dessiné, le plus léger : pas d’ombres, décor simplifié.',
    normal: 'Graphismes réalistes allégés : ciel, vrais arbres, herbe, eau, ombres du soleil. Pour le téléphone et les petits PC.',
    max: 'Réaliste au complet : brume, halo, forêts plus denses (PC avec carte graphique).',
  };
  const RES_LABEL: Record<Resolution, string> = { basse: 'Basse', moyenne: 'Moyenne', haute: 'Haute' };
  const RES_HELP: Record<Resolution, string> = {
    basse: 'Image moins fine, 60 images/s au plus : la batterie dure le plus longtemps.',
    moyenne: 'Bon compromis : image un peu moins fine, 60 images/s au plus.',
    haute: 'Image la plus fine (pleine résolution de l’écran), sans limite d’images par seconde.',
  };

  const kmh = (ms: number) => Math.round(ms * 3.6);
  const maxKmh = $derived(kmh(baseSpeed * speed.cruise * (walker ? (4.2 * speed.max) / 2.2 : speed.max)));
  const fovNow = $derived(Math.round(Math.min(110, Math.max(30, baseFov + camera.fov))));

  type Capture = { kind: 'keys' | 'pad'; action: Action; slot: number };
  let capture = $state<Capture | null>(null);
  $effect(() => oncapture?.(!!capture));
  /** Caractère vu à l'association (pour afficher « Z » plutôt que « W » sur un clavier AZERTY sans carte). */
  let hints = $state<Record<string, string>>({});
  let layoutReady = $state(0);

  const slots = Array.from({ length: SLOTS }, (_, i) => i);
  const isCapturing = (kind: Capture['kind'], action: Action, slot: number) =>
    capture?.kind === kind && capture.action === action && capture.slot === slot;

  function set(kind: 'keys' | 'pad', value: string | number | null) {
    if (!capture) return;
    onchange(assign(bindings, kind, capture.action, capture.slot, value as never));
    capture = null;
  }

  onMount(() => {
    loadKeyboardLayout().then(() => (layoutReady += 1));

    // Écoute en phase de capture : la touche choisie ne doit pas déclencher autre chose (pause, vol…).
    const onKey = (e: KeyboardEvent) => {
      if (!capture) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === 'Escape') capture = null;
      else if (capture.kind === 'keys') {
        if (e.code === 'Delete' || e.code === 'Backspace') set('keys', null);
        else {
          if (e.key) hints = { ...hints, [e.code]: e.key };
          set('keys', e.code);
        }
      } else if (e.code === 'Delete' || e.code === 'Backspace') set('pad', null);
    };
    window.addEventListener('keydown', onKey, true);

    const stopPad = watchPadButtons((b) => {
      if (capture?.kind === 'pad') set('pad', b);
    });

    return () => {
      window.removeEventListener('keydown', onKey, true);
      stopPad();
    };
  });

  const keyName = (code: string) => {
    void layoutReady; // se recalcule quand la disposition du clavier est connue
    return keyLabel(code, hints[code]);
  };
</script>

<div class="stack reglages">
  {#if section === 'camera'}
    <label class="range">
      <span>Champ de vision <strong>{fovNow}°</strong></span>
      <input type="range" min={CAMERA_LIMITS.fov[0]} max={CAMERA_LIMITS.fov[1]} step="1" value={camera.fov} aria-valuetext="{fovNow} degrés"
        oninput={(e) => oncamera({ ...camera, fov: +e.currentTarget.value })} />
    </label>
    <label class="range">
      <span>Distance de la caméra <strong>×{camera.distance.toFixed(1).replace('.', ',')}</strong></span>
      <input type="range" min={CAMERA_LIMITS.distance[0]} max={CAMERA_LIMITS.distance[1]} step="0.1" value={camera.distance} aria-valuetext="fois {camera.distance.toFixed(1).replace('.', ',')}"
        oninput={(e) => oncamera({ ...camera, distance: +e.currentTarget.value })} />
    </label>
    <label class="range">
      <span>Hauteur de la caméra <strong>{Math.round(camera.height)}°</strong></span>
      <input type="range" min={CAMERA_LIMITS.height[0]} max={CAMERA_LIMITS.height[1]} step="1" value={camera.height} aria-valuetext="{Math.round(camera.height)} degrés"
        oninput={(e) => oncamera({ ...camera, height: +e.currentTarget.value })} />
    </label>
    <p class="fc-muted small">La scène reste visible à droite : les changements s'y voient tout de suite.</p>
    <button class="fc-btn" onclick={() => oncamera({ ...DEFAULTS.camera })}>↺ Valeurs par défaut</button>
  {:else if section === 'vol'}
    <label class="range">
      <span>{walker ? 'Vitesse de marche' : 'Vitesse de croisière'} <strong>{kmh(baseSpeed * speed.cruise)} km/h</strong></span>
      <input type="range" min={SPEED_LIMITS.cruise[0]} max={SPEED_LIMITS.cruise[1]} step="0.05" value={speed.cruise} aria-valuetext="{kmh(baseSpeed * speed.cruise)} kilomètres heure"
        oninput={(e) => onspeed({ ...speed, cruise: +e.currentTarget.value })} />
    </label>
    <label class="range">
      <span>{walker ? 'Vitesse de course' : 'Vitesse maximale (piqué, battements)'} <strong>{maxKmh} km/h</strong></span>
      <input type="range" min={SPEED_LIMITS.max[0]} max={SPEED_LIMITS.max[1]} step="0.05" value={speed.max} aria-valuetext="{maxKmh} kilomètres heure"
        oninput={(e) => onspeed({ ...speed, max: +e.currentTarget.value })} />
    </label>
    <p class="fc-muted small">Pour tous les animaux, en proportion de leur vitesse naturelle.</p>
    {#if !walker}
      <label class="check">
        <input type="checkbox" checked={speed.airmode} onchange={(e) => onspeed({ ...speed, airmode: e.currentTarget.checked })} />
        <span>Airmode <span class="fc-muted small">(pas de looping automatique ni de remise à plat : tant que « monter » ou « descendre » est appuyé, l'oiseau tourne son nez, jusqu'au tour complet)</span></span>
      </label>
    {/if}
    <button class="fc-btn" onclick={() => onspeed({ ...DEFAULTS.speed, airmode: speed.airmode })}>↺ Vitesses par défaut</button>
  {:else if section === 'son'}
    <label class="check">
      <input type="checkbox" checked={audio.muted} onchange={(e) => onaudio({ ...audio, muted: e.currentTarget.checked })} />
      <span>Couper tout le son</span>
    </label>
    <label class="range" class:dim={audio.muted}>
      <span>Musique d'ambiance <strong>{Math.round(audio.music * 100)} %</strong></span>
      <input type="range" min="0" max="1" step="0.05" value={audio.music} aria-valuetext="{Math.round(audio.music * 100)} pour cent"
        oninput={(e) => onaudio({ ...audio, music: +e.currentTarget.value, muted: false })} />
    </label>
    <label class="range" class:dim={audio.muted}>
      <span>Sons de la nature <strong>{Math.round(audio.nature * 100)} %</strong></span>
      <input type="range" min="0" max="1" step="0.05" value={audio.nature} aria-valuetext="{Math.round(audio.nature * 100)} pour cent"
        oninput={(e) => onaudio({ ...audio, nature: +e.currentTarget.value, muted: false })} />
    </label>
    <label class="range" class:dim={audio.muted}>
      <span>{walker ? 'Bruits de pas' : "Battements d'ailes"} <strong>{Math.round(audio.effects * 100)} %</strong></span>
      <input type="range" min="0" max="1" step="0.05" value={audio.effects} aria-valuetext="{Math.round(audio.effects * 100)} pour cent"
        oninput={(e) => onaudio({ ...audio, effects: +e.currentTarget.value, muted: false })} />
    </label>
  {:else if section === 'image'}
    {#if quality && onquality}
      <h4 class="sub">Qualité des graphismes</h4>
      <div class="seg" role="radiogroup" aria-label="Qualité des graphismes">
        {#each QUALITIES as q (q)}
          <button class="fc-btn" class:on={quality === q} role="radio" aria-checked={quality === q} disabled={q === 'max' && phone} onclick={() => onquality(q)}
            >{Q_LABEL[q]}{q === 'max' && phone ? ' (PC)' : ''}</button
          >
        {/each}
      </div>
      <p class="fc-muted small">{Q_HELP[quality]} Changer la qualité relance la partie.</p>
      <h4 class="sub">Résolution</h4>
    {/if}
    <div class="seg" role="radiogroup" aria-label="Résolution">
      {#each RESOLUTIONS as r (r)}
        <button class="fc-btn" class:on={resolution === r} role="radio" aria-checked={resolution === r} onclick={() => onresolution(r)}>{RES_LABEL[r]}</button>
      {/each}
    </div>
    <p class="fc-muted small">{RES_HELP[resolution]}</p>
  {:else if section === 'monde'}
    <label class="check">
      <input type="checkbox" checked={monde.cycle} onchange={(e) => onmonde({ ...monde, cycle: e.currentTarget.checked })} />
      <span>Heure qui passe <span class="fc-muted small">(aube, jour, crépuscule, nuit étoilée — un jour dure 20 min)</span></span>
    </label>
    <label class="check">
      <input type="checkbox" checked={monde.meteo} onchange={(e) => onmonde({ ...monde, meteo: e.currentTarget.checked })} />
      <span>Météo changeante <span class="fc-muted small">(voile, nuages, brume, petite pluie)</span></span>
    </label>
    <label class="check">
      <input type="checkbox" checked={monde.faune} onchange={(e) => onmonde({ ...monde, faune: e.currentTarget.checked })} />
      <span>Animaux sauvages <span class="fc-muted small">(oiseaux en vol, chevreuils, lapins, papillons… s'applique à la prochaine partie)</span></span>
    </label>
  {:else if section === 'touches' && keys}
    <div class="table" role="table" aria-label="Touches associées à chaque action">
      <div class="row head" role="row">
        <span role="columnheader">Action</span>
        <span role="columnheader">Clavier</span>
        <span role="columnheader">Manette</span>
      </div>
      {#each ACTIONS as action (action)}
        <div class="row" role="row">
          <span class="name" role="rowheader">{ACTION_LABELS[action]}</span>
          <span class="cells" role="cell">
            {#each slots as slot (slot)}
              {@const code = bindings.keys[action][slot]}
              <button
                class="slot"
                class:capturing={isCapturing('keys', action, slot)}
                aria-label="{ACTION_LABELS[action]}, clavier, touche {slot + 1} : {code ? keyName(code) : 'aucune'}. Modifier"
                onclick={() => (capture = { kind: 'keys', action, slot })}
              >
                {isCapturing('keys', action, slot) ? 'Appuie…' : code ? keyName(code) : '—'}
              </button>
            {/each}
          </span>
          <span class="cells" role="cell">
            {#each slots as slot (slot)}
              {@const b = bindings.pad[action][slot]}
              <button
                class="slot"
                class:capturing={isCapturing('pad', action, slot)}
                aria-label="{ACTION_LABELS[action]}, manette, bouton {slot + 1} : {b !== undefined ? padLabel(b) : 'aucun'}. Modifier"
                onclick={() => (capture = { kind: 'pad', action, slot })}
              >
                {isCapturing('pad', action, slot) ? 'Appuie…' : b !== undefined ? padLabel(b) : '—'}
              </button>
            {/each}
          </span>
        </div>
      {/each}
    </div>

    {#if capture}
      <p class="hint" role="status">
        {capture.kind === 'keys' ? 'Appuie sur une touche du clavier' : 'Appuie sur un bouton de la manette'} pour « {ACTION_LABELS[capture.action]} ».
        <br />Échap pour annuler · Suppr pour vider l'emplacement
      </p>
    {:else}
      <p class="fc-muted small">
        Choisis un emplacement puis appuie sur la nouvelle touche. Une touche déjà utilisée est retirée de l'autre action.
        Échap met toujours en pause, et le bouton Menu de la manette aussi.
      </p>
    {/if}

    <div class="stick">
      <span>Diriger avec</span>
      <div class="seg" role="group" aria-label="Stick qui dirige l'oiseau">
        <button aria-pressed={bindings.stick === 'left'} onclick={() => onchange({ ...bindings, stick: 'left' })}>Stick gauche</button>
        <button aria-pressed={bindings.stick === 'right'} onclick={() => onchange({ ...bindings, stick: 'right' })}>Stick droit</button>
      </div>
    </div>
    <button class="fc-btn" onclick={() => ((capture = null), onchange(DEFAULT_BINDINGS))}>↺ Réinitialiser les touches</button>
  {/if}
</div>

<style>
  .reglages {
    gap: 0.6rem;
    text-align: left;
  }
  .dim {
    opacity: 0.5;
  }
  .range {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .range span {
    display: flex;
    justify-content: space-between;
  }
  .range input {
    width: 100%;
    min-height: 40px;
    accent-color: var(--fc-primary);
  }
  .table {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .row {
    display: grid;
    grid-template-columns: minmax(7.5rem, 1fr) 2fr 2fr;
    gap: 0.4rem;
    align-items: center;
  }
  .row.head {
    font-size: 0.85rem;
    color: var(--fc-muted);
  }
  .name {
    font-weight: 600;
  }
  .cells {
    display: flex;
    gap: 0.3rem;
  }
  .slot {
    flex: 1;
    min-width: 0;
    min-height: 44px;
    padding: 0 0.4rem;
    font: inherit;
    font-size: 0.92rem;
    color: var(--fc-text);
    background: var(--fc-bg);
    border: 1.5px solid var(--fc-border);
    border-radius: 10px;
    cursor: pointer;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .slot:hover {
    border-color: var(--fc-primary);
  }
  .slot.capturing {
    border: 2px solid var(--fc-primary);
    background: var(--ev-soft);
    color: var(--ev-soft-text);
    animation: pulse 1s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.6;
    }
  }
  .hint {
    margin: 0;
    padding: 0.6rem 0.8rem;
    text-align: center;
    background: var(--ev-soft);
    color: var(--ev-soft-text);
    border-radius: 12px;
  }
  .small {
    font-size: 0.85rem;
    margin: 0;
  }
  .stick {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
  }
  .seg {
    display: flex;
    gap: 0.4rem;
    flex: 1;
  }
  .seg button {
    flex: 1;
    min-height: 44px;
    font: inherit;
    font-weight: 600;
    color: var(--fc-text);
    background: var(--fc-surface);
    border: 1.5px solid var(--fc-border);
    border-radius: 12px;
    cursor: pointer;
  }
  .seg button[aria-pressed='true'] {
    background: var(--ev-soft);
    color: var(--ev-soft-text);
    border: 2px solid var(--fc-primary);
  }
  .sub {
    margin: 0.6rem 0 0.2rem;
    font-size: 0.95rem;
  }
  .seg {
    display: flex;
    gap: 0.4rem;
  }
  .seg .fc-btn {
    flex: 1;
  }
  .seg .on {
    background: var(--fc-primary);
    color: var(--fc-primary-text);
    border-color: var(--fc-primary);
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
</style>
