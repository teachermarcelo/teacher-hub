import React, { useState } from 'react';

interface Props {
  name: string;
  photoUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}

const COLORS = [
  'from-violet-600 to-indigo-600',
  'from-blue-600 to-cyan-600',
  'from-emerald-600 to-teal-600',
  'from-amber-500 to-orange-600',
  'from-fuchsia-600 to-purple-600',
];

export const AvatarBadge: React.FC<Props> = ({ name, photoUrl, size = 'md' }) => {
  const [imgError, setImgError] = useState(false);

  const initials = (name || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  const colorIndex =
    (name || 'U').split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0) % COLORS.length;

  const sizeClass =
    size === 'sm'
      ? 'w-8 h-8 text-xs'
      : size === 'lg'
        ? 'w-14 h-14 text-lg'
        : 'w-10 h-10 text-sm';

  if (photoUrl && !imgError) {
    return (
      <img
        src={photoUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${sizeClass} rounded-full object-cover border border-white/15 shrink-0`}
      />
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-full bg-gradient-to-br ${COLORS[colorIndex]} text-white font-semibold flex items-center justify-center shrink-0 select-none`}
      aria-label={name}
    >
      {initials || 'U'}
    </div>
  );
};
