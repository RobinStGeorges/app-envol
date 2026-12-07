<script lang="ts">
  // Le jeu proprement dit (accueil + vol), sans dépendance à la session :
  // utilisé par l'app (derrière Gate) et par le bac à sable de dev.
  import { onMount } from 'svelte';
  import { birdById, decorById } from './catalog';
  import { loadSettings, saveSettings, type Settings } from './settings';
  import Home from './Home.svelte';
  // La 3D (Three.js, ~700 Ko) n'est chargée qu'au décollage : l'accueil s'ouvre vite sur téléphone.
  const loadFly = () => import('./Fly.svelte');

  type Route = 'accueil' | 'vol';
  const parseHash = (): Route => (location.hash.replace(/^#\/?/, '').split('/')[0] === 'vol' ? 'vol' : 'accueil');
  let route = $state<Route>(parseHash());
  const go = (r: Route) => (location.hash = r === 'accueil' ? '#/' : `#/${r}`);

  let settings = $state.raw<Settings>(loadSettings());
  function update(s: Settings) {
    settings = s;
    saveSettings(s);
  }

  onMount(() => {
    const onHash = () => (route = parseHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  });
</script>

{#if route === 'vol'}
  {#key `${settings.bird}/${settings.decor}/${settings.graphics}`}
    {#await loadFly()}
      <p class="center fc-muted loading">Préparation du vol…</p>
    {:then { default: Fly }}
    <Fly
      bird={birdById(settings.bird)}
      decor={decorById(settings.decor)}
      {settings}
      onexit={() => go('accueil')}
      oncalibrate={(n) => update({ ...settings, tiltNeutral: n })}
      onstandard={() => update({ ...settings, graphics: 'standard' })}
      onbindings={(b) => update({ ...settings, bindings: b })}
    />
    {:catch}
      <div class="page"><p class="fc-error">Le jeu n'a pas pu se charger. Vérifie la connexion puis réessaie.</p>
      <button class="fc-btn fc-btn-block" onclick={() => go('accueil')}>Retour</button></div>
    {/await}
  {/key}
{:else}
  <Home {settings} onchange={update} onfly={() => go('vol')} />
{/if}

<style>
  .loading {
    padding-top: 40vh;
  }
</style>
