// Apps get the kit's Modal as react-native's: a dialog or a toast inside one is then in front of it
// (packages/kit/src/modal.tsx). The rest of react-native is as it is, read when it is used.
/* eslint-disable @typescript-eslint/no-require-imports */
let made: object | null = null;

export function withModal(rn: object, modal = () => require('../../../packages/kit/src/modal').Modal as unknown): object {
  return (made ??= Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(rn), Modal: { enumerable: true, configurable: true, get: modal } }));
}
