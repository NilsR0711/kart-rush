import { Game } from './core/Game';
import { getAutopilotInput } from './kart/RaceTracker';

const root = document.getElementById('app');
if (!root) throw new Error('No #app element found');

const game = new Game(root);
// Debug access in development mode (e.g. for automated tests in the console)
if (import.meta.env.DEV) {
  (window as unknown as { __kartRush: unknown }).__kartRush = { game, getAutopilotInput };
}

game.start().catch((err) => console.error('[Kart Rush] Fatal error:', err));
