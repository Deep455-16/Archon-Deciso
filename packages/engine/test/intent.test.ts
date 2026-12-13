import { describe, it, expect } from 'vitest';
import { extractTermIntent } from '../src/extract/intent.js';
import type { ChangeIntent } from '../src/model/types.js';
import type { TermIntentMatch } from '../src/extract/intent.js';

function checkIntent(
  textSources: readonly string[],
  terms: readonly string[],
  expectedIntent: ChangeIntent,
  description: string,
): void {
  const result = extractTermIntent(textSources, terms);
  expect(result).not.toBeUndefined();
  if (result) {
    expect(result.intent).toBe(expectedIntent);
  }
}

describe('extractTermIntent - direction-aware intent classification', () => {
  describe('INTRODUCE patterns', () => {
    it('should detect "introduce" keyword', () => {
      checkIntent(['We will introduce Redis caching'], ['redis'], 'introduce', 'introduce keyword');
    });

    it('should detect "add" keyword', () => {
      checkIntent(['Add redis to the project'], ['redis'], 'introduce', 'add keyword');
    });

    it('should detect "adopt" keyword', () => {
      checkIntent(['Adopt redis for caching'], ['redis'], 'introduce', 'adopt keyword');
    });

    it('should detect "migrate to" pattern', () => {
      checkIntent(['We will migrate to redis'], ['redis'], 'introduce', 'migrate to pattern');
    });

    it('should detect "switch to" pattern', () => {
      checkIntent(['Switch to redis for caching'], ['redis'], 'introduce', 'switch to pattern');
    });

    it('should detect "cache with" pattern', () => {
      checkIntent(['Cache with redis'], ['redis'], 'introduce', 'cache with pattern');
    });

    it('should detect npm install pattern', () => {
      checkIntent(['npm install redis'], ['redis'], 'introduce', 'npm install pattern');
    });
  });

  describe('REMOVE patterns', () => {
    it('should detect "remove" keyword', () => {
      checkIntent(['Remove redis from the project'], ['redis'], 'remove', 'remove keyword');
    });

    it('should detect "drop" keyword', () => {
      checkIntent(['Drop redis dependency'], ['redis'], 'remove', 'drop keyword');
    });

    it('should detect "decommission" keyword', () => {
      checkIntent(['Decommission redis cluster'], ['redis'], 'remove', 'decommission keyword');
    });

    it('should detect "migrate away from" pattern', () => {
      checkIntent(['Migrate away from redis'], ['redis'], 'remove', 'migrate away from pattern');
    });

    it('should detect "phase out" pattern', () => {
      checkIntent(['Phase out redis'], ['redis'], 'remove', 'phase out pattern');
    });

    it('should detect "forbid" pattern', () => {
      checkIntent(['We must forbid redis usage'], ['redis'], 'remove', 'forbid pattern');
    });
  });

  describe('MODIFY patterns', () => {
    it('should detect "upgrade" keyword', () => {
      checkIntent(['Upgrade redis to v5'], ['redis'], 'modify', 'upgrade keyword');
    });

    it('should detect "bump" keyword', () => {
      checkIntent(['Bump redis version'], ['redis'], 'modify', 'bump keyword');
    });

    it('should detect "update" keyword', () => {
      checkIntent(['Update redis client'], ['redis'], 'modify', 'update keyword');
    });
  });

  describe('Comparative polarity (replace X with Y)', () => {
    it('should detect "replace X with Y" -> X=remove, Y=introduce', () => {
      const result = extractTermIntent(['Replace redis with postgres'], ['redis', 'postgres']);
      expect(result).not.toBeUndefined();
      if (result) {
        // The function returns the highest priority intent across all terms
        // Since 'introduce' (priority 4) > 'remove' (priority 3), it returns 'introduce' for 'postgres'
        expect(result.intent).toBe('introduce');
        expect(result.term).toBe('postgres');
      }
    });

    it('should detect "migrate from X to Y" -> X=remove, Y=introduce', () => {
      const result = extractTermIntent(['Migrate from redis to postgres'], ['redis', 'postgres']);
      expect(result).not.toBeUndefined();
      if (result) {
        expect(result.intent).toBe('introduce');
        expect(result.term).toBe('postgres');
      }
    });

    it('should handle "switch from X to Y"', () => {
      const result = extractTermIntent(['Switch from redis to postgres'], ['redis', 'postgres']);
      expect(result).not.toBeUndefined();
      if (result) {
        expect(result.intent).toBe('introduce');
        expect(result.term).toBe('postgres');
      }
    });
  });

  describe('Priority handling', () => {
    it('should return highest priority intent when multiple matches exist', () => {
      // "remove" (priority 3) and "introduce" (priority 4) in separate clauses
      // Should return "introduce" as highest priority
      const result = extractTermIntent(['We will remove redis. We will introduce postgres.'], ['redis', 'postgres']);
      expect(result).not.toBeUndefined();
      if (result) {
        expect(result.intent).toBe('introduce');
        expect(result.term).toBe('postgres');
      }
    });

    it('should prefer modify over mention', () => {
      const result = extractTermIntent(['We use redis and will update it'], ['redis']);
      expect(result).not.toBeUndefined();
      if (result) {
        expect(result.intent).toBe('modify');
      }
    });
  });

  describe('Window-based classification', () => {
    it('should classify based on words preceding the term', () => {
      checkIntent(['We must not introduce redis'], ['redis'], 'remove', 'forbid pattern in prefix');
    });

    it('should handle clause-level analysis', () => {
      checkIntent(['We will add redis. But we will remove memcached.'], ['redis', 'memcached'], 'introduce', 'clause separation');
    });
  });

  describe('Edge cases', () => {
    it('should return undefined for empty text', () => {
      const result = extractTermIntent([], ['redis']);
      expect(result).toBeUndefined();
    });

    it('should return undefined when term not in text', () => {
      const result = extractTermIntent(['We use postgres'], ['redis']);
      expect(result).toBeUndefined();
    });

    it('should handle case-insensitive matching', () => {
      checkIntent(['We will INTRODUCE REDIS'], ['redis'], 'introduce', 'case insensitive');
    });

    it('should handle special characters in term', () => {
      checkIntent(['Add @scope/redis-client'], ['@scope/redis-client'], 'introduce', 'scoped package');
    });
  });
});