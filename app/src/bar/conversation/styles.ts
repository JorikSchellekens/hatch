import { StyleSheet } from 'react-native';

export const styles = StyleSheet.create({
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center' },
  turn: { flexDirection: 'row', alignItems: 'flex-start' },
  node: { width: 64, alignItems: 'center' },
  rail: { position: 'absolute', left: 31, top: 0, bottom: 0, width: 2 },
  pic: { width: 34, height: 70, borderRadius: 7, borderWidth: 1, overflow: 'hidden' },
  liveNode: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  empty: { textAlign: 'center', paddingVertical: 32 },
  waiting: { alignItems: 'flex-start', gap: 4 },
  recentIcon: { width: 40, height: 40 },
});
