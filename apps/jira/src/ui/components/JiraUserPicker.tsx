import React, { useEffect, useState } from 'react';
import { useForge } from '../../hooks/ForgeProvider';
import { SHARED_STYLES, THEME, type UiApproverProfile } from '../theme/styles';

interface JiraUserPickerProps {
  readonly label: string;
  readonly description?: string | undefined;
  readonly mode: 'single' | 'multiple';
  readonly selected: readonly UiApproverProfile[];
  readonly onChange: (next: UiApproverProfile[]) => void;
  readonly excludedAccountIds?: readonly string[] | undefined;
  readonly excludedReason?: string | undefined;
  readonly error?: string | undefined;
  readonly placeholder?: string | undefined;
}

export function JiraUserPicker({
  label,
  description,
  mode,
  selected,
  onChange,
  excludedAccountIds = [],
  excludedReason = 'Self-approval is prohibited for the decision owner/proposer.',
  error,
  placeholder = 'Search Jira users by name or email...',
}: JiraUserPickerProps) {
  const { invoke } = useForge();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<UiApproverProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = (await invoke('searchJiraUsers', { query: query.trim() })) as UiApproverProfile[];
        if (active && Array.isArray(res)) {
          setResults(res);
        }
      } catch (err) {
        if (active) {
          setSearchError(err instanceof Error ? err.message : 'Unable to search Jira users');
        }
      } finally {
        if (active) setSearching(false);
      }
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, open, invoke]);

  const handleSelect = (user: UiApproverProfile) => {
    if (excludedAccountIds.includes(user.accountId)) {
      setSearchError(excludedReason);
      return;
    }
    if (mode === 'single') {
      onChange([user]);
      setOpen(false);
      setQuery('');
      return;
    }
    if (!selected.some((s) => s.accountId === user.accountId)) {
      onChange([...selected, user]);
    }
    setQuery('');
    setSearchError(null);
  };

  const handleRemove = (accountId: string) => {
    onChange(selected.filter((u) => u.accountId !== accountId));
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', position: 'relative' }}>
      <label style={SHARED_STYLES['label']}>
        {label} <span style={{ color: THEME.red }}>*</span>
      </label>
      {description && (
        <span style={{ fontSize: '11px', color: THEME.textMuted }}>{description}</span>
      )}

      {selected.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {selected.map((user) => (
            <span
              key={user.accountId}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 9px',
                borderRadius: '999px',
                background: THEME.accentSoft,
                border: `1px solid ${THEME.borderAccent}`,
                color: THEME.accentText,
                fontSize: '12px',
                fontWeight: 500,
              }}
            >
              <span>{user.displayName}</span>
              <span style={{ fontSize: '10px', color: THEME.textSecondary, fontFamily: 'monospace' }}>
                {user.accountId.slice(0, 10)}
              </span>
              <button
                type="button"
                aria-label={`Remove ${user.displayName}`}
                onClick={() => handleRemove(user.accountId)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: THEME.accentText,
                  cursor: 'pointer',
                  padding: 0,
                  fontSize: '14px',
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: '6px' }}>
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          placeholder={placeholder}
          style={{
            ...SHARED_STYLES['input'],
            borderColor: error ? THEME.red : THEME.borderStrong,
          }}
          aria-label={label}
        />
        {open && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            style={{ ...SHARED_STYLES['btnSecondary'], padding: '6px 10px', fontSize: '12px' }}
          >
            Close
          </button>
        )}
      </div>

      {open && (
        <div
          style={{
            background: THEME.bgSurfaceElevated,
            border: `1px solid ${THEME.borderStrong}`,
            borderRadius: '8px',
            maxHeight: '190px',
            overflowY: 'auto',
            boxShadow: '0 12px 28px rgba(0,0,0,0.45)',
            zIndex: 30,
          }}
        >
          {searching ? (
            <div style={{ padding: '10px 12px', fontSize: '12px', color: THEME.textSecondary }}>
              Searching Jira directory...
            </div>
          ) : results.length === 0 ? (
            <div style={{ padding: '10px 12px', fontSize: '12px', color: THEME.textMuted }}>
              No matching Jira users found. Type a name or email to search.
            </div>
          ) : (
            results.map((u) => {
              const isExcluded = excludedAccountIds.includes(u.accountId);
              const isSelected = selected.some((s) => s.accountId === u.accountId);
              return (
                <button
                  key={u.accountId}
                  type="button"
                  disabled={isExcluded || isSelected}
                  onClick={() => handleSelect(u)}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 12px',
                    background: isSelected ? 'rgba(99,102,241,0.12)' : 'transparent',
                    border: 'none',
                    borderBottom: `1px solid ${THEME.border}`,
                    color: isExcluded ? THEME.textMuted : THEME.textPrimary,
                    cursor: isExcluded || isSelected ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    fontSize: '12px',
                  }}
                >
                  <span>
                    <strong style={{ fontWeight: 600 }}>{u.displayName}</strong>
                    {isExcluded && (
                      <span style={{ marginLeft: '8px', color: THEME.amber, fontSize: '11px' }}>
                        (Ineligible: {excludedReason})
                      </span>
                    )}
                    {isSelected && (
                      <span style={{ marginLeft: '8px', color: THEME.emerald, fontSize: '11px' }}>
                        Selected
                      </span>
                    )}
                  </span>
                  <span style={{ fontFamily: 'monospace', fontSize: '11px', color: THEME.textMuted }}>
                    {u.accountId}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}

      {searchError && (
        <span style={{ fontSize: '12px', color: THEME.amber }}>{searchError}</span>
      )}
      {error && <span style={{ fontSize: '12px', color: THEME.redText }}>{error}</span>}
    </div>
  );
}
