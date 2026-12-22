// Loaded with NODE_OPTIONS into a process under test: its clock is a minute ahead while the file
// TEST_LATER names is there, so that a server it found without events may be asked again.
const { existsSync } = require('node:fs');
const now = Date.now;
Date.now = () => now() + (existsSync(process.env.TEST_LATER) ? 61000 : 0);
