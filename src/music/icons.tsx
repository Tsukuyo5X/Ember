import type { ReactNode } from 'react'

interface IconProps {
  className?: string
}

function Line({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

function Solid({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      {children}
    </svg>
  )
}

export function PlayIcon({ className }: IconProps) {
  return (
    <Solid className={className}>
      <path d="M8 5.6v12.8c0 .8.9 1.3 1.6.9l10-6.4c.6-.4.6-1.4 0-1.8l-10-6.4C8.9 4.3 8 4.8 8 5.6z" />
    </Solid>
  )
}

export function PauseIcon({ className }: IconProps) {
  return (
    <Solid className={className}>
      <rect x="6.5" y="5" width="4" height="14" rx="1.3" />
      <rect x="13.5" y="5" width="4" height="14" rx="1.3" />
    </Solid>
  )
}

export function NextIcon({ className }: IconProps) {
  return (
    <Solid className={className}>
      <path d="M5 6.4v11.2c0 .8.9 1.3 1.6.8l8.1-5.6c.6-.4.6-1.2 0-1.6L6.6 5.6C5.9 5.1 5 5.6 5 6.4z" />
      <rect x="16.5" y="5.5" width="2.6" height="13" rx="1.1" />
    </Solid>
  )
}

export function PreviousIcon({ className }: IconProps) {
  return (
    <Solid className={className}>
      <path d="M19 6.4v11.2c0 .8-.9 1.3-1.6.8l-8.1-5.6c-.6-.4-.6-1.2 0-1.6l8.1-5.6c.7-.5 1.6 0 1.6.8z" />
      <rect x="4.9" y="5.5" width="2.6" height="13" rx="1.1" />
    </Solid>
  )
}

export function ShuffleIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M4 7h2.6c1.6 0 3 .8 3.9 2.1l3 4.8c.9 1.3 2.3 2.1 3.9 2.1H20" />
      <path d="M4 17h2.6c1.4 0 2.6-.6 3.5-1.6M13.9 8.6c.9-1 2.1-1.6 3.5-1.6H20" />
      <path d="m17.5 4.5 2.5 2.5-2.5 2.5M17.5 13.5l2.5 2.5-2.5 2.5" />
    </Line>
  )
}

export function RepeatIcon({ className, one }: IconProps & { one?: boolean }) {
  return (
    <Line className={className}>
      <path d="M17 3.5 19.5 6 17 8.5" />
      <path d="M4.5 11.5V10a4 4 0 0 1 4-4h11" />
      <path d="M7 20.5 4.5 18 7 15.5" />
      <path d="M19.5 12.5V14a4 4 0 0 1-4 4h-11" />
      {one && <path d="M11.3 10.6 12.6 10v4.3" strokeWidth="1.6" />}
    </Line>
  )
}

export function NoteIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M9 17.5V6.2c0-.6.4-1.1 1-1.2l8-1.6c.6-.1 1.2.4 1.2 1v10.9" />
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="16.7" cy="15.3" r="2.5" />
      <path d="M9 9.2 19.2 7.2" />
    </Line>
  )
}

export function QueueIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M4 6h12M4 11h12M4 16h7" />
      <path d="M15.5 14.5v5l4-2.5z" fill="currentColor" />
    </Line>
  )
}

export function LyricsIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8a1.5 1.5 0 0 1-1.5 1.5h-6.2L8.5 20v-3.5H5A1.5 1.5 0 0 1 3.5 15V7A1.5 1.5 0 0 1 5 5.5z" />
      <path d="M7.5 9.5h9M7.5 12.5h5.5" />
    </Line>
  )
}

export function DiscIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="2.2" />
    </Line>
  )
}

export function PersonIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <circle cx="12" cy="8.5" r="3.6" />
      <path d="M5 19.5c.9-3.3 3.6-5.2 7-5.2s6.1 1.9 7 5.2" />
    </Line>
  )
}

export function WaveIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M4 12h1.5M7.5 8v8M11 5v14M14.5 9v6M18 7v10M20.5 12H20" />
    </Line>
  )
}

export function PlusIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M12 5v14M5 12h14" />
    </Line>
  )
}

export function FolderIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M3.5 7.5A2 2 0 0 1 5.5 5.5h3.8l2 2.2h7.2a2 2 0 0 1 2 2v7.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
    </Line>
  )
}

export function MoreIcon({ className }: IconProps) {
  return (
    <Solid className={className}>
      <circle cx="6" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" />
      <circle cx="18" cy="12" r="1.7" />
    </Solid>
  )
}

export function GripIcon({ className }: IconProps) {
  return (
    <Solid className={className}>
      <circle cx="9" cy="7" r="1.4" />
      <circle cx="15" cy="7" r="1.4" />
      <circle cx="9" cy="12" r="1.4" />
      <circle cx="15" cy="12" r="1.4" />
      <circle cx="9" cy="17" r="1.4" />
      <circle cx="15" cy="17" r="1.4" />
    </Solid>
  )
}

export function SpeakerIcon({ className, level }: IconProps & { level: 0 | 1 | 2 }) {
  return (
    <Line className={className}>
      <path d="M4.5 9.5h3l4.5-3.7v12.4l-4.5-3.7h-3z" />
      {level === 0 && <path d="m16 9.5 5 5M21 9.5l-5 5" />}
      {level >= 1 && <path d="M15.5 9.3a3.8 3.8 0 0 1 0 5.4" />}
      {level === 2 && <path d="M18.3 6.8a7.3 7.3 0 0 1 0 10.4" />}
    </Line>
  )
}

export function SearchIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <circle cx="11" cy="11" r="6" />
      <path d="m15.5 15.5 4 4" />
    </Line>
  )
}

export function LinkIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2" />
      <path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" />
    </Line>
  )
}

export function CloseIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Line>
  )
}

export function HeartIcon({ className, filled = false }: IconProps & { filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.700 3.700 4.500 7 4.500c2 0 3.700 1 5 2.900 1.300-1.900 3-2.900 5-2.900 3.300 0 5.400 3.200 4.200 6.600-1.700 4.800-9.200 9.400-9.200 9.400z" />
    </svg>
  )
}

export function MoonIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M20 14.500A8.500 8.500 0 0 1 9.500 4a8.500 8.500 0 1 0 10.500 10.500z" />
    </Line>
  )
}

export function MiniWindowIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <rect x="3" y="5" width="18" height="14" rx="2.500" />
      <rect x="12" y="11" width="7" height="5.500" rx="1" fill="currentColor" stroke="none" />
    </Line>
  )
}

export function SlidersIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </Line>
  )
}

export function ExpandIcon({ className, collapse = false }: IconProps & { collapse?: boolean }) {
  return (
    <Line className={className}>
      {collapse ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" /> : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
    </Line>
  )
}

export function ClockIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <circle cx="12" cy="12" r="8.500" />
      <path d="M12 7.500V12l3 2" />
    </Line>
  )
}

export function ListIcon({ className }: IconProps) {
  return (
    <Line className={className}>
      <path d="M4 7h12M4 12h12M4 17h8" />
      <path d="M19 15.500v-6l3-1" />
      <circle cx="17.500" cy="16.500" r="1.800" />
    </Line>
  )
}
