"use strict";

const { iccDescription } = require("./icc");

const COLOR_PRIMARIES = {
  1: "BT.709",
  4: "BT.470 M",
  5: "BT.601",
  6: "BT.601",
  9: "BT.2020",
  11: "DCI P3",
  12: "Display P3",
  22: "EBU 3213",
};

const TRANSFER_CHARACTERISTICS = {
  1: "BT.709",
  4: "BT.470 M",
  5: "BT.601",
  6: "BT.601",
  8: "Linear",
  13: "sRGB",
  14: "BT.2020",
  15: "BT.2020",
  16: "PQ",
  18: "HLG",
};

// The irot box turns the image anticlockwise; EXIF names count clockwise turns.
const ROTATION_BY_ANGLE = {
  0: null,
  1: "Rotated 270°",
  2: "Rotated 180°",
  3: "Rotated 90°",
};

const MIRROR_BY_AXIS = {
  0: "Flipped horizontally",
  1: "Flipped vertically",
};

const ISO_CONTAINERS = new Set([
  "dinf",
  "edts",
  "iprp",
  "mdia",
  "minf",
  "moof",
  "moov",
  "stbl",
  "traf",
  "udta",
]);

/*
 * AVIF and HEIC files hold several images: the primary image, plus tiles,
 * thumbnails and alpha planes. Each has its own size and channel properties,
 * so the properties are read for the primary item only. Files without item
 * associations fall back to the largest size and the first channel layout.
 */
function readIsobmffInfo(buffer) {
  const layout = readItemLayout(buffer);
  const found = {
    angle: null,
    axis: null,
    bitDepth: null,
    bitsPerPixel: null,
    colorType: null,
    height: null,
    width: null,
  };
  for (const property of primaryProperties(layout)) {
    applyProperty(buffer, property, found);
  }
  if (found.width === null || found.height === null) {
    return null;
  }
  const parsed = {
    bitDepth: found.bitDepth,
    bitsPerPixel: found.bitsPerPixel,
    colorType: found.colorType,
    height: found.height,
    width: found.width,
  };
  for (const key of ["colorPrimaries", "colorProfile", "transfer"]) {
    if (found[key]) {
      parsed[key] = found[key];
    }
  }
  for (const key of ["maxCll", "maxFall"]) {
    if (typeof found[key] === "number") {
      parsed[key] = found[key];
    }
  }
  const orientation = transformOrientation(found);
  if (orientation) {
    parsed.orientation = orientation;
  }
  return parsed;
}

function readItemLayout(buffer) {
  const layout = {
    associations: new Map(),
    primary: null,
    properties: [],
  };
  function visit(type, contentStart, contentEnd) {
    if (type === "meta") {
      if (contentStart + 4 < contentEnd) {
        walkBoxes(buffer, contentStart + 4, contentEnd, visit);
      }
    } else if (type === "ipco") {
      walkBoxes(buffer, contentStart, contentEnd, (child, start, end) => {
        layout.properties.push({ end, start, type: child });
      });
    } else if (type === "pitm") {
      layout.primary = readPrimaryItem(buffer, contentStart, contentEnd);
    } else if (type === "ipma") {
      readAssociations(buffer, contentStart, contentEnd, layout.associations);
    } else if (ISO_CONTAINERS.has(type)) {
      walkBoxes(buffer, contentStart, contentEnd, visit);
    }
  }
  walkBoxes(buffer, 0, buffer.length, visit);
  return layout;
}

function primaryProperties(layout) {
  const indexes =
    layout.primary === null
      ? undefined
      : layout.associations.get(layout.primary);
  if (!indexes) {
    return layout.properties;
  }
  return indexes.map((index) => layout.properties[index - 1]).filter(Boolean);
}

function readPrimaryItem(buffer, start, end) {
  const version = start < end ? buffer[start] : null;
  if (version === 0 && start + 6 <= end) {
    return buffer.readUInt16BE(start + 4);
  }
  if (version !== null && version > 0 && start + 8 <= end) {
    return buffer.readUInt32BE(start + 4);
  }
  return null;
}

