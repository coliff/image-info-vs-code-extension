"use strict";

function iccDescription(profile) {
  if (!Buffer.isBuffer(profile) || profile.length < 132) {
    return null;
  }
  if (profile.toString("ascii", 36, 40) !== "acsp") {
    return null;
  }
  const count = profile.readUInt32BE(128);
  if (count < 1 || count > 1000) {
    return null;
  }
  let offset = 132;
  for (let index = 0; index < count; index += 1) {
    if (offset + 12 > profile.length) {
      return null;
    }
    const signature = profile.toString("ascii", offset, offset + 4);
    const tagOffset = profile.readUInt32BE(offset + 4);
    const tagSize = profile.readUInt32BE(offset + 8);
    offset += 12;
    if (signature !== "desc") {
      continue;
    }
    return readDescriptionTag(profile, tagOffset, tagSize);
  }
  return null;
}

function readDescriptionTag(profile, tagOffset, tagSize) {
  if (tagSize < 8 || tagOffset < 0 || tagOffset + 8 > profile.length) {
    return null;
  }
  const end = Math.min(profile.length, tagOffset + tagSize);
  const type = profile.toString("ascii", tagOffset, tagOffset + 4);
  if (type === "desc") {
    if (tagOffset + 12 > end) {
      return null;
    }
    const length = profile.readUInt32BE(tagOffset + 8);
    const start = tagOffset + 12;
    const textEnd = Math.min(end, start + Math.max(0, length));
    return cleanProfileText(profile.toString("latin1", start, textEnd));
  }
  if (type === "mluc") {
    return readLocalizedDescription(profile, tagOffset, end);
  }
  if (type === "text") {
    return cleanProfileText(profile.toString("latin1", tagOffset + 8, end));
  }
  return null;
}

function readLocalizedDescription(profile, tagOffset, end) {
  if (tagOffset + 28 > end) {
    return null;
  }
  const records = profile.readUInt32BE(tagOffset + 8);
  const recordSize = profile.readUInt32BE(tagOffset + 12);
  if (records < 1 || recordSize < 12 || tagOffset + 16 + recordSize > end) {
    return null;
  }
  const record = tagOffset + 16;
  const length = profile.readUInt32BE(record + 4);
  const stringOffset = profile.readUInt32BE(record + 8);
  const start = tagOffset + stringOffset;
  const textEnd = Math.min(end, start + length);
  if (start < tagOffset || start >= textEnd) {
    return null;
  }
  let text = "";
  for (let offset = start; offset + 1 < textEnd; offset += 2) {
    const code = profile.readUInt16BE(offset);
    if (code === 0) {
      break;
    }
    text += String.fromCharCode(code);
  }
  return cleanProfileText(text);
}

function cleanProfileText(value) {
  let cleaned = "";
  for (const character of value) {
    if (character.codePointAt(0) > 31) {
      cleaned += character;
    }
  }
  cleaned = cleaned.trim();
  if (!cleaned) {
    return null;
  }
  return cleaned.length > 120 ? `${cleaned.slice(0, 120)}…` : cleaned;
}

module.exports = {
  iccDescription,
};
