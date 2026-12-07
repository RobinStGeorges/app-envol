// Détection simple : téléphone/tablette (écran tactile principal) ou PC.
export const isPhone = (): boolean =>
  typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && !matchMedia('(pointer: fine)').matches;
