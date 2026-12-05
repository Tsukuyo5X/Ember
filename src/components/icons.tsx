import type { ReactNode } from 'react'

interface IconProps {
  className?: string
}

function Stroke({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export function FlameIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="currentColor"
        d="M12.1 2.2c.4 2.8-.9 4.6-2.2 5.8 1.8-.5 3.6.4 4.3 2 .8-1.5.5-3.3 0-4.3 2.5 2.2 4.1 5 4.1 8.1 0 3.9-2.9 7-6.5 7s-6.5-3.1-6.5-7c0-2.9 1.8-5 2.8-6.4 1.6 1.9 2.9 3.4 4-5.2z"
      />
    </svg>
  )
}

export function ShieldIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M12 3.2 5.5 6v5.6c0 4.1 2.7 6.7 6.5 8.2 3.8-1.5 6.5-4.1 6.5-8.2V6L12 3.2z" />
    </Stroke>
  )
}

export function BackIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M15 5.5 8.5 12 15 18.5" />
    </Stroke>
  )
}

export function ForwardIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M9 5.5 15.5 12 9 18.5" />
    </Stroke>
  )
}

export function ReloadIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M19 12a7 7 0 1 1-2-4.9" />
      <path d="M19 4.5V9h-4.5" />
    </Stroke>
  )
}

export function StopIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <rect x="7" y="7" width="10" height="10" rx="1.5" />
    </Stroke>
  )
}

export function PlusIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M12 6v12M6 12h12" />
    </Stroke>
  )
}

export function CloseIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M7 7l10 10M17 7 7 17" />
    </Stroke>
  )
}

export function SettingsIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3v2.2M4.9 6.4l1.6 1.6M17.5 16l1.6 1.6M3.5 12h2.2M18.3 12h2.2M4.9 17.6l1.6-1.6M17.5 8l1.6-1.6" />
    </Stroke>
  )
}

export function MinIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M5 12h14" />
    </Stroke>
  )
}

export function MaxIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <rect x="6" y="6" width="12" height="12" rx="1.2" />
    </Stroke>
  )
}

export function RestoreIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <rect x="8" y="8" width="10" height="10" rx="1.2" />
      <path d="M6 16V6h10" />
    </Stroke>
  )
}

export function HomeIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M4.5 11.5 12 5l7.5 6.5" />
      <path d="M7 10.5V19h10v-8.5" />
    </Stroke>
  )
}

export function StarIcon({ className, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="m12 3.6 2.3 4.8 5.2.7-3.8 3.6.9 5.2L12 15.6 7.4 18l.9-5.2L4.5 9.1l5.2-.7L12 3.6z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function FindIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <circle cx="11" cy="11" r="6" />
      <path d="m15.5 15.5 4 4" />
    </Stroke>
  )
}

export function LibraryIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M6 5.5h9.5A2.5 2.5 0 0 1 18 8v11H8.5A2.5 2.5 0 0 0 6 16.5z" />
      <path d="M6 5.5v11" />
    </Stroke>
  )
}

export function VolumeIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M4.5 10h3l4-3.2v10.4L7.5 14h-3z" />
      <path d="M15 9.5a3.2 3.2 0 0 1 0 5" />
    </Stroke>
  )
}

export function EqualizerIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M6 4.5v15M12 4.5v15M18 4.5v15" />
      <path d="M4 14.5h4M10 8.5h4M16 12.5h4" />
    </Stroke>
  )
}

export function MuteIcon({ className }: IconProps) {
  return (
    <Stroke className={className}>
      <path d="M4.5 10h3l4-3.2v10.4L7.5 14h-3z" />
      <path d="m16 10 4 4M20 10l-4 4" />
    </Stroke>
  )
}
