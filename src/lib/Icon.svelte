<script lang="ts" module>
  // Jeu d'icônes de la charte : trait arrondi de 2 px sur une grille de 24, couleur du texte. Remplace les emojis
  // de l'interface (un seul style, net à toutes les tailles, identique sur tous les téléphones).
  export const ICONES = {
    pause: '<rect x="6.5" y="5" width="3.6" height="14" rx="1.6"/><rect x="13.9" y="5" width="3.6" height="14" rx="1.6"/>',
    cible: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    retour: '<path d="M15 5l-7 7 7 7"/>',
    fermer: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    coche: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    verrou: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.6"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5"/><path d="M12 14.2v2.2"/>',
    deverrou: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.6"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.2-1.7"/><path d="M12 14.2v2.2"/>',
    etincelle: '<path d="M11 3.5l1.7 4.8 4.8 1.7-4.8 1.7L11 16.5l-1.7-4.8-4.8-1.7 4.8-1.7z"/><path d="M18 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    manette: '<path d="M7.5 8.5h9a4.5 4.5 0 0 1 4.5 4.5v.6a3.2 3.2 0 0 1-5.8 1.9l-.9-1.3h-4.6l-.9 1.3A3.2 3.2 0 0 1 3 13.6V13a4.5 4.5 0 0 1 4.5-4.5z"/><path d="M8 10.8v3.2M6.4 12.4h3.2"/><circle cx="15.8" cy="11.6" r=".7" fill="currentColor"/><circle cx="17.6" cy="13.4" r=".7" fill="currentColor"/>',
    aile: '<path d="M3.5 17.5c5.2.3 10.6-2.2 15.5-11.5-3.3.9-6.2 2.9-8.2 5.6.2-2 .9-3.9 2-5.6C8.4 7.9 5.3 12 3.5 17.5z"/><path d="M6.4 15.2c2.3-.3 4.6-1.2 6.6-2.8M9.6 16.6c2.4-.6 4.6-1.8 6.4-3.6"/>',
    descendre: '<path d="M12 3.5v11M7.5 10 12 14.5l4.5-4.5"/><path d="M4.5 20c4.5-1.8 10.5-1.8 15 0"/>',
    monter: '<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4.5 20c4.5-1.8 10.5-1.8 15 0"/>',
    surplace: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"/>',
    jouer: '<path d="M8.5 5.5v13l10-6.5z" fill="currentColor"/>',
    carte: '<path d="M9 4.5 3.5 6.8v12.7L9 17.2l6 2.3 5.5-2.3V4.5L15 6.8z"/><path d="M9 4.5v12.7M15 6.8v12.7"/>',
    maison: '<path d="M4 11.2 12 4.5l8 6.7"/><path d="M6.4 9.4V19h11.2V9.4"/><path d="M10.2 19v-4.8h3.6V19"/>',
    plume: '<path d="M19.5 4.5c-7.4.4-12 5.3-12.8 12.3L4.5 19.5"/><path d="M7.5 15.5h6M9.6 11.8h6.3"/>',
    reglages: '<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2.2"/><circle cx="10" cy="17" r="2.2"/>',
    temps: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.2V13l2.6 1.8M10 3.5h4"/>',
    camera: '<rect x="3.5" y="7" width="12.5" height="10" rx="2.4"/><path d="M16 10.5l4.5-2.5v8L16 13.5"/>',
    son: '<path d="M4.5 9.5h3l4.5-4v13l-4.5-4h-3z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2.6"/><path d="M3.5 16l5-5 4 4 2.5-2.5 5.5 5.5"/><circle cx="15.5" cy="9.5" r="1.4"/>',
    monde: '<circle cx="9" cy="9" r="3.4"/><path d="M9 2.8v1.2M3.4 9H2.2M4.9 4.9l.8.8"/><path d="M8.5 19.5h8.5a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.3 1.3 2.9 2.9 0 0 0 .5 5.7z"/>',
    rejouer: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v4h4"/>',
    saisir: '<path d="M12 3.5v6"/><path d="M12 9.5c-3.6 0-5.6 2.4-5.6 5.4 0 1.7.7 3.1 1.9 4.1M12 9.5c3.6 0 5.6 2.4 5.6 5.4 0 1.7-.7 3.1-1.9 4.1M12 9.5v8"/>',
    lacher: '<path d="M7 4c0 3 2 4.6 5 4.6S17 7 17 4"/><path d="M12 11.5v5M9.6 14.2 12 16.6l2.4-2.4"/><path d="M6 20.5h12"/>',
    crier: '<path d="M4 9.5 11 12l-7 2.5"/><path d="M14 9a4.2 4.2 0 0 1 0 6M17 6.5a7.8 7.8 0 0 1 0 11"/>',
    micro: '<rect x="9" y="3.5" width="6" height="10.5" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.8M9 20.8h6"/>',
    saut: '<path d="M4 20c1.6-6.2 4.8-9.6 8-9.6s6.4 3.4 8 9.6"/><path d="M12 10.4V3.6M9 6.4 12 3.6l3 2.8"/>',
  } as const;
  export type NomIcone = keyof typeof ICONES;
</script>

<script lang="ts">
  let { nom, titre, taille }: { nom: NomIcone; titre?: string; taille?: string } = $props();
</script>

<svg
  class="ev-icone"
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width="2"
  stroke-linecap="round"
  stroke-linejoin="round"
  style:width={taille}
  style:height={taille}
  role={titre ? 'img' : undefined}
  aria-label={titre}
  aria-hidden={titre ? undefined : 'true'}
>
  {@html ICONES[nom]}
</svg>
