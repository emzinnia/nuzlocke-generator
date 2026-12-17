// Zero-based indices preserve gaps when a party slot is empty.
export function gridPosition(index: number, columns: number) {
  if (!Number.isSafeInteger(index) || index < 0 || !Number.isSafeInteger(columns) || columns < 1)
    throw new RangeError("Expected a non-negative index and a positive column count");
  return { column: index % columns, row: Math.floor(index / columns) };
}

export function squareCrop(width: number, height: number) {
  if (!Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1)
    throw new RangeError("Expected positive integer image dimensions");
  const side = Math.min(width, height);
  return {
    x: Math.floor((width - side) / 2),
    y: Math.floor((height - side) / 2),
    width: side,
    height: side,
  };
}
