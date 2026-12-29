// Word Game: take turns making words from the same nine letters (example for groups).
// Each game is replayed from its moves on every phone (logic.ts), so everyone
// sees the same turn, scores and leaderboard.
import React from 'react';
import { View } from 'react-native';
import { AppBar, Button, Card, Chip, GroupSwitch, InviteButton, List, ListItem, Screen, Section, Text, TextField, useData, useGroup, useList, useTheme } from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { fits, leaderboard, moveId, newLetters, points, replay, type Game, type Move } from './logic';

export default function WordGame() {
  return (
    <GroupSwitch name="Word Game" title="Play words with friends" body="Same nine letters for everyone. Take turns. Longer words score more." placeholder="Word nerds">
      {(g, back) => <Games group={g} back={back} />}
    </GroupSwitch>
  );
}

function Games({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const g = useGroup(group.id);
  // The last 20 games and their moves (move ids sort by game then turn).
  const games = useList<Game>('games', { group: group.id, order: 'oldest', limit: 20 });
  const moves = useList<Move>('moves', { group: group.id, order: 'id', limit: 500 });
  const [word, setWord] = React.useState('');
  const [openId, setOpenId] = React.useState<string | null>(null);
  const info = g.info ?? group;
  const who = (id: string | null) => (id === info.me ? 'You' : info.members.find((m) => m.id === id)?.name ?? 'Someone');
  const states = games.items.map((gm) => replay(gm, moves.items));
  const current = states.find((s) => s.game.id === openId) ?? [...states].reverse().find((s) => !s.over) ?? null;
  const board = leaderboard(states);

  const start = () => {
    if (info.members.length < 2) return;
    void db.add('games', { letters: newLetters(), players: info.members.map((m) => m.id), rounds: 3 }).then((r) => setOpenId(r.id));
  };
  const play = async () => {
    if (!current || current.turn !== info.me) return;
    const w = word.trim().toUpperCase();
    if (!fits(w, current.game.letters) || current.moves.some((m) => m.word.toUpperCase() === w)) return;
    const n = current.moves.length;
    await db.put('moves', moveId(current.game.id, n), { game: current.game.id, n, word: w });
    setWord('');
  };
  const ok = current ? fits(word, current.game.letters) && !current.moves.some((m) => m.word.toUpperCase() === word.trim().toUpperCase()) : false;

  return (
    <Screen scroll>
      <AppBar title={info.name} onBack={back} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton groupId={group.id} variant="text" />
        </View>
        {current ? (
          <Card variant="filled">
            <Text variant="headline" style={{ letterSpacing: 6, textAlign: 'center' }}>
              {current.game.letters}
            </Text>
            <Text color="onSurfaceVariant">{current.over ? 'Game over' : current.turn === info.me ? 'Your turn' : `${who(current.turn)}'s turn`}</Text>
            {current.turn === info.me && info.canChange ? (
              <>
                <TextField label="Your word" value={word} onChangeText={setWord} />
                <Button title={ok ? `Play for ${points(word)}` : 'Play'} disabled={!ok} onPress={() => void play()} />
              </>
            ) : null}
            {current.moves.map((m) => (
              <Text key={m.id}>
                {who(m.by)}: {m.word} ({points(m.word)})
              </Text>
            ))}
            <Text>{Object.entries(current.scores).map(([p, s]) => `${who(p)} ${s}`).join(' · ')}</Text>
          </Card>
        ) : (
          <Text color="onSurfaceVariant">{info.members.length < 2 ? 'Add someone to play.' : 'No game going.'}</Text>
        )}
        {info.canChange ? <Button title="New game" variant="tonal" onPress={start} disabled={info.members.length < 2} /> : null}
        {states.length > 1 ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.xs }}>
            {states.map((s, i) => (
              <Chip key={s.game.id} label={`Game ${i + 1}${s.over ? '' : ' (on)'}`} selected={current?.game.id === s.game.id} onPress={() => setOpenId(s.game.id)} />
            ))}
          </View>
        ) : null}
        <Section title="Leaderboard">
          <List>
            {board.map((b) => (
              <ListItem key={b.member} title={who(b.member)} supporting={`${b.wins} wins`} trailing={<Text>{b.points}</Text>} />
            ))}
          </List>
        </Section>
      </View>
    </Screen>
  );
}
