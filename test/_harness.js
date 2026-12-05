'use strict';

/** Mini-runner para as suítes unitárias (Node puro, sem dependências). */
function suite(title) {
  const tests = [];
  return {
    test: (name, fn) => tests.push({ name, fn }),
    run() {
      let failed = 0;
      console.log(`# ${title}`);
      for (const t of tests) {
        try {
          t.fn();
          console.log(`PASS  ${t.name}`);
        } catch (err) {
          failed++;
          console.log(`FAIL  ${t.name}\n      ${err.message}`);
        }
      }
      process.exitCode = failed ? 1 : 0;
    },
  };
}

module.exports = { suite };
