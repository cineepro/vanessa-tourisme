// src/pages/agency/TeamPage.tsx — Vanessa Tourisme
import { useState, type FormEvent } from 'react'
import { Trash2 } from 'lucide-react'

import { AdminHeader } from '@/components/agency/AdminHeader'
import { FormSection } from '@/components/agency/FormFields'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input } from '@/components/ui/Input'
import { PageLoader } from '@/components/ui/Spinner'
import { useAsync } from '@/hooks/useAsync'
import { getErrorMessage } from '@/lib/appwrite'
import { addMember, listMembers, removeMember, type AgencyMember } from '@/services/agency-admin.service'
import { toast } from '@/store/ui.store'
import type { AgencyRole } from '@/types'
import { useAgency } from './AgencyContext'

const ROLE_LABELS: Record<AgencyRole, string> = {
  owner: 'Propriétaire',
  admin: 'Administrateur',
  staff: 'Personnel',
  guide: 'Guide',
}

export default function TeamPage() {
  const { agency, role, canManage } = useAgency()
  // Un administrateur ne gère que le personnel et les guides
  const allowed: AgencyRole[] = role === 'admin' ? ['staff', 'guide'] : ['owner', 'admin', 'staff', 'guide']

  const { data: members, isLoading, error, setData } = useAsync(
    () => listMembers(agency.$id),
    [agency.$id],
    { enabled: canManage },
  )

  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<AgencyRole>('staff')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [toRemove, setToRemove] = useState<AgencyMember | null>(null)

  const handleAdd = async (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)
    if (!email.trim()) return setFormError('Entrez une adresse email.')

    setSaving(true)
    try {
      setData(await addMember(agency.$id, email.trim(), newRole))
      setEmail('')
      toast.success('Membre ajouté')
    } catch (err) {
      setFormError(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const handleRemove = async () => {
    if (!toRemove) return
    setSaving(true)
    try {
      setData(await removeMember(agency.$id, toRemove.membershipId))
      toast.success('Membre retiré')
      setToRemove(null)
    } catch (err) {
      toast.error('Retrait impossible', getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (!canManage) {
    return <AdminHeader title="Équipe" description="Réservé aux propriétaires et administrateurs de l’agence." />
  }

  return (
    <div className="space-y-6">
      <AdminHeader title="Équipe" description="Les personnes qui peuvent gérer cette agence." />

      <FormSection title="Ajouter un membre">
        <form onSubmit={handleAdd} className="space-y-4" noValidate>
          <Input
            label="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            hint="La personne doit déjà avoir un compte confirmé sur le site."
          />
          <label className="block text-sm font-medium text-sable-800">
            Rôle
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as AgencyRole)}
              className="mt-1.5 block h-12 w-full rounded-2xl border border-sable-300 bg-white px-4 text-base focus:border-primary-600 focus:outline-none focus:ring-2 focus:ring-primary-600/20"
            >
              {allowed.map((value) => (
                <option key={value} value={value}>
                  {ROLE_LABELS[value]}
                </option>
              ))}
            </select>
          </label>
          {formError && (
            <p role="alert" className="rounded-xl border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700">
              {formError}
            </p>
          )}
          <Button type="submit" isLoading={saving}>
            Ajouter
          </Button>
        </form>
      </FormSection>

      <FormSection title="Membres">
        {isLoading && !members ? (
          <PageLoader />
        ) : error ? (
          <p role="alert" className="text-sm text-danger-700">{error}</p>
        ) : (
          <ul className="divide-y divide-sable-200">
            {members?.map((member) => (
              <li key={member.membershipId} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-sable-900">{member.name || member.email}</p>
                  <p className="truncate text-sm text-sable-500">
                    {member.email} · {ROLE_LABELS[member.role]}
                  </p>
                </div>
                {allowed.includes(member.role) && (
                  <Button variant="ghost" size="sm" onClick={() => setToRemove(member)} aria-label={`Retirer ${member.email}`}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </FormSection>

      <ConfirmDialog
        open={toRemove !== null}
        title="Retirer ce membre ?"
        description={`${toRemove?.email ?? ''} n’aura plus accès à l’espace de l’agence.`}
        confirmLabel="Retirer"
        danger
        isLoading={saving}
        onConfirm={() => void handleRemove()}
        onClose={() => setToRemove(null)}
      />
    </div>
  )
}
