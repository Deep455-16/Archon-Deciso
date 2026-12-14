import React, { useState } from 'react';
import { token } from '@atlaskit/tokens';
import fullLogoUrl from '../assets/archon-deciso-logo-full.jpg';
import symbolLogoUrl from '../assets/archon-deciso-symbol.jpg';

interface ArchonLogoProps {
  readonly variant?: 'full' | 'symbol';
  readonly size?: number;
  readonly showWordmark?: boolean;
  readonly subtitle?: string;
}

/**
 * Official Archon-Deciso brand emblem and full wordmark.
 * Renders the supplied raster brand asset inside a dark-framed container so proportions
 * and contrast stay crisp on both Dark and Light themes, with an explicit fallback if loading fails.
 */
export function ArchonLogo({
  variant = 'symbol',
  size = 32,
  showWordmark = false,
  subtitle = 'Decision Intelligence',
}: ArchonLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = variant === 'full' ? fullLogoUrl : symbolLogoUrl;

  const emblem = imgFailed ? (
    <span
      aria-hidden="true"
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: variant === 'full' ? '14px' : '8px',
        background: '#05060B',
        border: '1px solid rgba(139, 92, 246, 0.45)',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: `${Math.max(10, Math.round(size * 0.36))}px`,
        fontWeight: 800,
        color: '#A5B4FC',
        flexShrink: 0,
      }}
    >
      AD
    </span>
  ) : (
    <span
      style={{
        width: `${size}px`,
        height: `${size}px`,
        borderRadius: variant === 'full' ? '14px' : '8px',
        background: '#05060B',
        border: `1px solid ${token('color.border')}`,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        padding: variant === 'full' ? '4px' : '2px',
        boxShadow: '0 1px 3px rgba(9, 30, 66, 0.16)',
        flexShrink: 0,
      }}
    >
      <img
        src={src}
        alt={variant === 'full' ? 'Archon-Deciso — Investigate, Analyze, Decide' : 'Archon-Deciso emblem'}
        width={size}
        height={size}
        onError={() => setImgFailed(true)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'contain',
          display: 'block',
        }}
      />
    </span>
  );

  if (!showWordmark) {
    return emblem;
  }

  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
      {emblem}
      <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <span
          style={{
            fontSize: '14px',
            fontWeight: 700,
            color: token('color.text'),
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          Archon-Deciso
        </span>
        {subtitle && (
          <span
            style={{
              fontSize: '11px',
              color: token('color.text.subtle'),
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {subtitle}
          </span>
        )}
      </span>
    </span>
  );
}
