// Seeds a day of glasses before the app mounts (render fixture, research only).
import hatch from 'hatch';
const at = (h: number, m: number) => new Date(new Date().setHours(h, m, 0, 0)).getTime();
const db = hatch.data();
for (const [h, m] of [[7, 40], [9, 15], [11, 5], [13, 30], [15, 50]]) void db.add('glasses', { ml: 250 }, { at: at(h, m) });
for (let d = 1; d <= 6; d++) for (let i = 0; i < [6, 8, 4, 7, 9, 5][d - 1]; i++) void db.add('glasses', { ml: 250 }, { at: at(9, 0) - d * 86400000 + i * 3600000 });
