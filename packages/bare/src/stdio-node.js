// stdin/stdout for the Bare process's code when it runs in Node (tests).
export const input = process.stdin;
export const output = process.stdout;
export const errput = process.stderr;
export const argv = process.argv.slice(2);
export const exit = (code) => process.exit(code);
export const onFatal = (fn) => {
  process.on('uncaughtException', fn);
  process.on('unhandledRejection', fn);
};
