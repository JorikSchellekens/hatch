export class File { constructor() { this.exists = false; this.uri = ''; } textSync() { return ''; } text() { return Promise.resolve(''); } write() { return Promise.resolve(); } delete() {} create() {} }
export class Directory { exists = false; list() { return []; } create() {} }
export const Paths = { cache: '/cache', document: '/doc' };
export default {};
