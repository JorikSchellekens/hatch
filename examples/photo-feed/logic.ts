// Photo Feed: photos with captions and likes. Pure, shared by the app and its sync test.
import type { HatchFile, DataRecord } from 'hatch';

export type Photo = { file: HatchFile; caption: string };
/** One like per person per photo: id = `${photo}_${member}`. */
export type Like = { photo: string };

export const likeId = (photo: string, member: string) => `${photo}_${member}`.slice(0, 64);

export type FeedItem = DataRecord<Photo> & { likes: number; likedByMe: boolean };

/** Newest first, with like counts. */
export function feed(photos: DataRecord<Photo>[], likes: DataRecord<Like>[], me: string): FeedItem[] {
  const count = new Map<string, number>();
  const mine = new Set<string>();
  for (const l of likes) {
    count.set(l.photo, (count.get(l.photo) ?? 0) + 1);
    if (l.by === me) mine.add(l.photo);
  }
  return photos
    .map((p) => ({ ...p, likes: count.get(p.id) ?? 0, likedByMe: mine.has(p.id) }))
    .sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
}
