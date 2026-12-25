import { describe, expect, it } from 'vitest';
import { isMixable } from './mixable';

describe('isMixable', () => {
  it('accepts iTunes preview clips', () => {
    expect(isMixable({ previewUrl: 'https://audio-ssl.itunes.apple.com/itunes-assets/x/y.m4a' })).toBe(true);
  });
  it('rejects tracks with no preview', () => {
    expect(isMixable({ previewUrl: null })).toBe(false);
    expect(isMixable({})).toBe(false);
    expect(isMixable({ previewUrl: '' })).toBe(false);
  });
  it('rejects hosts that do not allow cross-origin reads', () => {
    expect(isMixable({ previewUrl: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3' })).toBe(false);
  });
  it('rejects plain http and look-alike hosts', () => {
    expect(isMixable({ previewUrl: 'http://audio-ssl.itunes.apple.com/x.m4a' })).toBe(false);
    expect(isMixable({ previewUrl: 'https://audio-ssl.itunes.apple.com.evil.example/x.m4a' })).toBe(false);
    expect(isMixable({ previewUrl: 'https://evil.example/audio-ssl.itunes.apple.com' })).toBe(false);
  });
  it('rejects garbage', () => {
    expect(isMixable({ previewUrl: 'not a url' })).toBe(false);
  });
});
