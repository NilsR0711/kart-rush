import { Game } from './core/Game';
import { getAutopilotInput } from './kart/RaceTracker';

const root = document.getElementById('app');
if (!root) throw new Error('Kein #app-Element gefunden');

const game = new Game(root);
// Debug-Zugriff im Entwicklungsmodus (z. B. für automatisierte Tests in der Konsole)
if (import.meta.env.DEV) {
  (window as unknown as { __kartRush: unknown }).__kartRush = { game, getAutopilotInput };
}

game.start().catch((err) => console.error('[Kart Rush] Fataler Fehler:', err));
