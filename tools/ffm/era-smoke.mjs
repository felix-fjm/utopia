// quick test of era.mjs on the Altstadt/Zeil area only (crops + labels for checking)
process.env.ERA_SMOKE = '1';
await import('./era.mjs');
