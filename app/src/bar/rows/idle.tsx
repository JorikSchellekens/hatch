// The bar at rest where it is not a field: in an app, and on a home that keeps a list of its own.
import React from 'react';
import { Pressable, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { Icon, Text, WaveMark } from '@hatch/kit';
import { S } from '../../strings';
import AwayDot from '../AwayDot';
import type { AwayLine } from '../awayLine';
import type { Row } from './Row';
import { styles } from './styles';

/** Undo, for 10 s after a change; its line drains with the time left. */
export function undoChip({ t, paper, onSheet, undoFor, takeUndo, drainStyle }: Row) {
  return undoFor ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={S.undoA11y(Math.max(1, Math.round((undoFor.until - Date.now()) / 1000)))}
      onPress={takeUndo}
      style={[styles.undo, onSheet ? { height: 40, borderRadius: 20, marginRight: 8, backgroundColor: paper.quiet } : { backgroundColor: t.colors.secondaryContainer }]}
    >
      <Icon name="undo" size={18} color="onSurface" />
      <Text variant="label" style={{ color: onSheet ? paper.ink : t.colors.onSecondaryContainer }}>
        {S.undo}
      </Text>
      <Animated.View style={[styles.drain, { backgroundColor: onSheet ? paper.ink : t.colors.onSecondaryContainer }, drainStyle]} />
    </Pressable>
  ) : null;
}

/** Working away, inside the pill. */
export function awayRow({ t, look, onWall, visible, dismissAway, openAway }: Row, away: AwayLine) {
  const { idleInk } = look;
  return (
    // Working away, inside the pill: mark, lead dot, the line, and Open at the right end (like Undo).
    // It fades in with `wordsStyle`, as every other state's words do, in the same view.
    <View collapsable={false} style={[styles.row, styles.fill]}>
      <View style={[styles.row, styles.fill, { gap: t.space.sm, paddingLeft: t.space.md, paddingRight: away.actionLabel ? 0 : t.space.md }]}>
        <View accessible accessibilityRole="button" accessibilityLabel={S.barA11y}>
          <WaveMark width={28} height={20} color={onWall ? idleInk : undefined} />
        </View>
        <AwayDot tone={away.tone} visible={visible} />
        <Text
          variant="label"
          numberOfLines={1}
          style={{ flexShrink: 1, color: idleInk }}
          accessibilityLabel={away.text}
          accessibilityActions={[{ name: 'dismiss', label: S.awayDismiss }]}
          onAccessibilityAction={(e) => e.nativeEvent.actionName === 'dismiss' && dismissAway()}
        >
          {away.text}
        </Text>
      </View>
      {away.actionLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={away.action === 'show' ? S.heldA11yShow : S.awayA11yOpen(away.text)}
          onPress={openAway}
          style={[styles.undo, { backgroundColor: t.colors.secondaryContainer }]}
        >
          <Text variant="label" style={{ color: t.colors.onSecondaryContainer }}>
            {away.actionLabel}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function idleRow(c: Row) {
  const { t, ui, appId, look, onWall, visible, undoFor, limitDot, away, awayShown } = c;
  const { idleInk } = look;
  return (
    <View collapsable={false} style={[styles.row, styles.fill]}>
      <View accessible accessibilityRole="button" accessibilityLabel={S.barA11y} style={[styles.row, styles.center, styles.fill, { gap: t.space.sm }]}>
        <WaveMark width={28} height={20} color={onWall ? idleInk : undefined} />
        {appId === null && !undoFor && ui.bar.idleLabel ? <Text variant="label" style={{ color: idleInk }}>{ui.bar.idleLabel}</Text> : null}
        {limitDot ? (
          <View style={[styles.dot, { backgroundColor: t.colors.attention }]} />
        ) : away && awayShown === 'dot' && !undoFor ? (
          // The line settled: a quiet dot says there is news (the icon has its own mark). A swipe puts it away.
          <AwayDot tone={away.tone} visible={visible} accessibilityLabel={away.text} />
        ) : null}
      </View>
      {undoChip(c)}
    </View>
  );
}
