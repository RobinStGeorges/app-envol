// Finesse d'image automatique (téléphone) : quand l'appareil ne suit pas, on calcule un peu moins de pixels plutôt que
// de perdre des images. Logique pure, testée ; le moteur applique le facteur rendu par `measure`.

/** Parts de la finesse normale, de la plus nette à la plus légère. */
export const STEPS = [1, 0.86, 0.74, 0.64];
/** En dessous de ces images/s, on allège ; au-dessus des secondes, on retente plus net. */
const LOW = 50;
const HIGH = 57;
/** Mesures (1 s chacune) avant d'alléger, puis avant de retenter plus net. */
const BAD = 2;
const GOOD = 12;

export interface Finesse {
  readonly factor: number;
  /** Une mesure d'images/s sur une seconde. Renvoie le nouveau facteur, ou `null` si rien ne change. */
  measure(fps: number): number | null;
}

export function createFinesse(): Finesse {
  let level = 0;
  /** Niveau le plus net encore permis : un essai raté n'est pas retenté, l'image ne fait pas le yoyo. */
  let best = 0;
  let bad = 0;
  let good = 0;
  let raised = false;
  /** Images/s juste avant d'alléger : si deux crans ne changent rien, la limite n'est pas le nombre de pixels. */
  let before = 0;
  let stuck = false;
  const go = (l: number) => {
    level = l;
    bad = good = 0;
    return STEPS[level];
  };
  return {
    get factor() {
      return STEPS[level];
    },
    measure(fps) {
      if (stuck) return null;
      bad = fps < LOW ? bad + 1 : 0;
      good = fps > HIGH ? good + 1 : 0;
      if (bad >= BAD) {
        if (raised) best = level + 1;
        raised = false;
        if (level === 0) before = fps;
        else if (level >= 2 && fps < before * 1.08) {
          // Économie d'énergie (30 images/s imposées) ou processeur trop lent : autant garder l'image nette.
          stuck = true;
          return go(0);
        }
        if (level < STEPS.length - 1) return go(level + 1);
        bad = 0;
      } else if (good >= GOOD && level > best) {
        raised = true;
        return go(level - 1);
      } else if (good >= GOOD) raised = false;
      return null;
    },
  };
}
