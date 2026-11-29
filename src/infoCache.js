"use strict";

const DEFAULT_LIMIT = 8;

/*
 * Keeps the parsed info of the most recently viewed images, so switching back
 * to an image tab skips reading and parsing the file again. Each entry stores
 * the file's size and timestamps; a mismatch means the file changed, and the
 * entry is dropped.
 */
class ImageInfoCache {
  constructor(limit = DEFAULT_LIMIT) {
    this.entries = new Map();
    this.limit = limit;
  }

  get size() {
    return this.entries.size;
  }

  clear() {
    this.entries.clear();
  }

  delete(key) {
    this.entries.delete(key);
  }

  get(key, stats) {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    this.entries.delete(key);
    if (entry.signature !== statsSignature(stats)) {
      return undefined;
    }
    // Re-inserting moves the entry to the most recently used end.
    this.entries.set(key, entry);
    return entry.info;
  }

  set(key, stats, info) {
    this.entries.delete(key);
    this.entries.set(key, { info, signature: statsSignature(stats) });
    while (this.entries.size > this.limit) {
      const [oldest] = this.entries.keys();
      this.entries.delete(oldest);
    }
  }
}

function statsSignature(stats) {
  return [stats.size, stats.mtimeMs, stats.ctimeMs].join("|");
}

module.exports = {
  ImageInfoCache,
};
