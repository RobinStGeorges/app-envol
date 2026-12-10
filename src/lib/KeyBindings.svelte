<script lang="ts">
  // Sous-menu « Paramètres » (menu pause) : caméra (champ de vision, distance) et association des touches.
  // Touches : on clique sur un emplacement, puis on appuie sur la nouvelle touche ou le nouveau bouton.
  import { onMount } from 'svelte';
  import { ACTION_LABELS, ACTIONS, DEFAULT_BINDINGS, SLOTS, XBOX, assign, type Action, type Bindings } from './controls';
  import { keyLabel, loadKeyboardLayout, padLabel } from './keyLabels';
  import { watchPadButtons } from './padMenu';
  import { CAMERA_LIMITS, DEFAULTS, RESOLUTIONS, SPEED_LIMITS, type AudioSettings, type CameraSettings, type MondeSettings, type Resolution, type SpeedSettings } from './settings';

  let {
    bindings,
    padConnected = false,
    onchange,
    onback,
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
  }: {
    bindings: Bindings;
    padConnected?: boolean;
    onchange: (b: Bindings) => void;
    onback: () => void;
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
  } = $props();
  const RES_LABEL: Record<Resolution, string> = { basse: 'Basse', moyenne: 'Moyenne', haute: 'Haute' };
  const RES_HELP: Record<Resolution, string> = {
    basse: 'Image moins fine, 60 images/s au plus : la batterie dure le plus longtemps.',
    moyenne: 'Bon compromis : image un peu moins fine, 60 images/s au plus.',
    haute: 'Image la plus fine (pleine résolution de l’écran), sans limite d’images par seconde.',
  };

  const kmh = (ms: number) => Math.round(ms * 3.6);
  const fovNow = $derived(Math.round(Math.min(110, Math.max(30, baseFov + camera.fov))));
  function stepCamera(k: keyof CameraSettings, d: number) {
    const [lo, hi] = CAMERA_LIMITS[k];
    const v = Math.round((camera[k] + d) * 10) / 10;
    oncamera({ ...camera, [k]: Math.min(hi, Math.max(lo, v)) });
  }

  type Capture = { kind: 'keys' | 'pad'; action: Action; slot: number };
  let capture = $state<Capture | null>(null);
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
      if (!capture) {
        if (e.code === 'Escape') {
          e.preventDefault();
          e.stopImmediatePropagation();
          onback();
        }
        return;
      }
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
      else if (!capture && b === XBOX.B) onback();
      else if (!capture && b === XBOX.LEFT) stepCamera('distance', -0.2);
      else if (!capture && b === XBOX.RIGHT) stepCamera('distance', 0.2);
      else if (!capture && b === XBOX.LB) stepCamera('fov', -5);
      else if (!capture && b === XBOX.RB) stepCamera('fov', 5);
      else if (!capture && b === XBOX.UP) stepCamera('height', 5);
      else if (!capture && b === XBOX.DOWN) stepCamera('height', -5);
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

