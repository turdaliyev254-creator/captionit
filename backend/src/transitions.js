// Server-side mirror of the parts of shared/transitions.ts the API needs (the server is plain
// CommonJS and doesn't load the TypeScript in shared/). Keep in sync.
const TRANSITION_MODES = ['none', 'intro', 'sentences'];

module.exports = { TRANSITION_MODES };
