// Meetup Poll: options (times or places) and everyone's yes / maybe / no. Pure, shared by the app and its sync test.
import type { GroupRecord } from 'hatch';

export type Option = { label: string };
export type Answer = 'yes' | 'maybe' | 'no';
/** One vote per person per option: id = `${option}_${member}`. */
export type Vote = { option: string; answer: Answer };

export const voteId = (option: string, member: string) => `${option.slice(0, 31)}_${member.slice(0, 32)}`;

export type Tally = { option: GroupRecord<Option>; yes: string[]; maybe: string[]; no: string[]; score: number };

/** Each option with who answered what; score = 2 per yes + 1 per maybe. Best first. */
export function tally(options: GroupRecord<Option>[], votes: GroupRecord<Vote>[]): Tally[] {
  return options
    .map((o) => {
      const vs = votes.filter((v) => v.option === o.id);
      const who = (a: Answer) => vs.filter((v) => v.answer === a).map((v) => v.by).sort();
      const yes = who('yes');
      const maybe = who('maybe');
      return { option: o, yes, maybe, no: who('no'), score: yes.length * 2 + maybe.length };
    })
    .sort((a, b) => b.score - a.score || a.option.at - b.option.at || (a.option.id < b.option.id ? -1 : 1));
}
