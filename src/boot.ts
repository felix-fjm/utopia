// Entry: wait for the access gate (public/gate.js), then load the game.
declare global { interface Window { __utopiaGate?: Promise<void> } }
await (window.__utopiaGate ?? Promise.resolve());
await import('./main');
export {};
