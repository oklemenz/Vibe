// A tiny event bus: gameplay facts flow from the hero / level to fx, audio, camera and ui.
// Events (payload fields): jump {x,y} · airjump {x,y} · walljump {x,y,dir} · land {x,y,speed} · step {x,y}
// · dash {x,y,dir} · glide {on} · splash {x,y,speed} · collect {x,y,kind} · bloom {x,y} (the grove wakes)
// · bounce {x,y} · hurt {x,y} · brush {x,y,vx} (hero passing through foliage)
export function createBus() {
  /** @type {Record<string, Function[]>} */
  const subs = {};
  return {
    /** @param {string} type @param {(p: any) => void} fn */
    on(type, fn) { (subs[type] ||= []).push(fn); },
    /** @param {string} type @param {any} [p] */
    emit(type, p = {}) { for (const fn of subs[type] || []) { try { fn(p); } catch (e) { console.error(e); } } },
  };
}
