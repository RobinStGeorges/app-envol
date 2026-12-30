<script lang="ts">
  import Icon from './Icon.svelte';
  // Commandes tactiles : joystick sous le pouce gauche, bouton « battre des ailes » sous le pouce droit.
  // Le joystick apparaît là où le doigt se pose (plus confortable que fixe). La moitié droite de l'écran
  // (hors boutons) est un second joystick qui tourne la vue (araignée : vise le fil).
  import { readLookStick, readStick, NEUTRAL, type Controls } from './controls';

  let {
    invertY = false,
    canHover = false,
    walker = false,
    human = false,
    climber = false,
    perched = false,
    charge = 0,
    grab = null,
    cry = '',
    parler = null,
    onact,
    oncall,
    onstick,
    onflap,
    onhover,
    onland,
    onlook,
  }: {
    invertY?: boolean;
    canHover?: boolean;
    /** Chat : bouton « sauter » à la place de « battre des ailes », « courir » (maintenir), pas de « se poser ». */
    walker?: boolean;
    /** Personnage humain : bouton « sauter » ⤴️. */
    human?: boolean;
    /** Araignée : bouton 🕸️ (tirer / lâcher le fil) en plus. */
    climber?: boolean;
    perched?: boolean;
    /** Humains : saut chargé en cours (0..1), anneau autour du bouton « sauter ». */
    charge?: number;
    /** Bouton « saisir » ou « lâcher », ou rien à saisir. */
    grab?: 'saisir' | 'lacher' | null;
    /** Nom du cri (« Miauler »), vide pour un animal muet. */
    cry?: string;
    /** Quelqu'un est sur la carte : le bouton du cri devient celui du micro (fermé ou ouvert). */
    parler?: 'ferme' | 'ouvert' | null;
    onact?: (on: boolean) => void;
    oncall?: (on: boolean) => void;
    onstick: (c: Controls) => void;
    onflap: (on: boolean) => void;
    onhover?: (on: boolean) => void;
    onland?: (on: boolean) => void;
    /** Joystick de vue : vitesse de rotation [droite, haut]. */
    onlook?: (v: [number, number]) => void;
  } = $props();
  let hovering = $state(false);

  const RADIUS = 60;
  let pointer = $state<number | null>(null);
  let origin = $state({ x: 0, y: 0 });
  let knob = $state({ x: 0, y: 0 });
  let flapping = $state(false);

  function down(e: PointerEvent) {
    if (pointer !== null) return;
    pointer = e.pointerId;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    origin = { x: e.clientX, y: e.clientY };
    knob = { x: 0, y: 0 };
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== pointer) return;
    let dx = e.clientX - origin.x;
    let dy = e.clientY - origin.y;
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) {
      dx = (dx / len) * RADIUS;
      dy = (dy / len) * RADIUS;
    }
    knob = { x: dx, y: dy };
    onstick(readStick(dx, dy, RADIUS, invertY));
  }
  function up(e: PointerEvent) {
    if (e.pointerId !== pointer) return;
    pointer = null;
    knob = { x: 0, y: 0 };
    onstick(NEUTRAL);
  }
  // Joystick de vue (moitié droite).
  let lookPointer = $state<number | null>(null);
  let lookOrigin = $state({ x: 0, y: 0 });
  let lookKnob = $state({ x: 0, y: 0 });
  function lookDown(e: PointerEvent) {
    if (lookPointer !== null) return;
    lookPointer = e.pointerId;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    lookOrigin = { x: e.clientX, y: e.clientY };
    lookKnob = { x: 0, y: 0 };
  }
  function lookMove(e: PointerEvent) {
    if (e.pointerId !== lookPointer) return;
    let dx = e.clientX - lookOrigin.x;
    let dy = e.clientY - lookOrigin.y;
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) {
      dx = (dx / len) * RADIUS;
      dy = (dy / len) * RADIUS;
    }
    lookKnob = { x: dx, y: dy };
    onlook?.(readLookStick(dx, dy, RADIUS));
  }
  function lookUp(e: PointerEvent) {
    if (e.pointerId !== lookPointer) return;
    lookPointer = null;
    lookKnob = { x: 0, y: 0 };
    onlook?.([0, 0]);
  }
  function flap(on: boolean) {
    flapping = on;
    onflap(on);
  }
