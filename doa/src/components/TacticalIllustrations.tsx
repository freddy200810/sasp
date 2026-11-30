import React, { useState } from 'react';
import { Car, Crosshair, FileText, MapPin, Shield, Shirt, UserCheck } from 'lucide-react';
import { resolveAssetUrl } from '../lib/api.ts';

interface ImageWithFallbackProps {
  src?: string | null;
  alt: string;
  kind: 'avatar' | 'location' | 'evidence' | 'suspect' | 'document' | 'uniform' | 'vehicle' | 'equipment';
  className?: string;
}

export const ImageWithFallback: React.FC<ImageWithFallbackProps> = ({
  src,
  alt,
  kind,
  className = 'w-full h-48 object-cover',
}) => {
  const [failed, setFailed] = useState(false);
  const resolved = resolveAssetUrl(src);

  if (resolved && !failed) {
    return (
      <img
        src={resolved}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className={className}
      />
    );
  }

  if (kind === 'avatar' || kind === 'suspect') {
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
        {initials || 'DOA'}
      </div>
    );
  }

  const iconMap = {
    evidence: <Crosshair className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    location: <MapPin className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    document: <FileText className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    avatar: <UserCheck className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    suspect: <Shield className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    uniform: <Shirt className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    vehicle: <Car className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
    equipment: <Shield className="w-8 h-8 text-slate-300" strokeWidth={1.5} />,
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
