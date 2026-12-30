<script lang="ts">
  // Écran titre (charte) : la maison au soleil couchant en fond, une mésange qui passe, le titre et un seul
  // bouton « Jouer ». Clavier : Entrée ou Espace ; manette : A ou Menu.
  import { onMount } from 'svelte';
  import { assetUrl } from './assets';
  import { XBOX } from './controls';
  import { watchPadButtons } from './padMenu';
  import Icon from './Icon.svelte';

  import EnVol from './EnVol.svelte';
  import type { Presence } from '../famille/presence';

  let { onplay, enVol = [], onjoin }: { onplay: () => void; enVol?: Presence[]; onjoin?: (decor: string) => void } = $props();
  let pad = $state(false);
  let btn = $state<HTMLButtonElement>();

  onMount(() => {
    // Clavier et manette : le bouton est prêt (repère visible) ; au doigt, pas de cadre de sélection.
    if (!matchMedia('(pointer: coarse)').matches) btn?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // Entrée sur « Rejoindre » ou « Portail » : c'est ce bouton-là qui répond.
      const t = e.target as HTMLElement | null;
      if (t !== btn && t?.closest?.('button, a')) return;
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') {
        e.preventDefault();
        onplay();
      }
    };
    window.addEventListener('keydown', onKey);
    const stop = watchPadButtons(
      (b) => {
        if (b === XBOX.A || b === XBOX.MENU) onplay();
      },
      (c) => (pad = c),
    );
    return () => {
      window.removeEventListener('keydown', onKey);
      stop();
    };
  });
</script>

