import { StyleSheet } from 'react-native';
import { tokens } from '@hatch/kit';

const B = tokens.bar;

export const styles = StyleSheet.create({
  fill: { flex: 1, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { justifyContent: 'center' },
  tile: { width: 26, height: 26, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  dot: { width: B.limitDot, height: B.limitDot, borderRadius: B.limitDot / 2 },
  undo: {
    width: B.undoChip.w,
    height: B.undoChip.h,
    borderRadius: B.undoChip.h / 2,
    marginRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    overflow: 'hidden',
  },
  drain: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, opacity: 0.6, transformOrigin: 'left' },
});
