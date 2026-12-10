# Formal verification

Use [Everystate](https://github.com/mattzcarey/everystate) for all formal verification runs. From the repository root, install the pinned version with `npm ci --prefix tools/formal-verification --ignore-scripts` before running the model checks.

Every polyfill and host adapter must have coverage in [the verification inventory](tools/formal-verification/README.md). Run `node tools/formal-verification/run.mjs` to verify the registered families.
