<script lang="ts">
  // Commandes tactiles : joystick sous le pouce gauche, bouton « battre des ailes » sous le pouce droit.
  // Le joystick apparaît là où le doigt se pose (plus confortable que fixe).
  import { readStick, NEUTRAL, type Controls } from './controls';

  let {
    invertY = false,
    canHover = false,
    perched = false,
    onstick,
    onflap,
    onhover,
    onland,
  }: {
    invertY?: boolean;
    canHover?: boolean;
    perched?: boolean;
    onstick: (c: Controls) => void;
    onflap: (on: boolean) => void;
    onhover?: (on: boolean) => void;
    onland?: (on: boolean) => void;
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
  function flap(on: boolean) {
    flapping = on;
    onflap(on);
  }
</script>

<div
  class="stick-zone"
  role="application"
  aria-label="Joystick : glisser pour diriger l'oiseau"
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

<button
  class="flap"
  class:on={flapping}
  aria-label="Battre des ailes"
  onpointerdown={(e) => {
    e.preventDefault();
    flap(true);
  }}
  onpointerup={() => flap(false)}
  onpointercancel={() => flap(false)}
  onpointerleave={() => flap(false)}
  oncontextmenu={(e) => e.preventDefault()}
>
  🪽
</button>

<div class="extra">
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
    {perched ? '⬆️' : '⬇️'}
  </button>
  {#if canHover}
    <button
      class="small-btn"
      class:on={hovering}
      aria-label="Sur place (maintenir)"
      onpointerdown={(e) => {
        e.preventDefault();
        hovering = true;
        onhover?.(true);
      }}
      onpointerup={() => ((hovering = false), onhover?.(false))}
      onpointercancel={() => ((hovering = false), onhover?.(false))}
      onpointerleave={() => ((hovering = false), onhover?.(false))}
      oncontextmenu={(e) => e.preventDefault()}
    >
      ⏸️
    </button>
  {/if}
</div>

<style>
  .extra {
    position: absolute;
    right: max(1.2rem, env(safe-area-inset-right));
    bottom: calc(max(1.2rem, env(safe-area-inset-bottom)) + 100px);
    display: flex;
    gap: 0.6rem;
  }
  .small-btn {
    width: 60px;
    height: 60px;
    font-size: 1.5rem;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.6);
    background: rgba(255, 255, 255, 0.22);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .small-btn.on {
    background: rgba(255, 255, 255, 0.5);
  }
  .stick-zone {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 55%;
    height: 70%;
    touch-action: none;
  }
  .hint {
    position: absolute;
    left: 1.2rem;
    bottom: 1.2rem;
    margin: 0;
    padding: 0.4rem 0.8rem;
    font-size: 0.9rem;
    color: #fff;
    background: rgba(0, 0, 0, 0.3);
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
    width: 88px;
    height: 88px;
    font-size: 2.4rem;
    border-radius: 50%;
    border: 2px solid rgba(255, 255, 255, 0.6);
    background: rgba(255, 255, 255, 0.22);
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  .flap.on {
    background: rgba(255, 255, 255, 0.5);
    transform: scale(0.94);
  }
</style>
