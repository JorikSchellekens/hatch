import React from 'react';
import { View } from 'react-native';
import { Text, useTheme } from '@hatch/kit';

/**
 * Claude's replies use a little Markdown ("**Sleep check-in:**", "- " bullets).
 * Shown as plain characters they look broken (device 2026-12-07): draw bold and
 * bullet lines; everything else stays plain text.
 */
export function RichAnswer({ text }: { text: string }) {
  const t = useTheme();
  const lines = text.replace(/\r/g, '').split('\n');
  return (
    <View style={{ gap: 2 }}>
      {lines.map((raw, i) => {
        const bullet = /^\s*([-*\u2022]|\d+[.)])\s+/.exec(raw);
        const body = bullet ? raw.slice(bullet[0].length) : raw;
        if (!body.trim()) return <View key={i} style={{ height: t.space.xs }} />;
        const inline = boldParts(body.replace(/^#{1,6}\s+/, ''));
        return bullet ? (
          <View key={i} style={{ flexDirection: 'row', gap: t.space.sm, paddingLeft: t.space.xs }}>
            <Text>{/^\d/.test(bullet[1]) ? bullet[1] : '\u2022'}</Text>
            <Text selectable style={{ flex: 1 }}>{inline}</Text>
          </View>
        ) : (
          // Long-press to select and copy (power users).
          <Text key={i} selectable>{inline}</Text>
        );
      })}
    </View>
  );
}

function boldParts(line: string): React.ReactNode[] {
  return line.split(/(\*\*[^*]+\*\*|__[^_]+__)/g).map((part, i) =>
    /^(\*\*|__).+(\*\*|__)$/.test(part) ? (
      <Text key={i} style={{ fontWeight: '600' }}>
        {part.slice(2, -2)}
      </Text>
    ) : (
      part.replace(/(^|\s)[*_]([^*_\s][^*_]*)[*_](?=\s|$|[.,;:!?])/g, '$1$2').replace(/`([^`]+)`/g, '$1')
    )
  );
}
