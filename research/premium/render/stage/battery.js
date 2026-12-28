// Stage stand-in for expo-battery: Android limits Hatch unless the scene says otherwise.
export const isBatteryOptimizationEnabledAsync = async () => !globalThis.__SCENE?.battery;
