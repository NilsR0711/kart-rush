import { Game } from './core/Game';

const root = document.getElementById('app');
if (!root) throw new Error('Kein #app-Element gefunden');

const game = new Game(root);
game.start().catch((err) => console.error('[Kart Rush] Fataler Fehler:', err));
