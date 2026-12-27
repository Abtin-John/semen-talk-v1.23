import React, { useState } from 'react';

interface BrandIconProps {
  size?: number;
  fluid?: boolean;
  className?: string;
}

export const BrandIcon: React.FC<BrandIconProps> = ({ size = 40, fluid = false, className = '' }) => {
  const [failed, setFailed] = useState(false);
  const inlineSizeStyle = fluid ? undefined : { width: size, height: size };

  if (failed) {
    return (
      <div
        style={inlineSizeStyle}
        className={`rounded-2xl bg-[#111316] border border-[var(--accent)]/40 flex items-center justify-center text-[#E9ECEF] font-display font-bold select-none ${className}`}
        aria-label="SEMEN"
      >
        S
      </div>
    );
  }

  return (
    <img
      src="/assets/aistudio/Glossy_Purple_Chat_Plane_Icon_4ccff24b.png"
      alt="SEMEN"
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={inlineSizeStyle}
      className={`rounded-2xl object-cover shrink-0 ${className}`}
    />
  );
};
