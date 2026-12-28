// Web stand-in for 'expo': no native modules exist off the phone.
export function requireOptionalNativeModule() { return null; }
export function requireNativeModule(name) { throw new Error(`${name} is not available off the phone`); }
export const requireNativeView = () => () => null;
export class EventEmitter { addListener() { return { remove() {} }; } removeAllListeners() {} emit() {} }
export default {};
