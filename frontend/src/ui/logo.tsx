/** The mark: a K crafted from a cricket bat, ball seam, and follow-through in Pavilion Emerald & Cherry Leather. */
import React from 'react';

export const Mark: React.FC<{ size?: number; tile?: boolean }> = ({ size = 36, tile = true }) => (
  <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0">
    {tile && <rect width="64" height="64" rx="15" fill="#0e6245" />}
    <path d="M17 9a2.6 2.6 0 0 1 5.2 0v14.5H17z" fill="#f5f6f3" />
    <path d="M17 11.7h5.2M17 15.2h5.2M17 18.7h5.2" stroke="#0e6245" strokeWidth="1.5" />
    <path d="M12.8 25.2c0-1.9 1.5-3.2 3.4-3.2H23c1.9 0 3.4 1.3 3.4 3.2v27.6c0 2.6-1.9 4.2-4.4 4.2h-4.8c-2.5 0-4.4-1.6-4.4-4.2z" fill="#f5f6f3" />
    <path d="M29.5 36.5C36 31.5 41 26 44.6 19.6l6 4.2C47 30 43.8 33.6 40.4 36.8L53.6 53.3a2.3 2.3 0 0 1-1.8 3.7h-5.3a3.4 3.4 0 0 1-2.7-1.3L33.9 42.6a60 60 0 0 1-4.4 3z" fill="#f5f6f3" />
    <circle cx="51" cy="14" r="7.5" fill="#be2632" />
    <path d="M45.7 8.7l10.6 10.6" stroke="#fff" strokeWidth="2.4" strokeDasharray="1.3 1.1" />
  </svg>
);

export const Wordmark: React.FC = () => (
  <span className="inline-flex items-baseline gap-1.5 leading-none">
    <span className="text-[1.22rem] font-extrabold tracking-tight text-ink" style={{ fontStretch: '106%' }}>Krikbuzz</span>
    <span className="text-[0.82rem] font-semibold tracking-tight text-accent">Live</span>
  </span>
);
