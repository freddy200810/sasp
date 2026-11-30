import React, { useState } from 'react';
import { Shield, Truck, Crosshair, MapPin } from 'lucide-react';

interface ImageWithFallbackProps {
  src?: string | null;
  alt: string;
  kind: 'uniform' | 'vehicle' | 'equipment' | 'location' | 'avatar';
  className?: string;
}

export const ImageWithFallback: React.FC<ImageWithFallbackProps> = ({
  src,
  alt,
  kind,
  className = 'w-full h-48 object-cover',
}) => {
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={className}
      />
    );
  }

  if (kind === 'avatar') {
    const initials = alt
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('');
    return (
      <div
        className={`flex items-center justify-center bg-[#0B192C] text-white font-semibold tracking-wide select-none ${className}`}
        aria-label={alt}
      >
        {initials || 'M'}
      </div>
    );
  }

  const iconMap = {
    uniform: <Shield className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    vehicle: <Truck className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    equipment: <Crosshair className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    location: <MapPin className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
  };

  return (
    <div
      className={`flex flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#0B192C] via-[#13294B] to-[#1E3A5F] text-slate-200 px-4 text-center ${className}`}
      role="img"
      aria-label={alt}
    >
      <div className="w-14 h-14 rounded-lg border border-white/15 bg-white/5 flex items-center justify-center">
        {iconMap[kind]}
      </div>
      <span className="text-xs font-medium text-slate-300 line-clamp-1 max-w-[220px]">{alt}</span>
    </div>
  );
};