function readAssociations(buffer, start, end, associations) {
  if (start + 8 > end) {
    return;
  }
  const version = buffer[start];
  const wideIndexes = (buffer[start + 3] & 1) === 1;
  const idSize = version < 1 ? 2 : 4;
  const indexSize = wideIndexes ? 2 : 1;
  const count = buffer.readUInt32BE(start + 4);
  let offset = start + 8;
  for (let entry = 0; entry < count; entry += 1) {
    if (offset + idSize + 1 > end) {
      return;
    }
    const item =
      idSize === 2 ? buffer.readUInt16BE(offset) : buffer.readUInt32BE(offset);
    const associationCount = buffer[offset + idSize];
    offset += idSize + 1;
    if (offset + associationCount * indexSize > end) {
      return;
    }
    const indexes = [];
    for (let index = 0; index < associationCount; index += 1) {
      indexes.push(
        wideIndexes
          ? buffer.readUInt16BE(offset) & 0x7fff
          : buffer[offset] & 0x7f,
      );
      offset += indexSize;
    }
    // An item's associations can be split across several ipma boxes.
    associations.set(item, [...(associations.get(item) ?? []), ...indexes]);
  }
}

function applyProperty(buffer, property, found) {
  const { end, start, type } = property;
  if (type === "ispe" && end - start >= 12) {
    const width = buffer.readUInt32BE(start + 4);
    const height = buffer.readUInt32BE(start + 8);
    if (found.width === null || width * height > found.width * found.height) {
      found.width = width;
      found.height = height;
    }
  } else if (type === "pixi" && end - start >= 6 && found.bitDepth === null) {
    readPixelInformation(buffer, start, end, found);
  } else if (type === "colr") {
    readColorInformation(buffer, start, end, found);
  } else if (type === "irot" && end - start >= 1) {
    found.angle = buffer[start] & 0x03;
  } else if (type === "imir" && end - start >= 1) {
    found.axis = buffer[start] & 0x01;
  } else if (type === "clli" && end - start >= 4) {
    found.maxCll = buffer.readUInt16BE(start);
    found.maxFall = buffer.readUInt16BE(start + 2);
  }
}

function readPixelInformation(buffer, start, end, found) {
  const channels = buffer[start + 4];
  if (channels < 1 || start + 4 + channels >= end) {
    return;
  }
  const samples = [];
  for (let index = 0; index < channels; index += 1) {
    samples.push(buffer[start + 5 + index]);
  }
  [found.bitDepth] = samples;
  found.bitsPerPixel = samples.reduce((sum, sample) => sum + sample, 0);
  found.colorType = colorTypeFromChannels(channels);
}

function walkBoxes(buffer, start, end, visitor) {
  let offset = start;
  while (offset + 8 <= end) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString("ascii", offset + 4, offset + 8);
    let header = 8;
    if (size === 1) {
      if (offset + 16 > end) {
        return;
      }
      const large = buffer.readBigUInt64BE(offset + 8);
      if (large > BigInt(Number.MAX_SAFE_INTEGER)) {
        return;
      }
      size = Number(large);
      header = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (!Number.isFinite(size) || size < header || offset + size > end) {
      return;
    }
    visitor(type, offset + header, offset + size);
    offset += size;
  }
}

function readColorInformation(buffer, start, end, found) {
  if (end - start < 4) {
    return;
  }
  const colourType = buffer.toString("ascii", start, start + 4);
  if (colourType === "nclx" && end - start >= 11) {
    found.colorPrimaries = colorCodeName(
      buffer.readUInt16BE(start + 4),
      COLOR_PRIMARIES,
    );
    found.transfer = colorCodeName(
      buffer.readUInt16BE(start + 6),
      TRANSFER_CHARACTERISTICS,
    );
    return;
  }
  if (colourType === "rICC" || colourType === "prof") {
    found.colorProfile = iccDescription(buffer.subarray(start + 4, end));
  }
}

/*
 * A rotation and a mirror together depend on the order they are applied in,
 * so only a lone rotation or mirror is named.
 */
function transformOrientation({ angle, axis }) {
  if (angle !== null && axis === null) {
    return ROTATION_BY_ANGLE[angle];
  }
  if (axis !== null && (angle === null || angle === 0)) {
    return MIRROR_BY_AXIS[axis];
  }
  return null;
}

function colorCodeName(code, names) {
  return names[code] ?? `Code ${code}`;
}

function colorTypeFromChannels(count) {
  if (count === 1) {
    return "Grayscale";
  }
  if (count === 3) {
    return "RGB";
  }
  if (count === 4) {
    return "RGBA";
  }
  return null;
}

module.exports = {
  readIsobmffInfo,
};
