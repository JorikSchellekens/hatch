// 'hatch' on the stage: the render stand-in plus the app's real launcher API over fake natives.
import base from '../shims/hatch.js';
import { createLauncher } from '../../../../app/src/runtime/launcher';
import { appRules } from '../../../../packages/kit/src/rules';
let real = null;
let autos = null;
const hatch = new Proxy(base, { get: (t, k) => (k === 'launcher' ? (real ??= createLauncher()) : k === 'automations' ? (autos ??= appRules('automations')) : t[k]) });
export default hatch;
