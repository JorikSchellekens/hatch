export const ImpactFeedbackStyle = { Light: 'light', Medium: 'medium', Heavy: 'heavy', Soft: 'soft', Rigid: 'rigid' };
export const NotificationFeedbackType = { Success: 'success', Warning: 'warning', Error: 'error' };
export const impactAsync = async () => {}, notificationAsync = async () => {}, selectionAsync = async () => {}, performAndroidHapticsAsync = async () => {};
export const AndroidHaptics = new Proxy({}, { get: (_t, k) => k });
