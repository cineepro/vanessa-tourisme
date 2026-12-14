// src/services/agency-admin.service.ts — Vanessa Tourisme
import { FUNCTIONS } from '@/config/appwrite-ids'
import { executeFunction } from '@/lib/appwrite'
import type { Agency, AgencyRole } from '@/types'

export interface AgencyMember {
  membershipId: string
  userId: string
  name: string
  email: string
  role: AgencyRole
}

export interface NewAgencyInput {
  name: string
  city?: string
  email?: string
  phone?: string
  ownerEmail: string
}

const members = async (payload: Record<string, unknown>): Promise<AgencyMember[]> =>
  (await executeFunction<{ members: AgencyMember[] }>(FUNCTIONS.agencyAdmin, payload)).members

export const createAgency = async (input: NewAgencyInput): Promise<Agency> =>
  (await executeFunction<{ agency: Agency }>(FUNCTIONS.agencyAdmin, { action: 'create', ...input })).agency

export const listMembers = (agencyId: string) => members({ action: 'members', agencyId })

export const addMember = (agencyId: string, email: string, role: AgencyRole) =>
  members({ action: 'add', agencyId, email, role })

export const removeMember = (agencyId: string, membershipId: string) =>
  members({ action: 'remove', agencyId, membershipId })
