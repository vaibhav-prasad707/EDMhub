import { describe, expect, it } from 'vitest';
import { Transport } from './transport';

describe('Transport', () => {
  it('stands still until played', () => {
    const t = new Transport(30);
    expect(t.position(100)).toBe(0);
    t.seek(5, 100);
    expect(t.position(200)).toBe(5);
  });

  it('advances with the clock while playing and freezes on pause', () => {
    const t = new Transport(30);
    t.play(10);
    expect(t.position(12)).toBeCloseTo(2);
    t.pause(12);
    expect(t.position(20)).toBeCloseTo(2);
    t.play(20);
    expect(t.position(21)).toBeCloseTo(3);
  });

  it('scales by the playback rate and keeps the position when the rate changes', () => {
    const t = new Transport(60);
    t.play(0);
    t.setRate(2, 0);
    expect(t.position(5)).toBeCloseTo(10);
    t.setRate(0.5, 5);
    expect(t.position(5)).toBeCloseTo(10);
    expect(t.position(9)).toBeCloseTo(12);
  });

  it('clamps at the end of a song with no loop', () => {
    const t = new Transport(10);
    t.play(0);
    expect(t.position(25)).toBe(10);
  });

  it('wraps inside a loop region', () => {
    const t = new Transport(30);
    t.setLoop({ start: 2, end: 6 }, 0);
    t.seek(5, 0);
    t.play(0);
    expect(t.position(0.5)).toBeCloseTo(5.5);
    expect(t.position(2)).toBeCloseTo(3); // raw 7 -> 2 + (5 % 4)
    expect(t.position(9)).toBeCloseTo(2 + ((14 - 2) % 4)); // raw 14 -> back at the loop start
  });

  it('keeps the intro before the loop start playable once', () => {
    const t = new Transport(30);
    t.setLoop({ start: 2, end: 6 }, 0);
    t.seek(0, 0);
    t.play(0);
    expect(t.position(1)).toBeCloseTo(1);
    expect(t.position(7)).toBeCloseTo(2 + (7 - 2) % 4);
  });

  it('wraps a seek that lands past the loop end', () => {
    const t = new Transport(30);
    t.setLoop({ start: 2, end: 6 }, 0);
    t.seek(10, 0);
    expect(t.position(0)).toBeCloseTo(2 + (8 % 4));
  });

  it('rebases when the loop is toggled mid-play', () => {
    const t = new Transport(30);
    t.play(0);
    expect(t.position(3)).toBeCloseTo(3);
    t.setLoop({ start: 0, end: 4 }, 3);
    expect(t.position(3)).toBeCloseTo(3);
    expect(t.position(6)).toBeCloseTo(2); // 3 + 3 = 6 -> wraps in a 4 s loop
    t.setLoop(null, 6);
    expect(t.position(8)).toBeCloseTo(4);
  });

  it('clamps seeks to the song', () => {
    const t = new Transport(10);
    t.seek(-4, 0);
    expect(t.position(0)).toBe(0);
    t.seek(99, 0);
    expect(t.position(0)).toBe(10);
  });

  it('ignores a second play and a pause while stopped', () => {
    const t = new Transport(10);
    t.pause(1);
    t.play(1);
    t.play(5);
    expect(t.position(6)).toBeCloseTo(5);
  });
});
