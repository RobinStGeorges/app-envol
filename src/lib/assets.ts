// Adresse d'un fichier de public/ (carte, modèle, aperçu) avec son empreinte : ?v=… change à chaque
// nouvelle version du fichier, ce qui contourne le cache du téléphone (sinon l'ancienne carte pouvait
// être resservie une fois après une mise à jour).
declare const __ASSET_VERSIONS__: Record<string, string> | undefined;

const VERSIONS: Record<string, string> = typeof __ASSET_VERSIONS__ !== 'undefined' ? __ASSET_VERSIONS__ : {};

export function assetUrl(path: string): string {
  const v = VERSIONS[path];
  return `${import.meta.env.BASE_URL}${path}${v ? `?v=${v}` : ''}`;
}
