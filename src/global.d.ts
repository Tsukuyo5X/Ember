import type { EmberApi } from '../shared/types'

declare global {
  interface Window {
    ember?: EmberApi
  }
}

export {}
