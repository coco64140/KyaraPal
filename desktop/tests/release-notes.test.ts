import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import { notesSince, RELEASE_NOTES, type ReleaseNote } from '../src/renderer/release-notes';

const note = (version: string): ReleaseNote => ({ version, headline: version, added: [] });

describe('release notes', () => {
  it('exist for the version about to be published, first in the list', () => {
    expect(RELEASE_NOTES[0].version, 'Write the notes of this version in src/renderer/release-notes.ts').toBe(pkg.version);
    expect(RELEASE_NOTES[0].added.length + (RELEASE_NOTES[0].fixed?.length ?? 0)).toBeGreaterThan(0);
  });

  it('cover every version skipped since the last look, and nothing beyond the installed one', () => {
    const notes = ['1.11.0', '1.10.0', '1.9.0', '1.5.0'].map(note);
    const versions = (installed: string, seen: string) => notesSince(installed, seen, notes).map((n) => n.version);
    expect(versions('1.10.0', '1.5.0')).toEqual(['1.10.0', '1.9.0']);
    expect(versions('1.10.0', '1.10.0')).toEqual([]);
    expect(versions('1.9.0', '')).toEqual(['1.9.0', '1.5.0']);
  });
});
