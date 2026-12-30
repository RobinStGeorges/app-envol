// Bac à sable de dev : la « famille » est l'ensemble des onglets ouverts sur sandbox.html?joueur=Prénom.
import type { Appel, Famille, Presence } from './presence';

type Msg = { k: 'qui' } | { k: 'la'; p: Presence } | { k: 'parti'; id: string } | { k: 'appel'; a: Appel };

export function familleLocale(name: string): Famille {
  const bc = new BroadcastChannel('envol-famille');
  const connus = new Map<string, Presence>();
  const suivis = new Set<(l: Presence[]) => void>();
  const ecoutes = new Map<string, (a: Appel) => void>();
  let moi: Presence | null = null;
  const dire = () => suivis.forEach((f) => f([...connus.values()]));
  bc.onmessage = ({ data }: MessageEvent<Msg>) => {
    if (data.k === 'qui') moi && bc.postMessage({ k: 'la', p: moi });
    else if (data.k === 'la') connus.set(data.p.id, data.p), dire();
    else if (data.k === 'parti') connus.delete(data.id), dire();
    else ecoutes.get(data.a.to)?.(data.a);
  };
  return {
    moi: { uid: name, name },
    suivre(cb) {
      suivis.add(cb);
      cb([...connus.values()]);
      bc.postMessage({ k: 'qui' });
      return () => suivis.delete(cb);
    },
    annoncer(p) {
      moi = { ...p, at: Date.now() };
      connus.set(p.id, moi);
      bc.postMessage({ k: 'la', p: moi });
      dire();
    },
    partir(id) {
      moi = null;
      connus.delete(id);
      bc.postMessage({ k: 'parti', id });
      dire();
    },
    ecouter(id, cb) {
      ecoutes.set(id, cb);
      return () => ecoutes.delete(id);
    },
    appeler: (a) => bc.postMessage({ k: 'appel', a }),
  };
}