</script>

<div
  class="stick-zone"
  role="application"
  aria-label={walker ? "Joystick : glisser pour diriger le chat" : "Joystick : glisser pour diriger l'oiseau"}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={up}
>
  {#if pointer !== null}
    <div class="stick" style:left="{origin.x}px" style:top="{origin.y}px">
      <div class="knob" style:transform="translate({knob.x}px, {knob.y}px)"></div>
    </div>
  {:else}
    <p class="hint">Glisse ici pour diriger</p>
  {/if}
</div>

<div
  class="look-zone"
  role="application"
  aria-label={climber ? 'Joystick de vue : glisser pour viser avec le fil' : 'Joystick de vue : glisser pour regarder autour'}
  onpointerdown={lookDown}
  onpointermove={lookMove}
  onpointerup={lookUp}
  onpointercancel={lookUp}
>
  {#if lookPointer !== null}
    <div class="stick" style:left="{lookOrigin.x}px" style:top="{lookOrigin.y}px">
      <div class="knob" style:transform="translate({lookKnob.x}px, {lookKnob.y}px)"></div>
    </div>
  {/if}
</div>

<button
  class="flap"
  class:on={flapping}
  aria-label={walker || human ? 'Sauter' : 'Battre des ailes'}
  onpointerdown={(e) => {
    e.preventDefault();
    flap(true);
  }}
  onpointerup={() => flap(false)}
  onpointercancel={() => flap(false)}
  onpointerleave={() => flap(false)}
  oncontextmenu={(e) => e.preventDefault()}
>
  {#if human}<Icon nom="saut" taille="44px" />{:else if walker}🐾{:else}<Icon nom="aile" taille="46px" />{/if}
  {#if human && charge > 0}
    <svg class="charge" class:pret={charge > 0.97} viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="46" pathLength="100" stroke-dasharray="{charge * 100} 100" />
    </svg>
  {/if}
</button>

<div class="extra">
  {#if parler}{@render tap('micro', parler === 'ouvert' ? 'Fermer le micro' : 'Parler', oncall, parler === 'ouvert')}
  {:else if cry}{@render tap('crier', cry, oncall, false)}{/if}
  {#if grab}{@render tap(grab, grab === 'saisir' ? 'Saisir' : 'Lâcher', onact, true)}{/if}
  {#if climber}
  <button
    class="small-btn web"
    aria-label="Tirer ou lâcher le fil"
    onpointerdown={(e) => {
      e.preventDefault();
      onland?.(true);
    }}
    onpointerup={() => onland?.(false)}
    onpointercancel={() => onland?.(false)}
    onpointerleave={() => onland?.(false)}
    oncontextmenu={(e) => e.preventDefault()}
  >
    🕸️
  </button>
  {/if}
  {#if !walker}
  <button
    class="small-btn"
    aria-label={perched ? 'Repartir' : 'Se poser'}
    onpointerdown={(e) => {
      e.preventDefault();
      onland?.(true);
    }}
    onpointerup={() => onland?.(false)}
    onpointercancel={() => onland?.(false)}
    onpointerleave={() => onland?.(false)}
    oncontextmenu={(e) => e.preventDefault()}
  >
    <Icon nom={perched ? 'monter' : 'descendre'} taille="28px" />
  </button>
  {/if}
  {#if canHover || walker}
    <button
      class="small-btn"
      class:on={hovering}
      aria-label={walker ? 'Courir (appuyer pour basculer marche / course)' : 'Sur place (maintenir)'}
      aria-pressed={walker ? hovering : undefined}
      onpointerdown={(e) => {
        e.preventDefault();
        // Chat : bouton à bascule, pour pouvoir courir ET sauter avec deux doigts seulement (joystick + 🐾).
        hovering = walker ? !hovering : true;
        onhover?.(hovering);
      }}
      onpointerup={() => !walker && ((hovering = false), onhover?.(false))}
      onpointercancel={() => !walker && ((hovering = false), onhover?.(false))}
      onpointerleave={() => !walker && ((hovering = false), onhover?.(false))}
      oncontextmenu={(e) => e.preventDefault()}
    >
      {#if walker}🏃{:else}<Icon nom="surplace" taille="28px" />{/if}
    </button>
  {/if}
</div>

{#snippet tap(nom: 'saisir' | 'lacher' | 'crier' | 'micro', label: string, press: ((on: boolean) => void) | undefined, vif: boolean)}
  <button
    class="small-btn"
    class:on={vif}
    aria-label={label}
    onpointerdown={(e) => {
      e.preventDefault();
      press?.(true);
    }}
    onpointerup={() => press?.(false)}
    onpointercancel={() => press?.(false)}
    onpointerleave={() => press?.(false)}
    oncontextmenu={(e) => e.preventDefault()}
  >
    <Icon {nom} taille="28px" />
  </button>
{/snippet}

<style>
  .extra {
    position: absolute;
    right: max(1.2rem, env(safe-area-inset-right));
    bottom: calc(max(1.2rem, env(safe-area-inset-bottom)) + 100px);
    display: flex;
    gap: 0.6rem;
  }
  .small-btn {
    display: grid;
    place-items: center;
    width: 60px;
    height: 60px;
    font-size: 1.5rem;
    border-radius: 50%;
    color: var(--ev-creme);
    border: 2px solid rgba(255, 247, 234, 0.7);
    background: rgba(44, 49, 80, 0.28);
    box-shadow: 0 4px 14px rgba(44, 49, 80, 0.2);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .small-btn.web {
    width: 76px;
    height: 76px;
    font-size: 2rem;
  }
  .small-btn.on {
    color: var(--ev-encre);
    background: rgba(255, 182, 72, 0.85);
  }
  .stick-zone {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 55%;
    height: 70%;
    touch-action: none;
  }
  .look-zone {
    position: absolute;
    right: 0;
    bottom: 0;
    width: 45%;
    height: 82%;
    touch-action: none;
  }
  .hint {
    position: absolute;
    left: 1.2rem;
    bottom: 1.2rem;
    margin: 0;
    padding: 0.4rem 0.8rem;
    font-size: 0.9rem;
    color: var(--ev-encre);
    font-weight: 600;
    background: rgba(255, 247, 234, 0.75);
    border-radius: 999px;
    pointer-events: none;
  }
  .stick {
    position: fixed;
    width: 120px;
    height: 120px;
    margin: -60px 0 0 -60px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.18);
    border: 2px solid rgba(255, 255, 255, 0.5);
    pointer-events: none;
  }
  .knob {
    position: absolute;
    left: 35px;
    top: 35px;
    width: 50px;
    height: 50px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.75);
  }
  .flap {
    position: absolute;
    right: max(1.2rem, env(safe-area-inset-right));
    bottom: max(1.2rem, env(safe-area-inset-bottom));
    display: grid;
    place-items: center;
    width: 88px;
    height: 88px;
    font-size: 2.4rem;
    border-radius: 50%;
    color: var(--ev-creme);
    border: 2px solid rgba(255, 247, 234, 0.75);
    background: rgba(44, 49, 80, 0.3);
    box-shadow: 0 6px 18px rgba(44, 49, 80, 0.22);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .flap .charge {
    position: absolute;
    inset: -7px;
    width: calc(100% + 14px);
    height: calc(100% + 14px);
    transform: rotate(-90deg);
    pointer-events: none;
  }
  .flap .charge circle {
    fill: none;
    stroke: #ffb648;
    stroke-width: 7;
    stroke-linecap: round;
    filter: drop-shadow(0 0 4px rgba(255, 182, 72, 0.8));
  }
  .flap .charge.pret circle {
    stroke: #fff1d0;
  }
  .flap.on {
    color: var(--ev-encre);
    background: rgba(255, 182, 72, 0.9);
    transform: scale(0.94);
  }
</style>
