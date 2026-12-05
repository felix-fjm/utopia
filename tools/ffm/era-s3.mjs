// era.mjs, part 3 of 4 (runs in parallel; merged offline)
process.env.ERA_SHARD = '3/4';
process.env.ERA_MODELS ??= 'Xenova/clip-vit-base-patch16,Xenova/clip-vit-large-patch14';
await import('./era.mjs');
