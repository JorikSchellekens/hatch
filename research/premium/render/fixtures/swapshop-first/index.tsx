// Swapshop, scene first (render fixture, research only).
(globalThis as any).__SWAP_SCENE = 'first';
require('../swapshop-shop/seed');
export { default } from '../../../../../apps-default/swapshop/index';