<div class="titre">
  <img class="fond" src={assetUrl('apercus/titre-maison.webp')} alt="" />
  <div class="voile" aria-hidden="true"></div>
  <a class="portail" href="/"><Icon nom="retour" /> Portail</a>

  <!-- Une mésange bleue qui traverse le ciel en battant des ailes. -->
  <div class="vol" aria-hidden="true">
    <svg class="oiseau" viewBox="0 0 64 40">
      <path class="aile arriere" d="M30 20 C 24 8, 14 4, 6 6 C 14 10, 20 15, 26 22 Z" fill="#2b4f8a" />
      <path d="M10 22 C 6 23, 2 22, 0 20 C 4 26, 10 27, 16 25 Z" fill="#3a6cb8" />
      <ellipse cx="30" cy="23" rx="15" ry="9" fill="#7d9b4a" />
      <path d="M18 25 C 24 33, 38 33, 44 26 C 38 28, 26 29, 18 25 Z" fill="#f1d23a" />
      <ellipse cx="33" cy="26" rx="11" ry="5.5" fill="#f1d23a" />
      <circle cx="45" cy="18" r="7.5" fill="#f6f6f2" />
      <path d="M38.5 15.5 C 41 10, 49 9.5, 52.5 15 C 48 13.5, 43 13.5, 38.5 15.5 Z" fill="#2f6fd0" />
      <path d="M39 18.5 L 52 17.5" stroke="#1d2340" stroke-width="2" stroke-linecap="round" />
      <circle cx="47.5" cy="17.6" r="1.25" fill="#1d2340" />
      <circle cx="47.9" cy="17.2" r="0.45" fill="#ffffff" />
      <path d="M52 18.5 L 56.5 19.6 L 52 20.8 Z" fill="#2b2b2b" />
      <path class="aile avant" d="M31 19 C 27 5, 17 0, 8 1 C 17 7, 22 13, 27 22 Z" fill="#3f78c9" />
      <path class="aile avant" d="M20 7 C 23 10, 25.5 14, 27 19" stroke="#f2f2ee" stroke-width="1.6" fill="none" stroke-linecap="round" />
    </svg>
  </div>

  <div class="centre">
   <div class="ev-fondu" class:en-famille={!!onjoin && enVol.length > 0}>
    <p class="sur">Le Petit Perchoir</p>
    <h1>Envol</h1>
    <p class="sous">Incarne un oiseau et vole librement</p>
    <button bind:this={btn} class="jouer" onclick={onplay}><Icon nom="jouer" /> Jouer</button>
    {#if onjoin && enVol.length}<div class="famille"><EnVol {enVol} {onjoin} /></div>{/if}
    {#if pad}<p class="aide"><Icon nom="manette" /> A pour jouer</p>{/if}
   </div>
  </div>
</div>

<style>
  .famille {
    width: min(380px, 88vw);
    margin: 1.1rem auto 0;
  }
  /* Téléphone à l'horizontale : le titre laisse la place aux membres de la famille. */
  @media (max-height: 480px) {
    .en-famille .sur,
    .en-famille .sous {
      display: none;
    }
    .famille {
      margin-top: 0.7rem;
    }
  }
  .titre {
    position: fixed;
    inset: 0;
    overflow: hidden;
    color: var(--ev-creme);
    background: #3b3f6e;
  }
  .fond {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 60% 50%;
    animation: zoom 38s ease-in-out infinite alternate;
  }
  @keyframes zoom {
    from {
      transform: scale(1.02);
    }
    to {
      transform: scale(1.1) translateX(-1.5%);
    }
  }
  .voile {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(ellipse 70% 45% at 50% 38%, rgba(44, 49, 80, 0.32), transparent 70%),
      linear-gradient(180deg, rgba(44, 49, 80, 0.15) 0%, transparent 35%, transparent 60%, rgba(44, 49, 80, 0.45) 100%);
  }
  .portail {
    position: absolute;
    top: max(0.8rem, env(safe-area-inset-top));
    left: max(0.8rem, env(safe-area-inset-left));
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 44px;
    padding: 0 0.9rem;
    border-radius: 999px;
    color: var(--ev-encre);
    background: rgba(255, 247, 234, 0.85);
    font-weight: 700;
    text-decoration: none;
    box-shadow: 0 4px 14px rgba(44, 49, 80, 0.18);
  }
  .centre {
    position: absolute;
    left: 50%;
    top: 46%;
    transform: translate(-50%, -50%);
    width: min(92vw, 640px);
    text-align: center;
  }
  .sur {
    margin: 0;
    font-family: var(--ev-titre);
    font-weight: 500;
    font-size: clamp(0.95rem, 2.4vw, 1.2rem);
    letter-spacing: 0.18em;
    text-transform: uppercase;
    opacity: 0.92;
    text-shadow: 0 2px 10px rgba(44, 49, 80, 0.5);
  }
  h1 {
    margin: 0.1rem 0 0;
    font-size: clamp(4rem, 15vw, 8.5rem);
    line-height: 1;
    color: #fffaf0;
    text-shadow:
      0 3px 0 rgba(243, 154, 30, 0.55),
      0 10px 34px rgba(44, 49, 80, 0.55);
  }
  .sous {
    margin: 0.6rem 0 1.6rem;
    font-size: clamp(1rem, 2.6vw, 1.25rem);
    font-weight: 600;
    text-shadow: 0 2px 10px rgba(44, 49, 80, 0.6);
  }
  .jouer {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.6rem;
    min-width: 13rem;
    min-height: 64px;
    padding: 0 2.2rem;
    border: none;
    border-radius: 999px;
    font: 600 1.6rem var(--ev-titre);
    color: var(--ev-encre);
    background: linear-gradient(180deg, #ffc76a, var(--ev-accent));
    box-shadow:
      0 4px 0 var(--ev-accent-fort),
      0 14px 34px rgba(44, 49, 80, 0.35);
    cursor: pointer;
    transition: transform 0.12s ease;
  }
  .jouer:hover,
  .jouer:focus-visible {
    transform: translateY(-2px) scale(1.03);
  }
  .jouer:focus-visible {
    outline: 3px solid var(--ev-creme);
    outline-offset: 4px;
  }
  .aide {
    margin: 1rem 0 0;
    display: inline-flex;
    gap: 0.4rem;
    align-items: center;
    font-weight: 700;
    text-shadow: 0 2px 8px rgba(44, 49, 80, 0.6);
  }
  .vol {
    position: absolute;
    left: 0;
    top: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    animation: traverse 16s linear infinite;
    animation-delay: 1.2s;
  }
  .oiseau {
    position: absolute;
    width: clamp(46px, 7vw, 74px);
    filter: drop-shadow(0 4px 6px rgba(44, 49, 80, 0.25));
  }
  .aile {
    transform-box: fill-box;
    transform-origin: 90% 95%;
    animation: bat 0.24s ease-in-out infinite alternate;
  }
  .arriere {
    animation-delay: -0.05s;
    opacity: 0.85;
  }
  @keyframes bat {
    from {
      transform: rotate(-14deg) scaleY(1);
    }
    to {
      transform: rotate(26deg) scaleY(0.35);
    }
  }
  /* La mésange file de gauche à droite en ondulant (vol bondissant), puis repart un peu plus tard. */
  @keyframes traverse {
    0% {
      transform: translate(-12vw, 22vh);
    }
    15% {
      transform: translate(12vw, 17vh);
    }
    30% {
      transform: translate(36vw, 21vh);
    }
    45% {
      transform: translate(60vw, 15vh);
    }
    60% {
      transform: translate(86vw, 19vh);
    }
    68%,
    100% {
      transform: translate(112vw, 14vh);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .fond,
    .vol,
    .aile {
      animation: none;
    }
    .vol {
      display: none;
    }
  }
</style>
