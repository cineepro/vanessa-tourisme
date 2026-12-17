// src/lib/visit-info.ts — gestionnaire et consigne de visite, stockés dans une seule colonne texte (visitInfo)
import type { Site } from '@/types'

export interface VisitInfo {
  operatorName: string
  operatorContact: string
  visitNote: string
}

export function parseVisitInfo(raw: string | null | undefined): VisitInfo {
  const empty: VisitInfo = { operatorName: '', operatorContact: '', visitNote: '' }
  if (!raw) return empty
  try {
    const v = JSON.parse(raw) as Partial<VisitInfo>
    return {
      operatorName: typeof v.operatorName === 'string' ? v.operatorName : '',
      operatorContact: typeof v.operatorContact === 'string' ? v.operatorContact : '',
      visitNote: typeof v.visitNote === 'string' ? v.visitNote : '',
    }
  } catch {
    return empty
  }
}

export function serializeVisitInfo(info: VisitInfo): string | null {
  const clean = {
    operatorName: info.operatorName.trim().slice(0, 160),
    operatorContact: info.operatorContact.trim().slice(0, 120),
    visitNote: info.visitNote.trim().slice(0, 500),
  }
  return clean.operatorName || clean.operatorContact || clean.visitNote ? JSON.stringify(clean) : null
}

export const siteVisitInfo = (site: Pick<Site, 'visitInfo'>): VisitInfo => parseVisitInfo(site.visitInfo)
