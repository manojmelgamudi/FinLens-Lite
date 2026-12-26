import React from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 40, className = '' }) => {
  return (
    <img
      src="./finlens-icon.png"
      alt="FinLens"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`block shrink-0 object-cover rounded-[22.5%] select-none ${className}`}
      draggable={false}
    />
  );
};

interface BrandNameProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const BRAND_SIZE_CLASSES: Record<NonNullable<BrandNameProps['size']>, string> = {
  sm: 'text-[15px]',
  md: 'text-[17px] sm:text-lg',
  lg: 'text-xl',
  xl: 'text-2xl',
};

export const BrandName: React.FC<BrandNameProps> = ({ size = 'md', className = '' }) => {
  const finClass = BRAND_SIZE_CLASSES[size];
  return (
    <span className={`inline-flex items-baseline leading-none select-none ${className}`}>
      <span
        className={`${finClass} font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]`}
      >
        FinLens
      </span>
    </span>
  );
};
