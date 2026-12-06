// child_process for workers: loading it works (some libraries require it at
// the top and never call it), calling it fails. A worker is not a shell.
const no = (name) => () => {
  throw new Error(`child_process.${name} is not available in Hatch workers`);
};
for (const k of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) module.exports[k] = no(k);
