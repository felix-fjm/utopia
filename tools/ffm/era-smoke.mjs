// quick test of era.mjs on the Altstadt/Zeil area only (all crops saved for checking, two CLIP sizes)
process.env.ERA_SMOKE = '1';
process.env.ERA_MODELS ??= 'Xenova/clip-vit-base-patch16,Xenova/clip-vit-large-patch14';
await import('./era.mjs');
