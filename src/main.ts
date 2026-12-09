import 'famille-core/theme.css';
import './app.css';
import { mount } from 'svelte';
import { initFamille, initTheme } from 'famille-core';
import App from './App.svelte';

initFamille({
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
});
initTheme();

mount(App, { target: document.getElementById('app')! });

// Ancien cache des cartes (non versionné, pouvait resservir une ancienne carte) : remplacé par « envol-cartes-v2 ».
if (typeof caches !== 'undefined') void caches.delete('envol-cartes').catch(() => {});
