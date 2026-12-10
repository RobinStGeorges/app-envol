// Onglets du menu pause (pur, testé) : lesquels afficher et dans quel ordre, selon l'animal et la carte.

export type PauseTab = 'partie' | 'missions' | 'camera' | 'vol' | 'son' | 'image' | 'monde' | 'commandes';

export interface TabInfo {
  id: PauseTab;
  icon: string;
  label: string;
}

export function pauseTabs(o: { walker?: boolean; swimmer?: string; missions: number }): TabInfo[] {
  const tabs: TabInfo[] = [{ id: 'partie', icon: '🏠', label: 'Partie' }];
  if (o.missions > 0) tabs.push({ id: 'missions', icon: '🎯', label: 'Missions' });
  tabs.push(
    { id: 'commandes', icon: '🎮', label: 'Commandes' },
    { id: 'camera', icon: '🎥', label: 'Caméra' },
    o.walker ? { id: 'vol', icon: '🐾', label: 'Vitesse' } : o.swimmer === 'poisson' ? { id: 'vol', icon: '🐟', label: 'Vitesse' } : { id: 'vol', icon: '🪽', label: 'Vol' },
    { id: 'son', icon: '🔊', label: 'Son' },
    { id: 'image', icon: '🖼️', label: 'Image' },
    { id: 'monde', icon: '🌦️', label: 'Monde' },
  );
  return tabs;
}

/** Onglet voisin (boucle), pour les flèches, LB / RB. */
export function neighborTab(tabs: TabInfo[], current: PauseTab, d: 1 | -1): PauseTab {
  const i = Math.max(0, tabs.findIndex((t) => t.id === current));
  return tabs[(i + d + tabs.length) % tabs.length].id;
}
