<script lang="ts">
  // Le jeu proprement dit (accueil + vol), sans dépendance à la session :
  // utilisé par l'app (derrière Gate) et par le bac à sable de dev.
  import { onMount } from 'svelte';
  import { birdById, decorById } from './catalog';
  import { loadSettings, qualityFor, saveSettings, type Settings } from './settings';
  import { isPhone } from './device';
  import Home from './Home.svelte';
  import Titre from './Titre.svelte';
  import ChoixOiseau from './ChoixOiseau.svelte';
  import { loadRecords } from './missions';
  import { unlockedBirds } from './missionList';
  import { Vivants, type Famille, type Presence } from '../famille/presence';

  // `allUnlocked` : bac à sable de dev (tous les animaux, sans progression).
  // `famille` : les autres membres (présences en direct) ; absent dans le bac à sable sans ?joueur.
  let { allUnlocked = false, famille }: { allUnlocked?: boolean; famille?: Famille } = $props();
  // Un animal pas encore débloqué (réglage ancien, lien direct) : on part avec la mésange.
  const playable = (id: string) => (allUnlocked || unlockedBirds(loadRecords()).has(id) ? id : 'mesange');
  // La 3D (Three.js, ~700 Ko) n'est chargée qu'au décollage : l'accueil s'ouvre vite sur téléphone.
  const loadFly = () => import('./Fly.svelte');

  // Lancement d'une partie : #/ (écran titre) → #/cartes (carte) → #/oiseau (animal) → #/vol.
  type Route = 'titre' | 'accueil' | 'oiseau' | 'vol';
  const parseHash = (): Route => {
    const r = location.hash.replace(/^#\/?/, '').split('/')[0];
    return r === 'vol' || r === 'oiseau' ? r : r === 'cartes' ? 'accueil' : 'titre';
  };
  let route = $state<Route>(parseHash());
  const go = (r: Route) => (location.hash = r === 'titre' ? '#/' : r === 'accueil' ? '#/cartes' : `#/${r}`);

  let settings = $state.raw<Settings>(loadSettings());
  function update(s: Settings) {
    settings = s;
    saveSettings(s);
  }

  // ---------- Qui vole en ce moment ? ----------
  let enVol = $state.raw<Presence[]>([]);
  $effect(() => {
    if (!famille) return;
    const v = new Vivants();
    const trier = () => (enVol = v.presents(Date.now()));
    const stop = famille.suivre((l) => {
      v.recevoir(l, Date.now());
      trier();
    });
    const t = setInterval(trier, 15_000);
    return () => {
      stop();
      clearInterval(t);
    };
  });
  /** Rejoindre quelqu'un : sa carte est choisie, il ne reste qu'à prendre un animal. */
  function rejoindre(decor: string) {
    update({ ...settings, decor });
    go('oiseau');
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
      <p class="center fc-muted loading ev-fondu">Préparation du vol…</p>
    {:then { default: Fly }}
    <Fly
      bird={birdById(playable(settings.bird))}
      decor={decorById(settings.decor)}
      {settings}
      {famille}
      onexit={() => go('oiseau')}
      oncalibrate={(n) => update({ ...settings, tiltNeutral: n })}
      onstandard={() => update({ ...settings, graphics: qualityFor(settings, isPhone()) === 'max' ? 'normal' : 'bas' })}
      onbindings={(b) => update({ ...settings, bindings: b })}
      oncamera={(c) => update({ ...settings, camera: c })}
      onaudio={(a) => update({ ...settings, audio: a })}
      onspeed={(v) => update({ ...settings, speed: v })}
      onmonde={(m) => update({ ...settings, monde: m })}
      onresolution={(r) => update({ ...settings, resolution: r })}
      onpatch={(p) => update({ ...settings, ...p })}
      onchangemap={() => go('accueil')}
    />
    {:catch}
      <div class="page"><p class="fc-error">Le jeu n'a pas pu se charger. Vérifie la connexion puis réessaie.</p>
      <button class="fc-btn fc-btn-block" onclick={() => go('accueil')}>Retour</button></div>
    {/await}
  {/key}
{:else}
  {#if route === 'titre'}
    <Titre {enVol} onjoin={rejoindre} onplay={() => go('accueil')} />
  {:else if route === 'oiseau'}
    {#key route}
      <ChoixOiseau {settings} {allUnlocked} onchange={update} onback={() => go('accueil')} onfly={() => go('vol')} />
    {/key}
  {:else}
    <Home {settings} {enVol} onjoin={rejoindre} onchange={update} onnext={() => go('oiseau')} onback={() => go('titre')} />
  {/if}
{/if}

<style>
  .loading {
    padding-top: 40vh;
  }
</style>
