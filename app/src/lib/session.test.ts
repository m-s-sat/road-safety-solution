import { describe, expect, it } from 'vitest';
import { withSession } from './session';

describe('withSession', () => {
  it('adds the demo id to a link, keeping its query and hash', () => {
    expect(withSession('/demo', 'abcd1234')).toBe('/demo?s=abcd1234');
    expect(withSession('/driver?id=AMB-12', 'abcd1234')).toBe('/driver?id=AMB-12&s=abcd1234');
    expect(withSession('/alert?case=C-0001#steps', 'abcd1234')).toBe('/alert?case=C-0001&s=abcd1234#steps');
    expect(withSession('ws://localhost:8000/ws', 'abcd-1234_x')).toBe('ws://localhost:8000/ws?s=abcd-1234_x');
  });

  it('leaves the link alone when there is no id (server rendering)', () => {
    expect(withSession('/demo', '')).toBe('/demo');
  });
});
