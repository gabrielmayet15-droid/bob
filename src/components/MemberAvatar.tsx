import React from 'react';
import {
  Cat,
  ChefHat,
  Coffee,
  Dog,
  Heart,
  Mountain,
  Smile,
  Sprout,
  Sun,
} from 'lucide-react';
import type {
  AvatarColorId,
  AvatarPresetId,
  HouseholdMember,
} from '../types/bob';

export const AVATAR_COLORS: Array<{
  id: AvatarColorId;
  label: string;
  gradientClass: string;
  swatchClass: string;
}> = [
  {
    id: 'emerald',
    label: 'Emerald',
    gradientClass: 'from-emerald-500 to-teal-600 text-white',
    swatchClass: 'bg-emerald-500',
  },
  {
    id: 'sky',
    label: 'Sky',
    gradientClass: 'from-sky-500 to-blue-600 text-white',
    swatchClass: 'bg-sky-500',
  },
  {
    id: 'violet',
    label: 'Violet',
    gradientClass: 'from-violet-500 to-purple-600 text-white',
    swatchClass: 'bg-violet-500',
  },
  {
    id: 'amber',
    label: 'Amber',
    gradientClass: 'from-amber-400 to-orange-500 text-white',
    swatchClass: 'bg-amber-500',
  },
  {
    id: 'rose',
    label: 'Coral',
    gradientClass: 'from-rose-500 to-pink-600 text-white',
    swatchClass: 'bg-rose-500',
  },
  {
    id: 'indigo',
    label: 'Indigo',
    gradientClass: 'from-indigo-500 to-blue-700 text-white',
    swatchClass: 'bg-indigo-500',
  },
  {
    id: 'teal',
    label: 'Teal',
    gradientClass: 'from-teal-500 to-cyan-600 text-white',
    swatchClass: 'bg-teal-500',
  },
  {
    id: 'orange',
    label: 'Sunset',
    gradientClass: 'from-orange-500 to-rose-500 text-white',
    swatchClass: 'bg-orange-500',
  },
];

export const AVATAR_PRESETS: Array<{
  id: AvatarPresetId;
  label: string;
}> = [
  { id: 'initials', label: 'Initials' },
  { id: 'mountain', label: 'Alps' },
  { id: 'sprout', label: 'Sprout' },
  { id: 'smile', label: 'Smile' },
  { id: 'coffee', label: 'Coffee' },
  { id: 'chef', label: 'Chef' },
  { id: 'cat', label: 'Cat' },
  { id: 'dog', label: 'Dog' },
  { id: 'sun', label: 'Sun' },
  { id: 'heart', label: 'Heart' },
];

export function computeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function getColorMeta(colorId?: string) {
  return (
    AVATAR_COLORS.find((c) => c.id === colorId) ?? AVATAR_COLORS[0]
  );
}

export function renderPresetGlyph(
  preset: string | undefined,
  initials: string,
  iconSizeClass: string
): React.ReactNode {
  switch (preset) {
    case 'mountain':
      return <Mountain className={iconSizeClass} />;
    case 'sprout':
      return <Sprout className={iconSizeClass} />;
    case 'smile':
      return <Smile className={iconSizeClass} />;
    case 'coffee':
      return <Coffee className={iconSizeClass} />;
    case 'chef':
      return <ChefHat className={iconSizeClass} />;
    case 'cat':
      return <Cat className={iconSizeClass} />;
    case 'dog':
      return <Dog className={iconSizeClass} />;
    case 'sun':
      return <Sun className={iconSizeClass} />;
    case 'heart':
      return <Heart className={iconSizeClass} />;
    default:
      return <span>{initials}</span>;
  }
}

interface MemberAvatarProps {
  member: Pick<
    HouseholdMember,
    'name' | 'initials' | 'avatarPreset' | 'avatarColor' | 'avatarPhotoUrl'
  >;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<
  NonNullable<MemberAvatarProps['size']>,
  { box: string; icon: string; text: string }
> = {
  xs: { box: 'w-6 h-6', icon: 'w-3.5 h-3.5', text: 'text-[10px]' },
  sm: { box: 'w-8 h-8', icon: 'w-4 h-4', text: 'text-xs' },
  md: { box: 'w-11 h-11', icon: 'w-5 h-5', text: 'text-sm' },
  lg: { box: 'w-16 h-16', icon: 'w-7 h-7', text: 'text-lg' },
};

export const MemberAvatar: React.FC<MemberAvatarProps> = ({
  member,
  size = 'md',
  className = '',
}) => {
  const dims = SIZE_CLASSES[size];
  const color = getColorMeta(member.avatarColor);

  if (member.avatarPhotoUrl) {
    return (
      <img
        src={member.avatarPhotoUrl}
        alt={`${member.name} avatar`}
        className={`${dims.box} rounded-full object-cover shrink-0 border border-white/60 dark:border-slate-700 shadow-xs ${className}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${dims.box} ${dims.text} rounded-full bg-gradient-to-br ${color.gradientClass} flex items-center justify-center font-bold shrink-0 shadow-xs ${className}`}
    >
      {renderPresetGlyph(member.avatarPreset, member.initials, dims.icon)}
    </div>
  );
};

export async function compressAvatarImageFile(file: File): Promise<string> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read image file.'));
      el.src = bitmapUrl;
    });

    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable.');

    const minDim = Math.min(img.width, img.height);
    const sx = Math.max(0, (img.width - minDim) / 2);
    const sy = Math.max(0, (img.height - minDim) / 2);
    ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    if (dataUrl.length > 75000) {
      return canvas.toDataURL('image/jpeg', 0.55);
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}
