<script lang="ts">
  import { onMount } from 'svelte';
  import { session } from 'famille-core';
  import { registerSW } from 'virtual:pwa-register';
  import Gate from './lib/Gate.svelte';
  import Game from './lib/Game.svelte';
  import { familleFirestore } from './famille/firestore';

  // Rien n'est gardé en ligne, sauf qui vole en ce moment (pour se rejoindre en famille).
  const familyId = $derived($session.status === 'ready' ? $session.familyId : '');
  const uid = $derived($session.status === 'ready' ? $session.user.uid : '');
  const prenom = $derived($session.status === 'ready' ? $session.displayName.split('@')[0] : '');
  const famille = $derived(familyId ? familleFirestore(familyId, uid, prenom) : undefined);

  // ---------- Bandeaux : mise à jour et hors connexion ----------
  let needRefresh = $state(false);
  let online = $state(navigator.onLine);
  let updateSW: ((reload?: boolean) => Promise<void>) | null = null;

  onMount(() => {
    const onOnline = () => (online = true);
    const onOffline = () => (online = false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    updateSW = registerSW({ onNeedRefresh: () => (needRefresh = true) });
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  });
</script>

{#if needRefresh}
  <div class="banner" role="status">
    <span>Nouvelle version disponible</span>
    <button class="fc-btn fc-btn-primary" onclick={() => updateSW?.(true)}>Mettre à jour</button>
  </div>
{/if}
{#if !online}
  <div class="banner offline" role="status">Hors connexion · le vol fonctionne quand même</div>
{/if}

{#if $session.status !== 'ready'}
  <Gate status={$session.status} />
{:else}
  {#key famille}<Game {famille} />{/key}
{/if}
