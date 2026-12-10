// Swapshop, scene alone (render fixture, research only).
(globalThis as any).__SWAP_SCENE = 'alone';
require('../swapshop-shop/seed');
export { default } from '../../../../../apps-default/swapshop/index';
