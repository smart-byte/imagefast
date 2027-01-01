import { describe, expect, it } from 'vitest';
import { isRawFile } from './raw';
import { grayToRgba, rgbToRgba } from './canvas';

describe('isRawFile', () => {
  it('detects by mime type or extension', () => {
    expect(isRawFile({ name: 'IMG_0001.CR2', type: '' })).toBe(true);
    expect(isRawFile({ name: 'shot.dng', type: 'image/x-adobe-dng' })).toBe(true);
    expect(isRawFile({ name: 'shot.jpg', type: 'image/jpeg' })).toBe(false);
    expect(isRawFile({ name: 'noext', type: '' })).toBe(false);
    expect(isRawFile({ name: 'nx300.SRW', type: '' })).toBe(true);
    expect(isRawFile({ name: 'blob', type: 'image/x-canon-cr3' })).toBe(true);
    expect(isRawFile({ name: 'blob', type: 'image/x-panasonic-rw2' })).toBe(true);
    expect(isRawFile({})).toBe(false);
  });
});

describe('grayToRgba', () => {
  it('copies a gray sample to the three colour channels', () => {
    expect([...grayToRgba(new Uint8Array([7, 200]), 2, 1)]).toEqual([7, 7, 7, 255, 200, 200, 200, 255]);
  });
});

describe('rgbToRgba', () => {
  it('adds an opaque alpha channel', () => {
    expect([...rgbToRgba(new Uint8Array([1, 2, 3, 4, 5, 6]), 2, 1)]).toEqual([1, 2, 3, 255, 4, 5, 6, 255]);
  });
});
