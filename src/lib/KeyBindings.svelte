<script lang="ts">
  // Sous-menu « Association des touches » (menu pause) : clavier et manette.
  // On clique sur un emplacement, puis on appuie sur la nouvelle touche ou le nouveau bouton.
  import { onMount } from 'svelte';
  import { ACTION_LABELS, ACTIONS, DEFAULT_BINDINGS, SLOTS, XBOX, assign, type Action, type Bindings } from './controls';
  import { keyLabel, loadKeyboardLayout, padLabel } from './keyLabels';
  import { watchPadButtons } from './padMenu';

  let {
    bindings,
    padConnected = false,
    onchange,
    onback,
  }: { bindings: Bindings; padConnected?: boolean; onchange: (b: Bindings) => void; onback: () => void } = $props();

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
  <h2>Association des touches</h2>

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

  <div class="actions">
    <button class="fc-btn" onclick={() => ((capture = null), onchange(DEFAULT_BINDINGS))}>Réinitialiser</button>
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
</style>
