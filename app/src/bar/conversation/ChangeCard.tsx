// One change of an app as a card, with its pictures (SPEC 4.4).
import React from 'react';
import { Image, View } from 'react-native';
import { Button, Text, useTheme } from '@hatch/kit';
import type * as engine from '../../engine/client';
import { S } from '../../strings';
import { cardText, focusFor, placeCrop, type Focus } from '../historyFocus';
import { beforeUri, hasBefore, hasSnap, snapInfo, snapUri } from '../snaps';
import { clock } from './clock';
import { styles } from './styles';

/** Changes that Remove makes sense for: not Go back, not an earlier Remove of a whole app. */
export function removable(message: string) {
  return !/^(Go back to |Remove [a-z0-9-]+$)/.test(message);
}

const CARD_PIC_H = 176;

/**
 * One change in the visual history: a picture zoomed to the changed part
 * (Before and After when an earlier picture exists), one line, and actions.
 */
export function ChangeCard({
  appId,
  item,
  prev,
  now,
  onGoBack,
  onRemove,
  width,
  pictures = true,
}: {
  appId: string;
  item: engine.HistoryItem;
  prev: engine.HistoryItem | null;
  now: boolean;
  onGoBack?: () => void;
  onRemove?: () => void;
  /** The card's width (ui.json changes.layout: full, or half in a grid). */
  width: number;
  /** ui.json changes.pictures. */
  pictures?: boolean;
}) {
  const t = useTheme();
  const pics = React.useMemo(() => {
    if (!pictures) return { after: null, before: null, focus: null, aspect: 2.1 };
    const after = hasSnap(appId, item.commit) ? snapUri(appId, item.commit) : null;
    const info = after ? snapInfo(appId, item.commit) : null;
    const focus = focusFor(info, item.lines);
    // Before: the overnight run's own picture, else the picture after the previous change.
    const before = hasBefore(appId, item.commit) ? beforeUri(appId, item.commit) : prev && hasSnap(appId, prev.commit) ? snapUri(appId, prev.commit) : null;
    const aspect = info && info.w ? info.h / info.w : 2.1;
    return { after, before: focus ? before : null, focus, aspect };
  }, [appId, item.commit, item.lines, prev, pictures]);
  // What changed (Claude's line, or hatchd's for older changes); the request under it.
  const { line, asked } = cardText(item, S.historyLineOvernight);
  const inner = width - 2 * t.space.lg; // card padding
  const half = (inner - t.space.sm) / 2;
  return (
    <View
      style={{
        marginBottom: t.space.md,
        padding: t.space.lg,
        gap: t.space.md,
        borderRadius: t.radius.md,
        backgroundColor: t.colors.surfaceContainerLow,
        borderWidth: now ? 1 : 0,
        borderColor: t.colors.primary,
      }}
    >
      {pics.after ? (
        pics.before ? (
          <View style={[styles.row, { gap: t.space.sm }]}>
            <Crop uri={pics.before} focus={pics.focus} aspect={pics.aspect} w={half} h={CARD_PIC_H} label={S.historyBefore} dim />
            <Crop uri={pics.after} focus={pics.focus} aspect={pics.aspect} w={half} h={CARD_PIC_H} label={S.historyAfter} />
          </View>
        ) : pics.focus ? (
          <Crop uri={pics.after} focus={pics.focus} aspect={pics.aspect} w={inner} h={CARD_PIC_H} />
        ) : (
          // No changed part to zoom to: the whole screen, as a small phone.
          <View style={{ alignItems: 'center', backgroundColor: t.colors.surfaceContainer, borderRadius: t.radius.sm, paddingVertical: t.space.sm }}>
            <Crop uri={pics.after} focus={null} aspect={pics.aspect} w={(CARD_PIC_H - 2 * t.space.sm) / pics.aspect} h={CARD_PIC_H - 2 * t.space.sm} />
          </View>
        )
      ) : null}
      <View style={{ gap: t.space.xs }}>
        <Text numberOfLines={3}>{line}</Text>
        {asked ? (
          <Text variant="small" color="onSurfaceVariant" numberOfLines={2}>
            {S.historyAsked(asked)}
          </Text>
        ) : null}
      </View>
      <View style={[styles.row, { gap: t.space.sm, flexWrap: 'wrap' }]}>
        {item.auto ? (
          <View style={[styles.row, { gap: t.space.xs, paddingHorizontal: t.space.sm, paddingVertical: 2, borderRadius: t.radius.sm, backgroundColor: t.colors.tertiaryContainer }]}>
            <Text variant="small" style={{ color: t.colors.onTertiaryContainer }}>
              {S.historyOvernight}
            </Text>
          </View>
        ) : null}
        <Text variant="small" color="onSurfaceVariant" style={{ flex: 1 }}>
          {now ? `${S.sheetNow} · ${clock(item.time)}` : clock(item.time)}
        </Text>
        {onRemove ? <Button title={S.historyRemove} variant="text" onPress={onRemove} /> : null}
        {onGoBack ? <Button title={S.sheetGoBack} variant="text" onPress={onGoBack} /> : null}
      </View>
    </View>
  );
}

/** A picture of the app in a w x h box, zoomed so `focus` fills it. */
function Crop({ uri, focus, aspect, w, h, label, dim }: { uri: string; focus: Focus | null; aspect: number; w: number; h: number; label?: string; dim?: boolean }) {
  const t = useTheme();
  const p = placeCrop(focus, aspect, w, h);
  return (
    <View style={{ width: w, height: h, borderRadius: t.radius.sm, overflow: 'hidden', backgroundColor: t.colors.surfaceContainerHighest, borderWidth: 1, borderColor: t.colors.outlineVariant }}>
      <Image source={{ uri }} style={{ position: 'absolute', width: p.width, height: p.height, left: p.left, top: p.top, opacity: dim ? 0.85 : 1 }} resizeMode="stretch" />
      {label ? (
        <View style={{ position: 'absolute', left: t.space.sm, bottom: t.space.sm, paddingHorizontal: t.space.sm, paddingVertical: 2, borderRadius: t.radius.sm, backgroundColor: dim ? t.colors.surfaceContainerHigh : t.colors.primaryContainer }}>
          <Text variant="small" style={{ color: dim ? t.colors.onSurfaceVariant : t.colors.onPrimaryContainer }}>
            {label}
          </Text>
        </View>
      ) : null}
    </View>
  );
}
