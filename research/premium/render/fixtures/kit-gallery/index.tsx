// Fixture: the kit components every app leans on, with their default props, so a
// change to the kit can be judged in one picture (research/premium/after-2026-12-10).
import React from 'react';
import { View } from 'react-native';
import { AppBar, BarChart, Button, Card, EmptyState, Grid, Hero, List, ListItem, Ring, Screen, SegmentedButtons, Slider, StatCard, Text } from '@hatch/kit';

const week = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((label, i) => ({ label, value: [5, 7, 4, 8, 6, 3, 6][i] }));

export default function Gallery() {
  const [tip, setTip] = React.useState('18');
  const [v, setV] = React.useState(0.4);
  return (
    <>
      <AppBar title="Kit gallery" />
      <Screen>
        <Hero label="Today" value="6" unit="of 8" caption="Two more glasses to go">
          <BarChart data={week} goal={8} />
        </Hero>
        <Grid columns={2}>
          <StatCard icon="fire" label="Streak" value={12} unit="days" tone="tertiary" />
          <StatCard icon="calendar-check" label="This week" value="86%" />
        </Grid>
        <SegmentedButtons value={tip} onValueChange={setTip} options={['10', '15', '18', '20'].map((p) => ({ value: p, label: `${p}%` }))} />
        <Slider value={v} onValueChange={setV} />
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
          <Ring value={0.72} size={120}>
            <Text variant="headline">72%</Text>
          </Ring>
          <View style={{ flex: 1, gap: 8 }}>
            <Button title="Start" />
            <Button title="Later" variant="tonal" />
          </View>
        </View>
        <Card>
          <Text variant="title">A card</Text>
          <Text color="onSurfaceVariant">Body text inside a card.</Text>
        </Card>
        <List>
          <ListItem title="Reading" supporting="Every evening" icon="book-open-variant" trailing={<Text>3</Text>} />
          <ListItem title="Stretching" supporting="Mornings" icon="human-handsup" trailing={<Text>5</Text>} />
        </List>
        <EmptyState icon="sprout" title="No plants yet" body="Add your first plant and Hatch tells you when it needs water." action={{ label: 'Add a plant', onPress: () => {} }} />
      </Screen>
    </>
  );
}
