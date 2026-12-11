import { describe, expect, it } from 'vitest';

import { checkPlainData } from './guard';

describe('checkPlainData', () => {
  it('accepts plain JSON data, including code that starts with "data:"', () => {
    expect(
      checkPlainData({ a: 1, b: 'text', c: [true, null, { d: 'data: int = 5' }], e: undefined }),
    ).toBeNull();
  });

  it.each([
    ['an ArrayBuffer', { frame: new ArrayBuffer(8) }, 'ArrayBuffer'],
    ['a typed array', { pixels: new Uint8ClampedArray(4) }, 'Uint8ClampedArray'],
    ['a Blob', { image: new Blob(['x']) }, 'Blob'],
    ['a Date', { at: new Date() }, 'Date'],
    ['a Map', { m: new Map() }, 'Map'],
    ['an image data URL', { src: 'data:image/png;base64,iVBORw0KGgo=' }, 'data URLs'],
    ['a video data URL', ['data:video/webm,abc'], 'data URLs'],
    ['a non-finite number', { x: Number.NaN }, 'non-finite'],
    ['a function', { f: () => 1 }, 'unsupported type function'],
  ])('refuses %s', (_label, value, reason) => {
    expect(checkPlainData(value)).toContain(reason);
  });

  it('refuses very deep nesting', () => {
    let value: unknown = 1;
    for (let i = 0; i < 12; i++) value = { value };
    expect(checkPlainData(value)).toContain('nested deeper');
  });
});
