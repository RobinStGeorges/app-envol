<script lang="ts">
  // « Justine vole sur Le parc · Rejoindre » : les membres de la famille en train de jouer.
  import { birdById, DECORS } from './catalog';
  import { apercu } from './gridNav';
  import type { Presence } from '../famille/presence';

  let { enVol, onjoin }: { enVol: Presence[]; onjoin: (decor: string) => void } = $props();
  const carte = (id: string) => DECORS.find((d) => d.id === id)?.name;
</script>

{#if enVol.some((p) => carte(p.decor))}
  <ul class="en-vol ev-fondu" aria-label="En vol maintenant">
    {#each enVol as p (p.id)}
      {#if carte(p.decor)}
        <li>
          <img src={apercu('oiseau', birdById(p.bird).id)} alt="" width="52" height="39" />
          <span><strong>{p.name}</strong><small>{birdById(p.bird).name} · {carte(p.decor)}</small></span>
          <button class="fc-btn fc-btn-primary" aria-label="Rejoindre {p.name}" onclick={() => onjoin(p.decor)}>Rejoindre</button>
        </li>
      {/if}
    {/each}
  </ul>
{/if}

<style>
  .en-vol {
    display: grid;
    gap: 0.5rem;
    width: 100%;
    max-height: 34vh;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    padding: 0.4rem 0.5rem 0.4rem 0.6rem;
    text-align: left;
    color: var(--fc-text);
    background: var(--ev-panneau);
    border-radius: 18px;
    box-shadow: var(--fc-shadow);
  }
  span {
    display: grid;
    flex: 1;
    min-width: 0;
    line-height: 1.25;
  }
  strong,
  small {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  small {
    color: var(--fc-muted);
  }
  button {
    min-height: 48px;
  }
</style>