<div class="fc-card stack bindings">
  <h2>Paramètres</h2>

  <section class="camera stack" aria-label="Caméra">
    <h3>Caméra</h3>
    <label class="range">
      <span>Champ de vision <strong>{fovNow}°</strong></span>
      <input type="range" min={CAMERA_LIMITS.fov[0]} max={CAMERA_LIMITS.fov[1]} step="1" value={camera.fov}
        oninput={(e) => oncamera({ ...camera, fov: +e.currentTarget.value })} />
    </label>
    <label class="range">
      <span>Distance caméra – oiseau <strong>×{camera.distance.toFixed(1).replace('.', ',')}</strong></span>
      <input type="range" min={CAMERA_LIMITS.distance[0]} max={CAMERA_LIMITS.distance[1]} step="0.1" value={camera.distance}
        oninput={(e) => oncamera({ ...camera, distance: +e.currentTarget.value })} />
    </label>
    <label class="range">
      <span>Hauteur de la caméra derrière l'oiseau <strong>{Math.round(camera.height)}°</strong></span>
      <input type="range" min={CAMERA_LIMITS.height[0]} max={CAMERA_LIMITS.height[1]} step="1" value={camera.height}
        oninput={(e) => oncamera({ ...camera, height: +e.currentTarget.value })} />
    </label>
    <div class="cam-foot">
      {#if padConnected}<span class="fc-muted small">Manette : LB / RB champ de vision · ← / → distance · ↑ / ↓ hauteur</span>{/if}
      <button class="link" onclick={() => oncamera({ ...DEFAULTS.camera })}>Valeurs par défaut</button>
    </div>
  </section>

  <section class="camera stack" aria-label="Vitesse">
    <h3>{walker ? 'Vitesse' : 'Vitesse et pilotage'}</h3>
    <label class="range">
      <span>{walker ? 'Vitesse de marche' : 'Vitesse de croisière'} <strong>{kmh(baseSpeed * speed.cruise)} km/h</strong></span>
      <input type="range" min={SPEED_LIMITS.cruise[0]} max={SPEED_LIMITS.cruise[1]} step="0.05" value={speed.cruise}
        oninput={(e) => onspeed({ ...speed, cruise: +e.currentTarget.value })} />
    </label>
    <label class="range">
      <span>{walker ? 'Vitesse de course' : 'Vitesse maximale (piqué, battements)'} <strong>{kmh(baseSpeed * speed.cruise * (walker ? 4.2 * speed.max / 2.2 : speed.max))} km/h</strong></span>
      <input type="range" min={SPEED_LIMITS.max[0]} max={SPEED_LIMITS.max[1]} step="0.05" value={speed.max}
        oninput={(e) => onspeed({ ...speed, max: +e.currentTarget.value })} />
    </label>
    <div class="cam-foot">
      <span class="fc-muted small">Pour tous les animaux, en proportion de leur vitesse naturelle.</span>
      <button class="link" onclick={() => onspeed({ ...DEFAULTS.speed, airmode: speed.airmode })}>Valeurs par défaut</button>
    </div>
    {#if !walker}
      <label class="check">
        <input type="checkbox" checked={speed.airmode} onchange={(e) => onspeed({ ...speed, airmode: e.currentTarget.checked })} />
        <span>Airmode <span class="fc-muted small">(pas de looping automatique ni de remise à plat : tant que « monter » ou « descendre » est appuyé, l'oiseau tourne son nez, jusqu'au tour complet)</span></span>
      </label>
    {/if}
  </section>

  <section class="camera stack" aria-label="Son">
    <h3>Son</h3>
    <label class="range">
      <span>Musique d'ambiance <strong>{Math.round(audio.music * 100)} %</strong></span>
      <input type="range" min="0" max="1" step="0.05" value={audio.music}
        oninput={(e) => onaudio({ ...audio, music: +e.currentTarget.value })} />
    </label>
    <label class="range">
      <span>Sons de la nature <strong>{Math.round(audio.nature * 100)} %</strong></span>
      <input type="range" min="0" max="1" step="0.05" value={audio.nature}
        oninput={(e) => onaudio({ ...audio, nature: +e.currentTarget.value })} />
    </label>
    <label class="range">
      <span>{walker ? 'Bruits de pas' : "Battements d'ailes"} <strong>{Math.round(audio.effects * 100)} %</strong></span>
      <input type="range" min="0" max="1" step="0.05" value={audio.effects}
        oninput={(e) => onaudio({ ...audio, effects: +e.currentTarget.value })} />
    </label>
  </section>

  <section class="camera stack" aria-label="Image">
    <h3>Image</h3>
    <div class="seg" role="radiogroup" aria-label="Résolution">
      {#each RESOLUTIONS as r (r)}
        <button class="fc-btn" class:on={resolution === r} role="radio" aria-checked={resolution === r} onclick={() => onresolution(r)}>{RES_LABEL[r]}</button>
      {/each}
    </div>
    <p class="fc-muted small">{RES_HELP[resolution]}</p>
  </section>

  <section class="camera stack" aria-label="Monde">
    <h3>Monde</h3>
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
  </section>

  {#if keys}
  <h3>Association des touches</h3>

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
      Clique sur un emplacement puis appuie sur la nouvelle touche. Une touche déjà utilisée est retirée de l'autre action.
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

  {/if}

  <div class="actions">
    {#if keys}<button class="fc-btn" onclick={() => ((capture = null), onchange(DEFAULT_BINDINGS))}>Réinitialiser les touches</button>{/if}
    <button class="fc-btn fc-btn-primary" onclick={onback}>Retour</button>
  </div>
  {#if padConnected && !capture}
    <p class="fc-muted small">Manette : B pour revenir</p>
  {/if}
</div>

<style>
  .bindings {
    width: min(620px, 100%);
    max-height: calc(100dvh - 2rem);
    overflow-y: auto;
    text-align: left;
  }
  h2 {
    text-align: center;
  }
  h3 {
    margin: 0.4rem 0 0;
    font-size: 1.05rem;
  }
  .camera {
    gap: 0.5rem;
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
  .cam-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .link {
    margin-left: auto;
    min-height: 40px;
    font: inherit;
    font-size: 0.92rem;
    color: var(--fc-primary);
    background: none;
    border: none;
    cursor: pointer;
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
  .actions {
    display: flex;
    gap: 0.6rem;
  }
  .actions > * {
    flex: 1;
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
