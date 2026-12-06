// stdin/stdout for the Bare process on the phone (and Bare on the Mac).
import Pipe from 'bare-pipe';

export const input = new Pipe(0);
export const output = new Pipe(1);
export const errput = new Pipe(2);
export const argv = Bare.argv.slice(2);
export const exit = (code) => Bare.exit(code);
export const onFatal = (fn) => {
  Bare.on('uncaughtException', fn);
  Bare.on('unhandledRejection', fn);
};
