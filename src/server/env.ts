// Reads BEYOND_* settings. The PARLEY_* names from before the rename still work.
export const env = (name: string): string | undefined => process.env[`BEYOND_${name}`] ?? process.env[`PARLEY_${name}`];
