// Bac à sable de dev (http://localhost:5183/envol/sandbox.html) : le jeu sans connexion ni Firebase.
// Pas inclus dans le build de production (seul index.html l'est).
import 'famille-core/theme.css';
import './app.css';
import { mount } from 'svelte';
import { initTheme } from 'famille-core';
import Game from './lib/Game.svelte';

initTheme();
// Tous les animaux d'office (pour tester) ; ajouter ?progression à l'adresse pour jouer avec les déblocages.
mount(Game, { target: document.getElementById('app')!, props: { allUnlocked: !location.search.includes('progression') } });
