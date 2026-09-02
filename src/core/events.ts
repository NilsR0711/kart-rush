import type { GameEvents, GameEventName } from './types';

type Handler<K extends GameEventName> = (payload: GameEvents[K]) => void;

/**
 * Typisierter, globaler Event-Bus. Wird von allen Subsystemen genutzt,
 * um entkoppelt zu kommunizieren (Physik → Audio/VFX/UI).
 */
export class EventBus {
  private handlers = new Map<GameEventName, Set<Handler<any>>>();

  on<K extends GameEventName>(name: K, handler: Handler<K>): () => void {
    let set = this.handlers.get(name);
    if (!set) {
      set = new Set();
      this.handlers.set(name, set);
    }
    set.add(handler);
    return () => this.off(name, handler);
  }

  once<K extends GameEventName>(name: K, handler: Handler<K>): () => void {
    const off = this.on(name, (payload) => {
      off();
      handler(payload);
    });
    return off;
  }

  off<K extends GameEventName>(name: K, handler: Handler<K>): void {
    this.handlers.get(name)?.delete(handler);
  }

  emit<K extends GameEventName>(name: K, payload: GameEvents[K]): void {
    const set = this.handlers.get(name);
    if (!set) return;
    for (const h of Array.from(set)) {
      try {
        h(payload);
      } catch (err) {
        console.error(`[EventBus] Fehler in Handler für "${name}":`, err);
      }
    }
  }

  clear(): void {
    this.handlers.clear();
  }
}

/** Globale Instanz – überall importierbar. */
export const events = new EventBus();
