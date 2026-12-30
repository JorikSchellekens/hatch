// The pattern for a page: every part once (design/next/BUILD.md). Only test builds load it (adb shell setprop debug.hatch.state page).
// Copy it, take out what you do not need, and put the words in strings.ts and design/COPY.md.
import React from 'react';
import { closePage, deeper, definePage } from '../page';
import { First } from '../PageSlot';
import { Buttons, Do, Group, Head, Line, Say, SwitchLine } from '../parts';

function Body({ name }: { name: string }) {
  const [on, setOn] = React.useState(true);
  return (
    <>
      {/* What the page is for: it opens just this high. */}
      <First>
        <Head title={name} />
        <Say kind="second" soft>Changed today, 14:10</Say>
        <Buttons>
          <Do word="Open" onPress={closePage} />
          <Do word="See its past" quiet onPress={() => deeper(past, { name })} />
        </Buttons>
      </First>
      <Group title="What it can use">
        <SwitchLine title="Your calendar" second="It can only read it" on={on} onChange={setOn} />
        <Line title="People" second="Only you" go onPress={() => deeper(past, { name })} />
      </Group>
      <Group>
        <Line title={`Remove ${name}`} second="You can bring it back" onPress={closePage} />
      </Group>
    </>
  );
}

/** One level deeper: the same file, or its own when it is long. */
const past = definePage<{ name: string }>({
  name: 'example.past',
  Body: ({ name }) => (
    <>
      <Head title={`The past of ${name}`} />
      {Array.from({ length: 24 }, (_, i) => (
        <Line key={i} title={`You asked: change number ${24 - i}`} second="Go back to here" onPress={closePage} />
      ))}
    </>
  ),
});

export default definePage<{ name: string }>({
  name: 'example',
  // With `say` the words go to the page. Leave `field` out and the field finds and makes, as on home.
  field: ({ name }) => ({ placeholder: 'What should change?', verb: 'Change', say: (words) => console.log(`[hatch] ${name}: ${words}`) }),
  Body,
});
