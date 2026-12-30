// Présences et mises en relation dans l'espace de la famille : families/{id}/apps/envol/{presence,appels}.
// Couvert par la règle de sécurité générique du portail (réservé aux membres de la famille).
// Coût : 2 écritures par minute et par joueur, plus 4 par paire de joueurs qui se rencontrent.
import { appCollection } from 'famille-core';
import { deleteDoc, doc, getDocs, onSnapshot, query, serverTimestamp, setDoc, Timestamp, where } from 'firebase/firestore';
import type { Appel, Famille, Presence } from './presence';

const PERIME = 10 * 60_000;

export function familleFirestore(familyId: string, uid: string, name: string): Famille {
  const presence = appCollection(familyId, 'envol', 'presence');
  const appels = appCollection(familyId, 'envol', 'appels');
  const refus = (e: unknown) => console.warn('Vol en famille : refus de Firestore', e);
  let balaye = false;
  /** Fiches laissées par un téléphone éteint en plein vol. */
  const balayer = async () => {
    if (balaye) return;
    balaye = true;
    const vieux = where('at', '<', Timestamp.fromMillis(Date.now() - PERIME));
    for (const c of [presence, appels]) for (const d of (await getDocs(query(c, vieux))).docs) deleteDoc(d.ref).catch(refus);
  };
  return {
    moi: { uid, name },
    suivre: (cb) =>
      onSnapshot(
        presence,
        (snap) =>
          cb(
            snap.docs.map((d): Presence => {
              const v = d.data({ serverTimestamps: 'estimate' });
              return {
                id: d.id,
                uid: String(v.uid ?? ''),
                name: String(v.name || 'Quelqu’un').slice(0, 40),
                bird: String(v.bird ?? ''),
                decor: String(v.decor ?? ''),
                at: v.at instanceof Timestamp ? v.at.toMillis() : 0,
              };
            }),
          ),
        refus,
      ),
    annoncer({ id, ...p }) {
      setDoc(doc(presence, id), { ...p, at: serverTimestamp() }).catch(refus);
      balayer().catch(refus);
    },
    partir: (id) => void deleteDoc(doc(presence, id)).catch(refus),
    ecouter: (id, cb) =>
      onSnapshot(
        query(appels, where('to', '==', id)),
        (snap) => {
          for (const c of snap.docChanges()) {
            if (c.type !== 'added') continue;
            const v = c.doc.data();
            if (typeof v.from === 'string' && typeof v.sdp === 'string' && typeof v.essai === 'string' && (v.kind === 'offre' || v.kind === 'reponse')) cb(v as Appel);
            deleteDoc(c.doc.ref).catch(refus);
          }
        },
        refus,
      ),
    appeler: (a) => void setDoc(doc(appels), { ...a, at: serverTimestamp() }).catch(refus),
  };
}
