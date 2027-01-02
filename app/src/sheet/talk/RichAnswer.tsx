// Claude's replies use a little Markdown ("**Sleep check-in:**", "- " bullets). As plain characters they look
// broken (device 2026-12-07): bold and lists are drawn, everything else stays plain text.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '@hatch/kit';
import { useSheetInk } from '../ink';
import { Say } from '../parts';
import { TYPE } from '../tokens';

export function RichAnswer({ text }: { text: string }) {
  return (
    <View style={styles.lines}>
      {text.replace(/\r/g, '').split('\n').map((raw, i) => {
        const bullet = /^\s*([-*\u2022]|\d+[.)])\s+/.exec(raw);
        const body = bullet ? raw.slice(bullet[0].length) : raw;
        if (!body.trim()) return <View key={i} style={styles.empty} />;
        const words = <Say kind="answer" selectable>{bold(body.replace(/^#{1,6}\s+/, ''))}</Say>;
        return bullet ? (
          <View key={i} style={styles.item}>
            <Say kind="answer">{/^\d/.test(bullet[1]) ? bullet[1] : '\u2022'}</Say>
            <View style={styles.fill}>{words}</View>
          </View>
        ) : (
          <View key={i}>{words}</View>
        );
      })}
    </View>
  );
}

const bold = (line: string): React.ReactNode[] =>
  line.split(/(\*\*[^*]+\*\*|__[^_]+__)/g).map((part, i) =>
    /^(\*\*|__).+(\*\*|__)$/.test(part) ? (
      <Bold key={i}>{part.slice(2, -2)}</Bold>
    ) : (
      part.replace(/(^|\s)[*_]([^*_\s][^*_]*)[*_](?=\s|$|[.,;:!?])/g, '$1$2').replace(/`([^`]+)`/g, '$1')
    )
  );

const Bold = ({ children }: { children: string }) => <Text style={[TEXT, { color: useSheetInk().ink }]}>{children}</Text>;

const [fontSize, lineHeight] = TYPE.answer;
const TEXT = { fontSize, lineHeight, fontWeight: '600' as const };
const styles = StyleSheet.create({
  lines: { gap: 2, maxWidth: '96%' },
  empty: { height: 6 },
  item: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
});
