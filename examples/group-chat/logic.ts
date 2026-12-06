// Group Chat: messages, reactions and who has read what. Pure, shared by the app and its sync test.
import type { GroupRecord } from 'hatch';

export type Message = { text: string };
/** One reaction per person per message per kind: id = `${msg}_${member}_${kind}`. */
export type Reaction = { msg: string; kind: ReactionKind };
/** One record per member (id = member id): the newest message time they have seen. */
export type Read = { upTo: number };

export const KINDS = ['heart', 'thumb-up', 'emoticon-happy-outline', 'fire'] as const;
export type ReactionKind = (typeof KINDS)[number];

export const reactionId = (msg: string, member: string, kind: ReactionKind) => `${msg.slice(0, 20)}_${member.slice(0, 20)}_${KINDS.indexOf(kind)}`;

export type Line = GroupRecord<Message> & { reactions: { kind: ReactionKind; count: number; mine: boolean }[]; seenBy: string[] };

/** Oldest first. seenBy: other members whose read mark reached this message. */
export function thread(messages: GroupRecord<Message>[], reactions: GroupRecord<Reaction>[], reads: GroupRecord<Read>[], me: string): Line[] {
  const byMsg = new Map<string, GroupRecord<Reaction>[]>();
  for (const r of reactions) byMsg.set(r.msg, [...(byMsg.get(r.msg) ?? []), r]);
  return [...messages]
    .sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1))
    .map((m) => {
      const rs = byMsg.get(m.id) ?? [];
      const kinds = KINDS.map((k) => ({ kind: k, count: rs.filter((r) => r.kind === k).length, mine: rs.some((r) => r.kind === k && r.by === me) })).filter((k) => k.count > 0);
      const seenBy = reads.filter((r) => r.id !== me && r.id !== m.by && r.upTo >= m.at).map((r) => r.id).sort();
      return { ...m, reactions: kinds, seenBy };
    });
}

/** Messages from others newer than my read mark. */
export function unread(messages: GroupRecord<Message>[], reads: GroupRecord<Read>[], me: string): number {
  const upTo = reads.find((r) => r.id === me)?.upTo ?? 0;
  return messages.filter((m) => m.by !== me && m.at > upTo).length;
}
