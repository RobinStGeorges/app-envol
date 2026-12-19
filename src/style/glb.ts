// Modèles 3D de la scène test : la page autonome ne peut servir que des types web courants, alors chaque
// .glb est livré dans un module JavaScript (texte en base64, `<nom>.glb.js`), chargé ici à la demande.
export async function loadGlb(path: string): Promise<ArrayBuffer> {
  const url = new URL(`${path}.js`, document.baseURI).href;
  const mod = (await import(/* @vite-ignore */ url)) as { default: string };
  const bin = atob(mod.default);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}
