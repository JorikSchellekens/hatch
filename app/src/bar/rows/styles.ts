import { StyleSheet } from 'react-native';
import { tokens } from '@hatch/kit';

const dot = tokens.bar.limitDot;

export const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  said: { alignSelf: 'stretch', flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: dot, height: dot, borderRadius: dot / 2 },
});
