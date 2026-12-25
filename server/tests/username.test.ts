import { describe, expect, it } from 'vitest';
import { usernameCandidates, usernameKey, usernameProblem } from '../src/lib/username';

describe('usernameProblem', () => {
  it('accepts letters, digits and the four allowed characters', () => {
    for (const name of ['harsh', 'Harsh_17', 'a-b', 'fit#1', '@harsh', 'abc', 'A1_#@-z']) expect(usernameProblem(name)).toBeNull();
  });

  it('turns away anything else', () => {
    expect(usernameProblem('ab')).toMatch(/at least 3/);
    expect(usernameProblem('a'.repeat(21))).toMatch(/at most 20/);
    for (const name of ['har sh', 'harsh.a', 'harsh!', 'हर्ष123', 'a/b/c', 'emoji😀']) expect(usernameProblem(name)).toMatch(/only letters/);
    expect(usernameProblem('_#@-')).toMatch(/letter or number/);
  });

  it('ignores spaces around the name', () => {
    expect(usernameProblem('  harsh  ')).toBeNull();
  });
});

describe('usernameKey', () => {
  it('treats letter case as the same name', () => {
    expect(usernameKey('Harsh_17')).toBe(usernameKey('hARSH_17'));
  });
});

describe('usernameCandidates', () => {
  it('offers valid names that differ from the one typed and from each other', () => {
    const offered = usernameCandidates('harsh', 'Harsh Arora');
    expect(offered.length).toBeGreaterThanOrEqual(5);
    for (const name of offered) expect(usernameProblem(name)).toBeNull();
    expect(new Set(offered.map(usernameKey)).size).toBe(offered.length);
    expect(offered.map(usernameKey)).not.toContain('harsh');
    expect(offered).toContain('harsh_arora');
  });

  it('still offers something when what was typed cannot be used at all', () => {
    const offered = usernameCandidates('!!', null);
    expect(offered.length).toBeGreaterThan(0);
    for (const name of offered) expect(usernameProblem(name)).toBeNull();
  });

  it('keeps long names within the limit', () => {
    for (const name of usernameCandidates('a'.repeat(20), 'Someone With A Very Long Name Indeed')) expect(name.length).toBeLessThanOrEqual(20);
  });
});
