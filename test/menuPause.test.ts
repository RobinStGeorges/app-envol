import { describe, expect, it } from 'vitest';
import { neighborTab, pauseTabs } from '../src/lib/menuPause';
import { controlsHelp } from '../src/lib/aide';

describe('menu pause', () => {
  it('rubriques selon l’animal et la carte', () => {
    const ids = (o: Parameters<typeof pauseTabs>[0]) => pauseTabs(o).map((t) => t.id);
    expect(ids({ missions: 2 })).toEqual(['partie', 'missions', 'commandes', 'camera', 'vol', 'son', 'image', 'monde']);
    expect(ids({ missions: 0 })).not.toContain('missions');
    expect(pauseTabs({ walker: true, missions: 1 }).find((t) => t.id === 'vol')?.label).toBe('Vitesse');
    expect(pauseTabs({ missions: 1 }).find((t) => t.id === 'vol')?.label).toBe('Vol');
  });
  it('onglet voisin, en boucle', () => {
    const tabs = pauseTabs({ missions: 1 });
    expect(neighborTab(tabs, 'partie', 1)).toBe('missions');
    expect(neighborTab(tabs, 'partie', -1)).toBe('monde');
    expect(neighborTab(tabs, 'monde', 1)).toBe('partie');
  });
});

describe('aide des commandes', () => {
  const key = (a: string) => `[${a}]`;
  it('oiseau au clavier : les touches choisies', () => {
    const rows = controlsHelp({}, 'clavier', key as never);
    expect(rows.find((r) => r.action.startsWith('Battre'))?.how).toBe('[flap]');
    expect(rows.find((r) => r.action === 'Virer')?.how).toBe('[left] / [right]');
    expect(rows.at(-1)?.how).toContain('Échap');
  });
  it('au toucher : les boutons à l’écran', () => {
    const rows = controlsHelp({ walker: true }, 'tactile', key as never);
    expect(rows.find((r) => r.action === 'Sauter')?.how).toBe('Bouton 🐾');
  });
  it('à la manette : le stick choisi', () => {
    expect(controlsHelp({}, 'manette', key as never, 'right')[0].how).toBe('Stick droit');
  });
  it('chaque animal a son aide', () => {
    for (const b of [{}, { canHover: true }, { walker: true }, { climber: true }, { swimmer: 'poisson' as const }, { swimmer: 'plongeur' as const }]) {
      const rows = controlsHelp(b, 'clavier', key as never);
      expect(rows.length).toBeGreaterThan(3);
      for (const r of rows) expect(r.how.length).toBeGreaterThan(0);
    }
    expect(controlsHelp({ canHover: true }, 'clavier', key as never).some((r) => r.action === 'Vol sur place')).toBe(true);
  });
});
