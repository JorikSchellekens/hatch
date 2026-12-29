// Shopping List: a shared list per household (example for groups, SPEC 6.6).
// Two people adding "Milk" offline get one item: the id comes from the name.
import React from 'react';
import { TextInput, View, type TextStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import {
  AppBar,
  Appear,
  GroupSwitch,
  InviteButton,
  Press,
  Screen,
  Text,
  ThemeProvider,
  useData,
  useGroup,
  useHaptics,
  Toast,
  useList,
  useTheme,
} from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { itemId, sorted, type Item } from './logic';

/** The app's own colour: the same hex as app.json `color`, the only hex in the app. */
const COLOR = '#5E8C31';

export default function ShoppingList() {
  return (
    <ThemeProvider seed={COLOR}>
      <GroupSwitch name="Shopping List" title="One list for everyone" body="Add things, tick them off. Everyone sees the same list." placeholder="Flat 3">
        {(g, back) => <Household group={g} back={back} />}
      </GroupSwitch>
    </ThemeProvider>
  );
}

function Household({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const haptics = useHaptics();
  const db = useData(group.id);
  const g = useGroup(group.id);
  const items = useList<Item>('items', { group: group.id, order: 'id', limit: 500 });

  const [cleared, setCleared] = React.useState<typeof items.items>([]);

  const add = async (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    await db.put('items', itemId(clean), { name: clean, done: false });
  };

  const toggle = (item: Item & { id: string }) => {
    haptics.toggle();
    void db.update('items', item.id, { done: !item.done });
  };

  const list = sorted(items.items);
  const todo = list.filter((i) => !i.done);
  const got = list.filter((i) => i.done);
  const total = list.length;
  const pct = total ? Math.round((got.length / total) * 100) : 0;

  return (
    <>
      <AppBar title={g.info?.name ?? group.name} onBack={back} />
      <Screen footer={<Composer onAdd={(v) => void add(v)} />}>
        <View style={{ gap: t.space.xs, paddingTop: t.space.sm }}>
          <Text variant="label" color="onSurfaceVariant">
            {!total ? 'Empty list' : todo.length ? 'Still to grab' : 'Basket ready'}
          </Text>
          <Text
            variant="hero"
            color="primary"
            style={{ fontVariant: ['tabular-nums'] }}
            numberOfLines={1}
            adjustsFontSizeToFit
          >
            {!total ? 'Nothing yet' : todo.length ? `${todo.length} left` : 'All got'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
            <Text color="onSurfaceVariant" style={{ flex: 1 }}>
              {!total && (g.info ?? group).canChange ? 'Add something below. Everyone in the house sees it.' : `${got.length} of ${total} in the basket · ${g.status}`}
            </Text>
            <InviteButton groupId={group.id} variant="text" />
          </View>
          {total ? (
            <View style={{ height: 7, borderRadius: 4, backgroundColor: t.colors.surfaceContainerHigh, overflow: 'hidden', marginTop: t.space.xs }}>
              <View style={{ width: `${pct}%`, height: '100%', borderRadius: 4, backgroundColor: t.colors.primary }} />
            </View>
          ) : null}
        </View>

        {todo.length ? (
          <View style={{ gap: t.space.xs }}>
            {todo.map((i, idx) => (
              <Appear key={i.id} index={idx}>
                <Row item={i} onToggle={() => toggle(i)} />
              </Appear>
            ))}
          </View>
        ) : null}

        {got.length ? (
          <View style={{ gap: t.space.xs, marginTop: t.space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text variant="label" color="onSurfaceVariant">
                In the basket ({got.length})
              </Text>
              <Press
                onPress={() => {
                  setCleared(got);
                  got.forEach((i) => void db.del('items', i.id));
                }}
                hitSlop={12}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: t.colors.surfaceContainerHigh }}
              >
                <Text variant="label" color="primary">
                  Clear
                </Text>
              </Press>
            </View>
            {got.map((i) => (
              <Row key={i.id} item={i} onToggle={() => toggle(i)} />
            ))}
          </View>
        ) : null}
      </Screen>
      <Toast
        message={cleared.length ? `${cleared.length} cleared` : null}
        onDismiss={() => setCleared([])}
        action={{
          label: 'Undo',
          onPress: () => {
            haptics.undo();
            cleared.forEach(({ id, at, name, done, qty }) => void db.put('items', id, { name, done, ...(qty == null ? {} : { qty }) }, { at }));
            setCleared([]);
          },
        }}
      />
    </>
  );
}

function Row({ item, onToggle }: { item: Item; onToggle: () => void }) {
  const t = useTheme();
  return (
    <Press
      haptic={false}
      onPress={onToggle}
      accessibilityLabel={`${item.name}, ${item.done ? 'got' : 'needed'}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.md,
        paddingHorizontal: t.space.md,
        paddingVertical: 14,
        borderRadius: t.radius.lg,
        backgroundColor: item.done ? t.colors.surfaceContainerLow : t.colors.surfaceContainer,
      }}
    >
      <View
        style={{
          width: 26,
          height: 26,
          borderRadius: 13,
          borderWidth: item.done ? 0 : 2,
          borderColor: t.colors.outline,
          backgroundColor: item.done ? t.colors.primary : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {item.done ? <MaterialCommunityIcons name="check" size={16} color={t.colors.onPrimary} /> : null}
      </View>
      <Text
        variant="body"
        color={item.done ? 'onSurfaceVariant' : 'onSurface'}
        style={{
          flex: 1,
          fontSize: 17,
          textDecorationLine: item.done ? 'line-through' : 'none',
        }}
      >
        {item.name}
      </Text>
    </Press>
  );
}

function Composer({ onAdd }: { onAdd: (name: string) => void }) {
  const t = useTheme();
  const haptics = useHaptics();
  const [name, setName] = React.useState('');
  const ready = name.trim().length > 0;

  const submit = () => {
    if (!ready) return;
    haptics.tap();
    onAdd(name.trim());
    setName('');
  };

  const inputStyle: TextStyle = {
    flex: 1,
    height: 48,
    paddingHorizontal: 16,
    borderRadius: t.radius.lg,
    backgroundColor: t.colors.surfaceContainerHigh,
    color: t.colors.onSurface,
    fontSize: 16,
  };

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder="Milk, sourdough, lemons…"
        placeholderTextColor={t.colors.onSurfaceVariant}
        returnKeyType="done"
        onSubmitEditing={submit}
        style={inputStyle}
      />
      <Press
        haptic={false}
        onPress={submit}
        disabled={!ready}
        accessibilityLabel="Add item"
        style={{
          width: 48,
          height: 48,
          borderRadius: 24,
          backgroundColor: ready ? t.colors.primary : t.colors.surfaceContainerHigh,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <MaterialCommunityIcons name="plus" size={22} color={ready ? t.colors.onPrimary : t.colors.onSurfaceVariant} />
      </Press>
    </View>
  );
}
